"use strict";

import type { Pool } from "pg";
import { paginate } from "./sql";
import type { ListFilters, Row, StockMovementReadModel } from "../../../../application/shared/contracts";

export class PgStockMovementReadModel implements StockMovementReadModel {
  private readonly db: Pool;

  constructor(pool: Pool) {
    this.db = pool;
  }

  /** Mağaza kimliği sorgunun parçası: başka mağazanın ürün geçmişi görünmez. */
  async listForProduct(storeId: string, productId: string, filters: ListFilters): Promise<Row> {
    const count = await this.db.query(
      "SELECT COUNT(*)::int AS total FROM stock_movements WHERE store_id = $1 AND product_id = $2",
      [storeId, productId]
    );
    const { rows } = await this.db.query(
      `SELECT m.id::text AS id, m.delta, m.stock_after AS "stockAfter", m.reason,
              m.reference_type AS "referenceType", m.reference, m.created_at AS "createdAt",
              u.full_name AS "actorName"
       FROM stock_movements m
       LEFT JOIN users u ON u.id = m.actor_user_id
       WHERE m.store_id = $1 AND m.product_id = $2
       ORDER BY m.id DESC
       LIMIT $3 OFFSET $4`,
      [storeId, productId, filters.limit, filters.offset]
    );
    const toplam = await this.db.query(
      `SELECT COALESCE(SUM(delta), 0)::int AS "ledgerTotal",
              (SELECT stock FROM products WHERE id = $2 AND store_id = $1) AS "currentStock"
       FROM stock_movements WHERE store_id = $1 AND product_id = $2`,
      [storeId, productId]
    );
    return { ...paginate(rows, count.rows[0].total, filters), ...toplam.rows[0] };
  }
}
