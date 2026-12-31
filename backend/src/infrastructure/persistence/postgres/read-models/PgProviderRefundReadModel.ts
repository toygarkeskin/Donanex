"use strict";

import type { Pool } from "pg";
import type { ProviderRefundReadModel, Row } from "../../../../application/shared/contracts";

/** Yönetim: sağlayıcıya iletilen iadeler, sorunlular önce. */
export class PgProviderRefundReadModel implements ProviderRefundReadModel {
  private readonly db: Pool;

  constructor(pool: Pool) {
    this.db = pool;
  }

  async list(filters: { status: string | null; limit: number; offset: number }): Promise<{ items: Row[]; total: number }> {
    const where = filters.status ? "WHERE pr.status = $1" : "WHERE ($1::text IS NULL)";
    const count = await this.db.query(`SELECT COUNT(*)::int AS total FROM provider_refunds pr ${where}`, [filters.status]);
    const { rows } = await this.db.query(
      `SELECT pr.refund_id AS "refundId", pr.provider, pr.status, pr.attempts, pr.last_error AS "lastError", pr.note,
              pr.created_at AS "createdAt", pr.updated_at AS "updatedAt",
              COALESCE(r.kind, 'surplus') AS kind, COALESCE(r.amount_cents, p.amount_cents)::bigint AS "amountCents", o.order_number AS "orderNumber", st.name AS "storeName",
              COALESCE((SELECT SUM(price_cents) FROM provider_refund_parts WHERE refund_id = pr.refund_id AND status = 'succeeded'), 0)::bigint AS "doneCents"
       FROM provider_refunds pr
       LEFT JOIN refunds r ON r.id = pr.refund_id
       LEFT JOIN payments p ON p.id = pr.payment_id
       JOIN orders o ON o.id = COALESCE(r.order_id, p.order_id)
       LEFT JOIN order_packages op ON op.id = r.package_id
       LEFT JOIN stores st ON st.id = op.store_id
       ${where}
       ORDER BY CASE pr.status WHEN 'needs_review' THEN 0 WHEN 'failed' THEN 1 WHEN 'processing' THEN 2 WHEN 'pending' THEN 3 ELSE 4 END,
                pr.updated_at DESC
       LIMIT $2 OFFSET $3`,
      [filters.status, filters.limit, filters.offset]
    );
    return {
      items: rows.map((r) => ({ ...r, amountCents: Number(r.amountCents), doneCents: Number(r.doneCents) })),
      total: count.rows[0].total
    };
  }
}
