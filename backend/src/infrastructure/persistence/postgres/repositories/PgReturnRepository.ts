"use strict";

import { splitRefund } from "../../../../domain/ordering/Loyalty";
import type { Db } from "../pool";
import type { ReturnRepository, Row } from "../../../../application/shared/contracts";
import { formatReturnNumber } from "../../../../domain/ordering/ReturnRequest";

const RETURN = `
  rr.id, rr.reference, rr.order_id AS "orderId", rr.package_id AS "packageId",
  rr.store_id AS "storeId", rr.user_id AS "userId", rr.reason, rr.note, rr.status,
  rr.store_note AS "storeNote", rr.refund_cents AS "refundCents"`;

/** Talebe, bildirim ve e-posta için gereken sipariş bilgisi de eklenir. */
const RETURN_WITH_ORDER = `${RETURN},
  o.order_number AS "orderNumber", o.contact_email AS "contactEmail",
  o.contact_full_name AS "contactFullName"`;

export class PgReturnRepository implements ReturnRepository {
  private readonly db: Db;

  constructor(client: Db) {
    this.db = client;
  }

  async nextReference(): Promise<string> {
    const { rows } = await this.db.query("SELECT nextval('return_number_seq') AS value");
    return formatReturnNumber(new Date().getUTCFullYear(), rows[0].value);
  }

  async lockPackageForUser(packageId: string, userId: string): Promise<Row | null> {
    const { rows } = await this.db.query(
      `SELECT op.id, op.order_id AS "orderId", op.store_id AS "storeId", op.status,
              op.delivered_at AS "deliveredAt", o.order_number AS "orderNumber",
              o.contact_email AS "contactEmail", o.contact_full_name AS "contactFullName"
       FROM order_packages op
       JOIN orders o ON o.id = op.order_id
       WHERE op.id = $1 AND o.user_id = $2
       FOR UPDATE OF op`,
      [packageId, userId]
    );
    return rows[0] || null;
  }

  async listReturnableItems(packageId: string): Promise<Row[]> {
    const { rows } = await this.db.query(
      `SELECT oi.product_id AS "productId", MIN(oi.product_name) AS "productName",
              -- Ödenen birim fiyat: kupon indirimi birime yukarı yuvarlanarak düşülür
              -- (kısmi iadelerin toplamı ödenen tutarı aşamaz).
              MIN(oi.unit_price_cents - CEIL(oi.discount_cents::numeric / oi.quantity))::bigint AS "unitPriceCents",
              SUM(oi.quantity)::int AS purchased,
              COALESCE((
                SELECT SUM(ri.quantity)::int FROM return_items ri
                JOIN return_requests rr ON rr.id = ri.return_id
                WHERE rr.package_id = $1 AND ri.product_id = oi.product_id AND rr.status <> 'rejected'
              ), 0)
              -- Açık garanti talebindeki ve garantiyle parası iade edilen adet de düşülür:
              -- aynı adet iki ayrı yoldan iade alınamaz.
              + COALESCE((
                SELECT SUM(wc.quantity)::int FROM warranty_claims wc
                WHERE wc.package_id = $1 AND wc.product_id = oi.product_id
                  AND (wc.status IN ('requested', 'approved') OR wc.resolution = 'refunded')
              ), 0) AS claimed
       FROM order_items oi
       WHERE oi.package_id = $1
       GROUP BY oi.product_id`,
      [packageId]
    );
    return rows.map((row) => ({ ...row, unitPriceCents: Number(row.unitPriceCents) }));
  }

  async create(input: Row): Promise<Row> {
    await this.db.query(
      `INSERT INTO return_requests (id, reference, order_id, package_id, store_id, user_id, reason, note)
       VALUES ($1, $2, $3, $4, $5, $6, $7, $8)`,
      [input.id, input.reference, input.orderId, input.packageId, input.storeId, input.userId, input.reason, input.note]
    );
    for (const item of input.items as Row[]) {
      await this.db.query(
        `INSERT INTO return_items (return_id, product_id, product_name, unit_price_cents, quantity)
         VALUES ($1, $2, $3, $4, $5)`,
        [input.id, item.productId, item.productName, item.unitPriceCents, item.quantity]
      );
    }
    return { id: input.id, reference: input.reference, status: "requested" };
  }

  async lockForStore(ref: { id: string | null; number: string | null }, storeId: string): Promise<Row | null> {
    const { rows } = await this.db.query(
      `SELECT ${RETURN_WITH_ORDER}
       FROM return_requests rr
       JOIN orders o ON o.id = rr.order_id
       WHERE (($1::uuid IS NOT NULL AND rr.id = $1::uuid) OR ($2::text IS NOT NULL AND rr.reference = $2))
         AND rr.store_id = $3
       FOR UPDATE OF rr`,
      [ref.id, ref.number, storeId]
    );
    return rows[0] || null;
  }

  async listItems(returnId: string): Promise<Row[]> {
    const { rows } = await this.db.query(
      `SELECT product_id AS "productId", product_name AS "productName",
              unit_price_cents AS "unitPriceCents", quantity, condition
       FROM return_items WHERE return_id = $1 ORDER BY product_name`,
      [returnId]
    );
    return rows.map((row) => ({ ...row, unitPriceCents: Number(row.unitPriceCents) }));
  }

  async decide(returnId: string, status: string, storeNote: string | null): Promise<Row> {
    const { rows } = await this.db.query(
      `UPDATE return_requests rr SET status = $2, store_note = $3, decided_at = NOW()
       WHERE rr.id = $1 RETURNING ${RETURN}`,
      [returnId, status, storeNote]
    );
    return rows[0];
  }

  async complete(returnId: string, refundCents: number, conditions: ReadonlyMap<string, string>): Promise<Row> {
    for (const [productId, condition] of conditions) {
      await this.db.query("UPDATE return_items SET condition = $3 WHERE return_id = $1 AND product_id = $2", [
        returnId,
        productId,
        condition
      ]);
    }
    const { rows } = await this.db.query(
      `UPDATE return_requests rr SET status = 'completed', refund_cents = $2, completed_at = NOW()
       WHERE rr.id = $1 RETURNING ${RETURN}`,
      [returnId, refundCents]
    );
    return rows[0];
  }

  async hasOpen(packageId: string): Promise<boolean> {
    const { rows } = await this.db.query(
      "SELECT 1 FROM return_requests WHERE package_id = $1 AND status IN ('requested', 'approved') LIMIT 1",
      [packageId]
    );
    return rows.length > 0;
  }

  async isFullyReturned(packageId: string): Promise<boolean> {
    const { rows } = await this.db.query(
      `SELECT NOT EXISTS (
         SELECT 1 FROM order_items oi
         WHERE oi.package_id = $1
           AND oi.quantity > COALESCE((
             SELECT SUM(ri.quantity) FROM return_items ri
             JOIN return_requests rr ON rr.id = ri.return_id
             WHERE rr.package_id = $1 AND rr.status = 'completed' AND ri.product_id = oi.product_id
           ), 0)
       ) AS "fully"`,
      [packageId]
    );
    return rows[0].fully === true;
  }

  async refundedCents(packageId: string): Promise<number> {
    const { rows } = await this.db.query(
      // Satışın geri alınan tutarı: nakit iade + puanla karşılanmış kısım.
      "SELECT COALESCE(SUM(amount_cents + points_cents), 0)::bigint AS total FROM refunds WHERE package_id = $1",
      [packageId]
    );
    return Number(rows[0].total);
  }

  /**
   * `amountCents` brüt tutardır; puan kullanılmış pakette nakit ve puan kısmına
   * bölünerek yazılır. Müşteriye dönen nakit tutarı döndürür. Çağıran paketi kilitlemiş olmalı.
   */
  async recordRefund(refund: Row): Promise<number> {
    const { rows } = await this.db.query(
      `SELECT subtotal_cents - discount_cents AS net, loyalty_discount_cents AS puanli
       FROM order_packages WHERE id = $1`,
      [refund.packageId]
    );
    const { cashCents, pointsCents } = splitRefund(
      Number(refund.amountCents),
      await this.refundedCents(refund.packageId),
      Number(rows[0].net),
      Number(rows[0].puanli)
    );
    await this.db.query(
      `INSERT INTO refunds (id, order_id, package_id, return_id, warranty_claim_id, amount_cents, kind, points_cents)
       VALUES (COALESCE($1::uuid, gen_random_uuid()), $2, $3, $4, $5, $6, $7, $8)`,
      [
        refund.id ?? null,
        refund.orderId,
        refund.packageId,
        refund.returnId ?? null,
        refund.warrantyClaimId ?? null,
        cashCents,
        refund.kind,
        pointsCents
      ]
    );
    return cashCents;
  }
}
