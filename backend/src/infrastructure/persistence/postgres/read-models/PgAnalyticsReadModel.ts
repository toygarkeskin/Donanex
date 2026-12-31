"use strict";

import type { Pool } from "pg";
import type { AnalyticsReadModel, Row } from "../../../../application/shared/contracts";
import { satisOdemesi } from "../surplusPayments";
import { VARIANT_LABEL } from "../variantSql";

/**
 * Analitik. Satış = ödemesi alınmış siparişin iptal edilmemiş paketleri;
 * dönem, başarılı ödemenin anına göre. Tutarlar kuruş (komisyon öncesi,
 * kupon indirimi düşülmüş satır tutarı). Kişisel veri dönmez: müşteri
 * yalnızca sayılır.
 */
const SATIS = `
  SELECT oi.product_id, oi.quantity, op.store_id, o.user_id, o.contact_email, p.paid_at,
         oi.unit_price_cents * oi.quantity - oi.discount_cents AS net_cents
  FROM order_items oi
  JOIN order_packages op ON op.id = oi.package_id
  JOIN orders o ON o.id = op.order_id
  JOIN LATERAL (
    SELECT sp.created_at AS paid_at FROM payments sp
    WHERE sp.order_id = o.id AND sp.status = 'succeeded' AND ${satisOdemesi("sp")} ORDER BY sp.created_at LIMIT 1
  ) p ON TRUE
  WHERE op.status <> 'cancelled'`;

const sayilar = (r: Row): Row =>
  Object.fromEntries(Object.entries(r).map(([k, v]) => [k, typeof v === "string" && /^-?\d+(\.\d+)?$/.test(v) ? Number(v) : v]));

export class PgAnalyticsReadModel implements AnalyticsReadModel {
  private readonly db: Pool;

  constructor(pool: Pool) {
    this.db = pool;
  }

  async storeAnalytics(storeId: string, days: number): Promise<Row> {
    const q = async (sql: string) => (await this.db.query(sql, [storeId, days])).rows.map(sayilar);
    const donem = `s.store_id = $1 AND s.paid_at >= NOW() - make_interval(days => $2)`;

    const [ozet] = await q(
      `SELECT COALESCE(SUM(s.net_cents), 0)::bigint AS revenue, COALESCE(SUM(s.quantity), 0)::int AS units,
              COUNT(DISTINCT s.product_id)::int AS "productsSold"
       FROM (${SATIS}) s WHERE ${donem}`
    );

    const enCok = await q(
      `SELECT p.id, p.name, p.sku, ${VARIANT_LABEL("p")} AS "variantLabel",
              SUM(s.quantity)::int AS units, SUM(s.net_cents)::bigint AS revenue
       FROM (${SATIS}) s JOIN products p ON p.id = s.product_id
       WHERE ${donem}
       GROUP BY p.id ORDER BY revenue DESC, units DESC LIMIT 10`
    );

    const kategoriler = await q(
      `SELECT COALESCE(c.name, 'Kategorisiz') AS category, SUM(s.quantity)::int AS units, SUM(s.net_cents)::bigint AS revenue
       FROM (${SATIS}) s JOIN products p ON p.id = s.product_id LEFT JOIN categories c ON c.id = p.category_id
       WHERE ${donem}
       GROUP BY 1 ORDER BY revenue DESC`
    );

    // İade oranı: dönemde satılan adetlere karşı tamamlanmış iade adetleri (en az 3 satış).
    const iadeler = await q(
      `WITH satilan AS (
         SELECT s.product_id, SUM(s.quantity) AS adet FROM (${SATIS}) s WHERE ${donem} GROUP BY s.product_id
       ), donen AS (
         SELECT ri.product_id, SUM(ri.quantity) AS adet
         FROM return_items ri JOIN return_requests rr ON rr.id = ri.return_id
         WHERE rr.store_id = $1 AND rr.status = 'completed' AND rr.completed_at >= NOW() - make_interval(days => $2)
         GROUP BY ri.product_id
       )
       SELECT p.id, p.name, ${VARIANT_LABEL("p")} AS "variantLabel", sa.adet::int AS sold, COALESCE(d.adet, 0)::int AS returned,
              ROUND(COALESCE(d.adet, 0) * 100.0 / sa.adet, 1) AS rate
       FROM satilan sa JOIN products p ON p.id = sa.product_id LEFT JOIN donen d ON d.product_id = sa.product_id
       WHERE sa.adet >= 3 AND COALESCE(d.adet, 0) > 0
       ORDER BY rate DESC LIMIT 10`
    );

    // Stok tükenme tahmini: son 30 günün günlük satış hızına göre.
    const tukenecek = (
      await this.db.query(
        `WITH hiz AS (
           SELECT s.product_id, SUM(s.quantity) / 30.0 AS gunluk
           FROM (${SATIS}) s WHERE s.store_id = $1 AND s.paid_at >= NOW() - INTERVAL '30 days'
           GROUP BY s.product_id
         )
         SELECT p.id, p.name, p.sku, ${VARIANT_LABEL("p")} AS "variantLabel", p.stock,
                ROUND(h.gunluk, 2) AS "dailySales",
                FLOOR(p.stock / h.gunluk)::int AS "daysLeft"
         FROM hiz h JOIN products p ON p.id = h.product_id
         WHERE p.status = 'active' AND h.gunluk > 0 AND p.stock / h.gunluk < 14
         ORDER BY "daysLeft", p.name LIMIT 20`,
        [storeId]
      )
    ).rows.map(sayilar);

    // Müşteri: dönemde alışveriş edenler; daha önce de bu mağazadan almış olan "tekrar eden".
    // Eski müşteriler bir kez toplanır; müşteri başına satışları yeniden taramak veri büyüdükçe yavaşlıyordu.
    const kim = "COALESCE(s.user_id::text, lower(s.contact_email))";
    const [musteri] = await q(
      `WITH donemde AS (
         SELECT DISTINCT ${kim} AS kim FROM (${SATIS}) s WHERE ${donem}
       ), onceki AS (
         SELECT DISTINCT ${kim} AS kim FROM (${SATIS}) s
         WHERE s.store_id = $1 AND s.paid_at < NOW() - make_interval(days => $2)
       )
       SELECT COUNT(*)::int AS customers, COUNT(o.kim)::int AS returning
       FROM donemde d LEFT JOIN onceki o ON o.kim = d.kim`
    );

    return {
      days,
      summary: { ...ozet, customers: musteri.customers, returningCustomers: musteri.returning },
      topProducts: enCok,
      categories: kategoriler,
      returnRates: iadeler,
      stockForecast: tukenecek
    };
  }

  async platformAnalytics(days: number): Promise<Row> {
    const q = async (sql: string) => (await this.db.query(sql, [days])).rows.map(sayilar);
    const donem = `s.paid_at >= NOW() - make_interval(days => $1)`;
    const [ozet] = await q(
      `SELECT (SELECT COUNT(*)::int FROM orders o JOIN payments p ON p.order_id = o.id AND p.status = 'succeeded' AND ${satisOdemesi("p")}
                WHERE p.created_at >= NOW() - make_interval(days => $1)) AS orders,
              (SELECT COALESCE(SUM(p.amount_cents), 0)::bigint FROM payments p
                WHERE p.status = 'succeeded' AND ${satisOdemesi("p")} AND p.created_at >= NOW() - make_interval(days => $1)) AS collected,
              (SELECT COUNT(*)::int FROM users WHERE created_at >= NOW() - make_interval(days => $1)) AS "newUsers"`
    );
    const magazalar = await q(
      `SELECT st.name, SUM(s.quantity)::int AS units, SUM(s.net_cents)::bigint AS revenue
       FROM (${SATIS}) s JOIN stores st ON st.id = s.store_id WHERE ${donem}
       GROUP BY st.id ORDER BY revenue DESC LIMIT 10`
    );
    const kategoriler = await q(
      `SELECT COALESCE(c.name, 'Kategorisiz') AS category, SUM(s.quantity)::int AS units, SUM(s.net_cents)::bigint AS revenue
       FROM (${SATIS}) s JOIN products p ON p.id = s.product_id LEFT JOIN categories c ON c.id = p.category_id
       WHERE ${donem} GROUP BY 1 ORDER BY revenue DESC`
    );
    return {
      days,
      summary: { ...ozet, averageOrder: ozet.orders ? Math.round(ozet.collected / ozet.orders) : 0 },
      topStores: magazalar,
      categories: kategoriler
    };
  }
}
