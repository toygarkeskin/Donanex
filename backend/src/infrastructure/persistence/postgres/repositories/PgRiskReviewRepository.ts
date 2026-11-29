"use strict";

import type { Db } from "../pool";
import type { RiskReviewRepository, Row } from "../../../../application/shared/contracts";

/** Yönetici risk kararları; yalnızca eklenir. */
export class PgRiskReviewRepository implements RiskReviewRepository {
  private readonly db: Db;

  constructor(client: Db) {
    this.db = client;
  }

  async findOrder(ref: { id: string | null; number: string | null }): Promise<Row | null> {
    const { rows } = await this.db.query(
      `SELECT id, order_number AS "orderNumber" FROM orders
       WHERE ($1::uuid IS NOT NULL AND id = $1::uuid) OR ($2::text IS NOT NULL AND order_number = $2)`,
      [ref.id, ref.number]
    );
    return rows[0] || null;
  }

  async record(input: { id: string; orderId: string; reviewerId: string | null; decision: string; note: string | null }): Promise<Row> {
    const { rows } = await this.db.query(
      `INSERT INTO order_risk_reviews (id, order_id, reviewer_id, decision, note)
       VALUES ($1, $2, $3, $4, $5)
       RETURNING id, decision, note, created_at AS "reviewedAt"`,
      [input.id, input.orderId, input.reviewerId, input.decision, input.note]
    );
    return rows[0];
  }
}
