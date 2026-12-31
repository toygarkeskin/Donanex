"use strict";

import type { Pool } from "pg";
import type { ReconciliationReadModel, Row } from "../../../../application/shared/contracts";
import { satisOdemesi } from "../surplusPayments";

/**
 * Mutabakat. Gün sınırı Europe/Istanbul. Satışın günü, siparişin BAŞARILI
 * ödemesinin günüdür (ödenmeyen sipariş satış değildir); iadenin günü, iade
 * kaydının günüdür. Tutarlar kuruş; sonuçta sayı olarak döner.
 *
 * Tutarsızlık denetimleri tarih aralığından bağımsız, tüm kayıtlar üzerinde
 * çalışır: eski bir hata bugünün raporunda da görünmeli.
 */
const GUN = (ifade: string) => `(${ifade} AT TIME ZONE 'Europe/Istanbul')::date`;
const SINIR = 200;

/**
 * Ödemesi alınmış paketler, net tutarları (indirim düşülmüş) ve sipariş anında
 * yazılan komisyon oranıyla platform komisyonu (yarım kuruş yukarı yuvarlanır).
 */
const ODENMIS_PAKETLER = `
  SELECT op.id, op.order_id, op.store_id, op.status, op.subtotal_cents, op.discount_cents,
         op.subtotal_cents - op.discount_cents AS net_cents, p.created_at AS paid_at,
         op.commission_bps,
         ROUND((op.subtotal_cents - op.discount_cents) * op.commission_bps / 10000.0)::bigint AS commission_cents
  FROM order_packages op
  JOIN LATERAL (
    SELECT sp.created_at FROM payments sp
    WHERE sp.order_id = op.order_id AND sp.status = 'succeeded' AND ${satisOdemesi("sp")}
    ORDER BY sp.created_at LIMIT 1
  ) p ON TRUE`;

const sayi = (r: Row) =>
  Object.fromEntries(Object.entries(r).map(([k, v]) => [k, typeof v === "string" && /^-?\d+$/.test(v) && k !== "day" ? Number(v) : v]));

export class PgReconciliationReadModel implements ReconciliationReadModel {
  private readonly db: Pool;

  constructor(pool: Pool) {
    this.db = pool;
  }

  /** Mağazanın günlük satış / indirim / iade özeti ve mağazaya ait tutarsızlıklar. */
  async storeReport(storeId: string, from: string, to: string): Promise<Row> {
    const { rows } = await this.db.query(
      `WITH gunler AS (SELECT generate_series($2::date, $3::date, INTERVAL '1 day')::date AS day),
       satis AS (
         SELECT ${GUN("paid_at")} AS day, COUNT(*)::int AS packages,
                SUM(subtotal_cents)::bigint AS gross, SUM(discount_cents)::bigint AS discount, SUM(net_cents)::bigint AS sales,
                SUM(commission_cents)::bigint AS commission
         FROM (${ODENMIS_PAKETLER} WHERE op.store_id = $1) x
         WHERE ${GUN("paid_at")} BETWEEN $2::date AND $3::date
         GROUP BY 1
       ),
       iade AS (
         SELECT ${GUN("rf.created_at")} AS day,
                -- Mağaza için satışın geri alınan tutarı: nakit + platformun karşıladığı puan.
                SUM(rf.amount_cents + rf.points_cents)::bigint AS refunds,
                SUM(rf.amount_cents + rf.points_cents) FILTER (WHERE rf.kind = 'cancellation')::bigint AS cancellations,
                SUM(rf.amount_cents + rf.points_cents) FILTER (WHERE rf.kind = 'return')::bigint AS returns,
                SUM(rf.amount_cents + rf.points_cents) FILTER (WHERE rf.kind = 'warranty')::bigint AS warranty,
                SUM(rf.amount_cents + rf.points_cents) FILTER (WHERE rf.kind = 'manual')::bigint AS manual,
                -- İade edilen tutarın komisyonu mağazaya geri döner.
                SUM(ROUND((rf.amount_cents + rf.points_cents) * op.commission_bps / 10000.0))::bigint AS "refundCommission"
         FROM refunds rf JOIN order_packages op ON op.id = rf.package_id
         WHERE op.store_id = $1 AND ${GUN("rf.created_at")} BETWEEN $2::date AND $3::date
         GROUP BY 1
       )
       SELECT g.day::text AS day,
              COALESCE(s.packages, 0) AS packages, COALESCE(s.gross, 0) AS gross,
              COALESCE(s.discount, 0) AS discount, COALESCE(s.sales, 0) AS sales,
              COALESCE(i.refunds, 0) AS refunds, COALESCE(i.cancellations, 0) AS cancellations,
              COALESCE(i.returns, 0) AS returns, COALESCE(i.warranty, 0) AS warranty, COALESCE(i.manual, 0) AS manual,
              COALESCE(s.sales, 0) - COALESCE(i.refunds, 0) AS net,
              COALESCE(s.commission, 0) - COALESCE(i."refundCommission", 0) AS commission,
              -- Hakediş: net satış − iadeler − (komisyon − iade edilen komisyon).
              COALESCE(s.sales, 0) - COALESCE(i.refunds, 0) - (COALESCE(s.commission, 0) - COALESCE(i."refundCommission", 0)) AS payout
       FROM gunler g LEFT JOIN satis s ON s.day = g.day LEFT JOIN iade i ON i.day = g.day
       ORDER BY g.day DESC`,
      [storeId, from, to]
    );
    const days = rows.map(sayi);
    return { from, to, days, totals: toplamlar(days), issues: await this.issues(storeId) };
  }

  /** Platform geneli: tahsilat, sipariş tutarı, iade ve tüm tutarsızlıklar. */
  async platformReport(from: string, to: string): Promise<Row> {
    const { rows } = await this.db.query(
      `WITH gunler AS (SELECT generate_series($1::date, $2::date, INTERVAL '1 day')::date AS day),
       tahsilat AS (
         SELECT ${GUN("p.created_at")} AS day, COUNT(*)::int AS payments, SUM(p.amount_cents)::bigint AS collected,
                SUM(o.total_cents)::bigint AS "orderTotal", SUM(o.discount_cents)::bigint AS discount
         FROM payments p JOIN orders o ON o.id = p.order_id
         WHERE p.status = 'succeeded' AND ${satisOdemesi("p")} AND ${GUN("p.created_at")} BETWEEN $1::date AND $2::date
         GROUP BY 1
       ),
       komisyon AS (
         SELECT ${GUN("paid_at")} AS day, SUM(commission_cents)::bigint AS commission
         FROM (${ODENMIS_PAKETLER}) x WHERE ${GUN("paid_at")} BETWEEN $1::date AND $2::date GROUP BY 1
       ),
       iade AS (
         SELECT ${GUN("rf.created_at")} AS day, SUM(rf.amount_cents)::bigint AS refunds,
                SUM(ROUND((rf.amount_cents + rf.points_cents) * op.commission_bps / 10000.0))::bigint AS "refundCommission"
         FROM refunds rf JOIN order_packages op ON op.id = rf.package_id
         WHERE ${GUN("rf.created_at")} BETWEEN $1::date AND $2::date GROUP BY 1
       )
       SELECT g.day::text AS day, COALESCE(t.payments, 0) AS payments, COALESCE(t.collected, 0) AS collected,
              COALESCE(t."orderTotal", 0) AS "orderTotal", COALESCE(t.discount, 0) AS discount,
              COALESCE(i.refunds, 0) AS refunds, COALESCE(t.collected, 0) - COALESCE(i.refunds, 0) AS net,
              -- Platformun komisyon geliri (iade edilen komisyon düşülmüş) ve mağazalara hakediş.
              COALESCE(k.commission, 0) - COALESCE(i."refundCommission", 0) AS commission,
              COALESCE(t.collected, 0) - COALESCE(i.refunds, 0) - (COALESCE(k.commission, 0) - COALESCE(i."refundCommission", 0)) AS payout
       FROM gunler g LEFT JOIN tahsilat t ON t.day = g.day LEFT JOIN komisyon k ON k.day = g.day LEFT JOIN iade i ON i.day = g.day
       ORDER BY g.day DESC`,
      [from, to]
    );
    const days = rows.map(sayi);
    return { from, to, days, totals: toplamlar(days), issues: await this.issues(null) };
  }

  /**
   * Tutarsızlıklar. storeId verilirse yalnızca o mağazanın paketleriyle ilgili
   * olanlar (sipariş düzeyindekiler platformun işi).
   */
  private async issues(storeId: string | null): Promise<Row[]> {
    const magaza = storeId ? "AND op.store_id = $1" : "";
    const params = storeId ? [storeId] : [];
    const paketDuzeyi = `
      -- İptal edilmiş ödenmiş paket, iade ödenen tutardan az.
      SELECT 'missing_refund' AS code, o.order_number AS "orderNumber", st.name AS "storeName",
             x.net_cents AS expected, COALESCE(r.toplam, 0) AS actual, x.paid_at AS "at"
      FROM (${ODENMIS_PAKETLER}) x
      JOIN order_packages op ON op.id = x.id
      JOIN orders o ON o.id = x.order_id JOIN stores st ON st.id = x.store_id
      LEFT JOIN LATERAL (SELECT SUM(amount_cents + points_cents) AS toplam FROM refunds WHERE package_id = x.id) r ON TRUE
      WHERE x.status = 'cancelled' AND COALESCE(r.toplam, 0) < x.net_cents ${magaza}
      UNION ALL
      -- Pakete ödenen tutardan fazla iade.
      SELECT 'excess_refund', o.order_number, st.name, op.subtotal_cents - op.discount_cents, r.toplam, r.son
      FROM order_packages op
      JOIN orders o ON o.id = op.order_id JOIN stores st ON st.id = op.store_id
      JOIN LATERAL (SELECT SUM(amount_cents + points_cents) AS toplam, MAX(created_at) AS son FROM refunds WHERE package_id = op.id) r ON TRUE
      WHERE r.toplam > op.subtotal_cents - op.discount_cents ${magaza}`;
    const siparisDuzeyi = `
      UNION ALL
      -- Ödendi görünen sipariş, başarılı ödeme kaydı yok.
      SELECT 'missing_payment', o.order_number, NULL, o.total_cents, 0, o.placed_at
      FROM orders o
      WHERE o.status IN ('paid', 'completed')
        AND NOT EXISTS (SELECT 1 FROM payments p WHERE p.order_id = o.id AND p.status = 'succeeded')
      UNION ALL
      -- Tahsil edilen tutar sipariş toplamından farklı ya da birden çok başarılı ödeme.
      SELECT CASE WHEN COUNT(*) > 1 THEN 'duplicate_payment' ELSE 'amount_mismatch' END,
             o.order_number, NULL, o.total_cents, SUM(p.amount_cents), MAX(p.created_at)
      FROM orders o JOIN payments p ON p.order_id = o.id AND p.status = 'succeeded' AND ${satisOdemesi("p")}
      GROUP BY o.id, o.order_number, o.total_cents
      HAVING COUNT(*) > 1 OR SUM(p.amount_cents) <> o.total_cents
      UNION ALL
      -- Başarılı ödemesi olan sipariş "ödeme başarısız" ya da hâlâ "ödeme bekliyor".
      SELECT 'paid_but_unsettled', o.order_number, NULL, o.total_cents, p.amount_cents, p.created_at
      FROM orders o JOIN payments p ON p.order_id = o.id AND p.status = 'succeeded' AND ${satisOdemesi("p")}
      WHERE o.status IN ('payment_failed', 'pending_payment', 'cancelled')
        AND NOT EXISTS (SELECT 1 FROM refunds rf WHERE rf.order_id = o.id)
      UNION ALL
      -- İade kaydı var ama ödeme sağlayıcısına iletilemedi (başarısız ya da incelemede).
      SELECT 'provider_refund_pending', o.order_number, NULL, COALESCE(r.amount_cents, p.amount_cents),
             COALESCE((SELECT SUM(pp.price_cents) FROM provider_refund_parts pp WHERE pp.refund_id = pr.refund_id AND pp.status = 'succeeded'), 0),
             pr.updated_at
      FROM provider_refunds pr
      LEFT JOIN refunds r ON r.id = pr.refund_id
      LEFT JOIN payments p ON p.id = pr.payment_id
      JOIN orders o ON o.id = COALESCE(r.order_id, p.order_id)
      WHERE pr.status IN ('failed', 'needs_review')
      UNION ALL
      -- Sipariş kapandı ama sağlayıcı incelemenin sonucunu hiç bildirmedi: para çekilmiş olabilir.
      SELECT 'payment_review_unresolved', o.order_number, NULL, 0, o.total_cents, pa.created_at
      FROM payment_attempts pa JOIN orders o ON o.id = pa.order_id
      WHERE pa.status = 'review' AND o.status = 'cancelled'
      UNION ALL
      -- Sipariş toplamı (ödenen) + platformun karşıladığı puan indirimi, paketlerin net toplamına eşit değil.
      SELECT 'package_total_mismatch', o.order_number, NULL, o.total_cents + o.loyalty_discount_cents,
             SUM(op.subtotal_cents - op.discount_cents), o.placed_at
      FROM orders o JOIN order_packages op ON op.order_id = o.id
      GROUP BY o.id, o.order_number, o.total_cents, o.loyalty_discount_cents, o.placed_at
      HAVING SUM(op.subtotal_cents - op.discount_cents) <> o.total_cents + o.loyalty_discount_cents`;
    const { rows } = await this.db.query(
      `SELECT * FROM (${paketDuzeyi}${storeId ? "" : siparisDuzeyi}) t ORDER BY "at" DESC NULLS LAST LIMIT ${SINIR}`,
      params
    );
    return rows.map((r) => ({ ...r, expected: Number(r.expected), actual: Number(r.actual) }));
  }
}

function toplamlar(days: Row[]): Row {
  const t: Row = {};
  for (const d of days) {
    for (const [k, v] of Object.entries(d)) {
      if (k !== "day" && typeof v === "number") t[k] = ((t[k] as number) ?? 0) + v;
    }
  }
  return t;
}
