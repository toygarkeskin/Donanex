"use strict";

import type { Pool } from "pg";
import { money, binder, paginate } from "./sql";
import type { ListFilters, ReturnReadModel, Row } from "../../../../application/shared/contracts";

/** İade talebinin kalemleri (JSON alt sorgu). */
const RETURN_ITEMS = `
  COALESCE((
    SELECT json_agg(json_build_object(
      'productId', ri.product_id,
      'name', ri.product_name,
      'quantity', ri.quantity,
      'unitPrice', ${money("ri.unit_price_cents")},
      'lineTotal', ${money("ri.unit_price_cents * ri.quantity")},
      'condition', ri.condition
    ) ORDER BY ri.product_name)
    FROM return_items ri WHERE ri.return_id = rr.id
  ), '[]'::json)`;

/** Talebin müşteriye ve mağazaya gösterilen alanları. */
export const RETURN_FIELDS = `
  'id', rr.id,
  'reference', rr.reference,
  'status', rr.status,
  'reason', rr.reason,
  'note', rr.note,
  'storeNote', rr.store_note,
  'refund', CASE WHEN rr.refund_cents IS NULL THEN NULL ELSE ${money("rr.refund_cents")} END,
  'total', ${money("(SELECT COALESCE(SUM(ri.unit_price_cents * ri.quantity), 0) FROM return_items ri WHERE ri.return_id = rr.id)")},
  'createdAt', rr.created_at,
  'decidedAt', rr.decided_at,
  'completedAt', rr.completed_at,
  'items', ${RETURN_ITEMS}`;

/** Bir paketin iade talepleri; sipariş detayına gömülüyor. */
export const PACKAGE_RETURNS = (paketSutunu: string): string => `
  COALESCE((
    SELECT json_agg(json_build_object(${RETURN_FIELDS}) ORDER BY rr.created_at DESC)
    FROM return_requests rr WHERE rr.package_id = ${paketSutunu}
  ), '[]'::json)`;

const STATUSES = ["requested", "approved", "rejected", "completed"];

export class PgReturnReadModel implements ReturnReadModel {
  private readonly db: Pool;

  constructor(pool: Pool) {
    this.db = pool;
  }

  async listForStore(storeId: string, filters: ListFilters): Promise<Row> {
    const { params, bind } = binder([storeId]);
    const where = ["rr.store_id = $1"];
    if (STATUSES.includes(filters.status as string)) where.push(`rr.status = ${bind(filters.status)}`);

    const from = `FROM return_requests rr JOIN orders o ON o.id = rr.order_id WHERE ${where.join(" AND ")}`;
    const count = await this.db.query(`SELECT COUNT(*)::int AS total ${from}`, params);
    const { rows } = await this.db.query(
      `SELECT json_build_object(${RETURN_FIELDS},
                'orderNumber', o.order_number, 'customerName', o.contact_full_name) AS r
       ${from}
       ORDER BY (rr.status IN ('requested', 'approved')) DESC, rr.created_at DESC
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
      `SELECT json_build_object(${RETURN_FIELDS},
                'orderNumber', o.order_number, 'customerName', o.contact_full_name,
                'deliveredAt', op.delivered_at, 'packageStatus', op.status) AS r
       FROM return_requests rr
       JOIN orders o ON o.id = rr.order_id
       JOIN order_packages op ON op.id = rr.package_id
       WHERE (($1::uuid IS NOT NULL AND rr.id = $1::uuid) OR ($2::text IS NOT NULL AND rr.reference = $2))
         AND rr.store_id = $3`,
      [ref.id, ref.number, storeId]
    );
    return rows[0]?.r ?? null;
  }

  async listForUser(userId: string, filters: ListFilters): Promise<Row> {
    const count = await this.db.query("SELECT COUNT(*)::int AS total FROM return_requests WHERE user_id = $1", [userId]);
    const { rows } = await this.db.query(
      `SELECT json_build_object(${RETURN_FIELDS},
                'orderNumber', o.order_number, 'storeName', st.name) AS r
       FROM return_requests rr
       JOIN orders o ON o.id = rr.order_id
       JOIN stores st ON st.id = rr.store_id
       WHERE rr.user_id = $1
       ORDER BY rr.created_at DESC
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
