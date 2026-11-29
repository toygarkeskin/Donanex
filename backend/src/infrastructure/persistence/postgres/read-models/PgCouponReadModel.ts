"use strict";

import type { Pool } from "pg";
import { money, paginate } from "./sql";
import { COUPON_RULE, USAGE_FILTER, USAGE_SQL, couponRow } from "../repositories/PgCouponRepository";
import type { CouponReadModel, ListFilters, Row } from "../../../../application/shared/contracts";
import type { CouponRule } from "../../../../domain/ordering/Coupon";

export class PgCouponReadModel implements CouponReadModel {
  private readonly db: Pool;

  constructor(pool: Pool) {
    this.db = pool;
  }

  /** Mağazanın kuponları, kullanım sayısı ve toplam indirimle. */
  async listForStore(storeId: string, filters: ListFilters): Promise<Row> {
    const count = await this.db.query("SELECT COUNT(*)::int AS total FROM coupons WHERE store_id = $1", [storeId]);
    const { rows } = await this.db.query(
      `SELECT c.id, c.code, c.kind, c.value::bigint AS value, c.active,
              ${money("c.min_subtotal_cents")} AS "minSubtotal",
              CASE WHEN c.max_discount_cents IS NULL THEN NULL ELSE ${money("c.max_discount_cents")} END AS "maxDiscount",
              c.starts_at AS "startsAt", c.ends_at AS "endsAt",
              c.usage_limit AS "usageLimit", c.per_user_limit AS "perUserLimit", c.created_at AS "createdAt",
              COALESCE(k.used, 0)::int AS used,
              ${money("COALESCE(k.discount, 0)")} AS "totalDiscount"
       FROM coupons c
       LEFT JOIN LATERAL (
         SELECT COUNT(*) AS used, SUM(r.discount_cents) AS discount
         FROM coupon_redemptions r
         JOIN orders o ON o.id = r.order_id
         JOIN order_packages op ON op.id = r.package_id
         WHERE r.coupon_id = c.id AND ${USAGE_FILTER}
       ) k ON TRUE
       WHERE c.store_id = $1
       ORDER BY c.active DESC, c.created_at DESC
       LIMIT $2 OFFSET $3`,
      [storeId, filters.limit, filters.offset]
    );
    return paginate(
      rows.map((row) => ({ ...row, value: Number(row.value) })),
      count.rows[0].total,
      filters
    );
  }

  async findByCode(code: string): Promise<CouponRule | null> {
    const { rows } = await this.db.query(
      `SELECT ${COUPON_RULE} FROM coupons c JOIN stores s ON s.id = c.store_id WHERE c.code = $1`,
      [code]
    );
    return rows[0] ? couponRow(rows[0]) : null;
  }

  async usage(couponId: string, buyerKey: string | null): Promise<{ total: number; buyer: number }> {
    const { rows } = await this.db.query(USAGE_SQL, [couponId, buyerKey ?? ""]);
    return rows[0];
  }
}
