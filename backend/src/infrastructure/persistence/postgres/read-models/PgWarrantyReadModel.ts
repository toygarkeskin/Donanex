"use strict";

import type { Pool } from "pg";
import { ALAN, type FieldCipher } from "../../../security/FieldCipher";
import { money, binder, paginate } from "./sql";
import type { ListFilters, Row, WarrantyReadModel } from "../../../../application/shared/contracts";

/** Garanti talebinin müşteriye ve mağazaya gösterilen alanları. */
export const WARRANTY_FIELDS = `
  'id', wc.id,
  'reference', wc.reference,
  'status', wc.status,
  'resolution', wc.resolution,
  'productId', wc.product_id,
  'productName', wc.product_name,
  'quantity', wc.quantity,
  'unitPrice', ${money("wc.unit_price_cents")},
  'description', wc.description,
  'storeNote', wc.store_note,
  'refund', CASE WHEN wc.refund_cents IS NULL THEN NULL ELSE ${money("wc.refund_cents")} END,
  'createdAt', wc.created_at,
  'decidedAt', wc.decided_at,
  'resolvedAt', wc.resolved_at`;

/** Bir paketin garanti talepleri; sipariş detayına gömülüyor. */
export const PACKAGE_WARRANTY_CLAIMS = (paketSutunu: string): string => `
  COALESCE((
    SELECT json_agg(json_build_object(${WARRANTY_FIELDS}) ORDER BY wc.created_at DESC)
    FROM warranty_claims wc WHERE wc.package_id = ${paketSutunu}
  ), '[]'::json)`;

const STATUSES = ["requested", "approved", "rejected", "resolved"];

export class PgWarrantyReadModel implements WarrantyReadModel {
  private readonly db: Pool;
  private readonly cipher: FieldCipher;

  constructor(pool: Pool, cipher: FieldCipher) {
    this.db = pool;
    this.cipher = cipher;
  }

  async listForStore(storeId: string, filters: ListFilters): Promise<Row> {
    const { params, bind } = binder([storeId]);
    const where = ["wc.store_id = $1"];
    if (STATUSES.includes(filters.status as string)) where.push(`wc.status = ${bind(filters.status)}`);

    const from = `FROM warranty_claims wc JOIN orders o ON o.id = wc.order_id WHERE ${where.join(" AND ")}`;
    const count = await this.db.query(`SELECT COUNT(*)::int AS total ${from}`, params);
    const { rows } = await this.db.query(
      `SELECT json_build_object(${WARRANTY_FIELDS},
                'orderNumber', o.order_number, 'customerName', o.contact_full_name) AS r
       ${from}
       ORDER BY (wc.status IN ('requested', 'approved')) DESC, wc.created_at DESC
       LIMIT ${bind(filters.limit)} OFFSET ${bind(filters.offset)}`,
      params
    );
    return paginate(
      rows.map((row) => row.r),
      count.rows[0].total,
      filters
    );
  }

  async getForStore(ref: { id: string | null; number: string | null }, storeId: string): Promise<Row | null> {
    const { rows } = await this.db.query(
      `SELECT json_build_object(${WARRANTY_FIELDS},
                'orderNumber', o.order_number, 'customerName', o.contact_full_name,
                'customerPhone', o.contact_phone, 'shippingAddress', o.shipping_address,
                'deliveredAt', op.delivered_at,
                'stock', (SELECT p.stock FROM products p WHERE p.id = wc.product_id)) AS r
       FROM warranty_claims wc
       JOIN orders o ON o.id = wc.order_id
       JOIN order_packages op ON op.id = wc.package_id
       WHERE (($1::uuid IS NOT NULL AND wc.id = $1::uuid) OR ($2::text IS NOT NULL AND wc.reference = $2))
         AND wc.store_id = $3`,
      [ref.id, ref.number, storeId]
    );
    const r = rows[0]?.r;
    if (!r) return null;
    // Müşteri telefonu ve teslimat adresi şifreli saklanıyor.
    return {
      ...r,
      customerPhone: this.cipher.decrypt(r.customerPhone, ALAN.ORDER_PHONE),
      shippingAddress: this.cipher.decryptJson(r.shippingAddress, ALAN.ORDER_ADDRESS)
    };
  }

  async listForUser(userId: string, filters: ListFilters): Promise<Row> {
    const count = await this.db.query("SELECT COUNT(*)::int AS total FROM warranty_claims WHERE user_id = $1", [userId]);
    const { rows } = await this.db.query(
      `SELECT json_build_object(${WARRANTY_FIELDS},
                'orderNumber', o.order_number, 'storeName', st.name) AS r
       FROM warranty_claims wc
       JOIN orders o ON o.id = wc.order_id
       JOIN stores st ON st.id = wc.store_id
       WHERE wc.user_id = $1
       ORDER BY wc.created_at DESC
       LIMIT $2 OFFSET $3`,
      [userId, filters.limit, filters.offset]
    );
    return paginate(
      rows.map((row) => row.r),
      count.rows[0].total,
      filters
    );
  }
}
