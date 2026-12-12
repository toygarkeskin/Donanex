"use strict";

import type { Db } from "../pool";
import type { Row, WarrantyRepository } from "../../../../application/shared/contracts";
import { formatWarrantyNumber } from "../../../../domain/ordering/WarrantyClaim";

const CLAIM_WITH_ORDER = `
  wc.id, wc.reference, wc.order_id AS "orderId", wc.package_id AS "packageId",
  wc.store_id AS "storeId", wc.user_id AS "userId", wc.product_id AS "productId",
  wc.product_name AS "productName", wc.unit_price_cents AS "unitPriceCents",
  wc.quantity, wc.status, wc.resolution,
  o.order_number AS "orderNumber", o.contact_email AS "contactEmail",
  o.contact_full_name AS "contactFullName"`;

const CLAIM = `
  wc.id, wc.reference, wc.status, wc.resolution, wc.store_note AS "storeNote",
  wc.refund_cents AS "refundCents"`;

export class PgWarrantyRepository implements WarrantyRepository {
  private readonly db: Db;

  constructor(client: Db) {
    this.db = client;
  }

  async nextReference(): Promise<string> {
    const { rows } = await this.db.query("SELECT nextval('warranty_number_seq') AS value");
    return formatWarrantyNumber(new Date().getUTCFullYear(), rows[0].value);
  }

  async listClaimableItems(packageId: string): Promise<Row[]> {
    const { rows } = await this.db.query(
      `SELECT oi.product_id AS "productId", MIN(oi.product_name) AS "productName",
              -- Ödenen birim fiyat: kupon indirimi birime yukarı yuvarlanarak düşülür
              -- (kısmi iadelerin toplamı ödenen tutarı aşamaz).
              MIN(oi.unit_price_cents - CEIL(oi.discount_cents::numeric / oi.quantity))::bigint AS "unitPriceCents",
              SUM(oi.quantity)::int AS purchased,
              COALESCE((
                SELECT SUM(ri.quantity)::int FROM return_items ri
                JOIN return_requests rr ON rr.id = ri.return_id
                WHERE rr.package_id = $1 AND rr.status <> 'rejected' AND ri.product_id = oi.product_id
              ), 0)
              -- Garantiyle parası iade edilen adet artık müşteride sayılmaz (çift iade olmaz).
              -- Onarım ve değişim düşülmez: o ürün yeniden arızalanabilir.
              + COALESCE((
                SELECT SUM(wr.quantity)::int FROM warranty_claims wr
                WHERE wr.package_id = $1 AND wr.product_id = oi.product_id AND wr.resolution = 'refunded'
              ), 0) AS returned,
              COALESCE((
                SELECT SUM(wc.quantity)::int FROM warranty_claims wc
                WHERE wc.package_id = $1 AND wc.product_id = oi.product_id AND wc.status IN ('requested', 'approved')
              ), 0) AS "openClaims"
       FROM order_items oi
       WHERE oi.package_id = $1
       GROUP BY oi.product_id`,
      [packageId]
    );
    return rows.map((row) => ({ ...row, unitPriceCents: Number(row.unitPriceCents) }));
  }

  async create(input: Row): Promise<Row> {
    await this.db.query(
      `INSERT INTO warranty_claims
         (id, reference, order_id, package_id, store_id, user_id, product_id, product_name,
          unit_price_cents, quantity, description)
       VALUES ($1, $2, $3, $4, $5, $6, $7, $8, $9, $10, $11)`,
      [
        input.id,
        input.reference,
        input.orderId,
        input.packageId,
        input.storeId,
        input.userId,
        input.productId,
        input.productName,
        input.unitPriceCents,
        input.quantity,
        input.description
      ]
    );
    return { id: input.id, reference: input.reference, status: "requested" };
  }

  async lockForStore(ref: { id: string | null; number: string | null }, storeId: string): Promise<Row | null> {
    const { rows } = await this.db.query(
      `SELECT ${CLAIM_WITH_ORDER}
       FROM warranty_claims wc
       JOIN orders o ON o.id = wc.order_id
       WHERE (($1::uuid IS NOT NULL AND wc.id = $1::uuid) OR ($2::text IS NOT NULL AND wc.reference = $2))
         AND wc.store_id = $3
       FOR UPDATE OF wc`,
      [ref.id, ref.number, storeId]
    );
    const row = rows[0];
    return row ? { ...row, unitPriceCents: Number(row.unitPriceCents) } : null;
  }

  async decide(claimId: string, status: string, storeNote: string | null): Promise<Row> {
    const { rows } = await this.db.query(
      `UPDATE warranty_claims wc SET status = $2, store_note = $3, decided_at = NOW()
       WHERE wc.id = $1 RETURNING ${CLAIM}`,
      [claimId, status, storeNote]
    );
    return rows[0];
  }

  async resolve(claimId: string, resolution: string, storeNote: string | null, refundCents: number | null): Promise<Row> {
    const { rows } = await this.db.query(
      `UPDATE warranty_claims wc
       SET status = 'resolved', resolution = $2, store_note = COALESCE($3, store_note),
           refund_cents = $4, resolved_at = NOW()
       WHERE wc.id = $1 RETURNING ${CLAIM}`,
      [claimId, resolution, storeNote, refundCents]
    );
    return rows[0];
  }

  /** Değişim için yeni ürünü stoktan düşer; yeterli stok yoksa false. */
  async takeReplacementStock(productId: string, quantity: number): Promise<boolean> {
    const { rows } = await this.db.query(
      `UPDATE products SET stock = stock - $2, updated_at = NOW()
       WHERE id = $1 AND stock >= $2 RETURNING id`,
      [productId, quantity]
    );
    return rows.length > 0;
  }
}
