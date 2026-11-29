"use strict";

import type { Pool } from "pg";
import { money } from "./sql";
import type { Row, VariantReadModel } from "../../../../application/shared/contracts";

/** Mağaza paneli: ürünün varyant grubu, kardeşleri ve mağazanın grupları. */
export class PgVariantReadModel implements VariantReadModel {
  private readonly db: Pool;

  constructor(pool: Pool) {
    this.db = pool;
  }

  async forProduct(storeId: string, productId: string): Promise<Row | null> {
    const { rows } = await this.db.query(
      `SELECT p.id, p.sku, p.variant_options AS options,
              g.id AS "groupId", g.name AS "groupName", g.axes,
              CASE WHEN g.id IS NULL THEN '[]'::json ELSE (
                SELECT json_agg(json_build_object(
                  'id', v.id, 'name', v.name, 'sku', v.sku, 'options', v.variant_options,
                  'stock', v.stock, 'status', v.status, 'price', ${money("v.price_cents")}
                ) ORDER BY v.variant_key)
                FROM products v WHERE v.variant_group_id = g.id
              ) END AS siblings
       FROM products p
       LEFT JOIN product_variant_groups g ON g.id = p.variant_group_id
       WHERE p.id = $1 AND p.store_id = $2`,
      [productId, storeId]
    );
    if (!rows[0]) return null;
    const groups = await this.db.query(
      `SELECT g.id, g.name, g.axes, (SELECT COUNT(*)::int FROM products v WHERE v.variant_group_id = g.id) AS size
       FROM product_variant_groups g WHERE g.store_id = $1 ORDER BY g.name`,
      [storeId]
    );
    const r = rows[0];
    return {
      productId: r.id,
      sku: r.sku,
      group: r.groupId ? { id: r.groupId, name: r.groupName, axes: r.axes } : null,
      options: r.options,
      siblings: r.siblings,
      storeGroups: groups.rows
    };
  }
}
