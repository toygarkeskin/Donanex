"use strict";

import type { Db } from "../pool";
import type { CouponRepository, Row } from "../../../../application/shared/contracts";
import type { CouponInput, CouponRule } from "../../../../domain/ordering/Coupon";

export const COUPON_RULE = `
  c.id, c.store_id AS "storeId", s.name AS "storeName", c.code, c.kind, c.value::bigint AS value,
  c.min_subtotal_cents AS "minSubtotalCents", c.max_discount_cents AS "maxDiscountCents",
  c.starts_at AS "startsAt", c.ends_at AS "endsAt", c.usage_limit AS "usageLimit",
  c.per_user_limit AS "perUserLimit", c.active`;

/** BIGINT sütunları sürücüden metin gelir; kurallar sayıyla çalışır. */
export function couponRow(row: Row): CouponRule {
  return {
    ...(row as CouponRule),
    value: Number(row.value),
    minSubtotalCents: Number(row.minSubtotalCents),
    maxDiscountCents: row.maxDiscountCents === null ? null : Number(row.maxDiscountCents)
  };
}

/**
 * Kullanım sayımı: kuponun uygulandığı paket iptal edildiyse ya da ödeme
 * başarısız olduysa kullanım sayılmaz (hak geri döner). Ödenmemiş sipariş
 * iptalinde sipariş durumu değişmiyor, paketinki değişiyor; bu yüzden paket
 * durumuna bakılıyor.
 */
export const USAGE_FILTER = `op.status <> 'cancelled' AND o.status <> 'payment_failed'`;
export const USAGE_SQL = `
  SELECT COUNT(*)::int AS total,
         COUNT(*) FILTER (WHERE r.buyer_key = $2)::int AS buyer
  FROM coupon_redemptions r
  JOIN orders o ON o.id = r.order_id
  JOIN order_packages op ON op.id = r.package_id
  WHERE r.coupon_id = $1 AND ${USAGE_FILTER}`;

export class PgCouponRepository implements CouponRepository {
  private readonly db: Db;

  constructor(client: Db) {
    this.db = client;
  }

  /** Kod çakışması `23505` olarak yukarı çıkar; komut anlamlı hataya çevirir. */
  async create(input: CouponInput & { id: string; storeId: string; createdBy: string | null }): Promise<Row> {
    const { rows } = await this.db.query(
      `INSERT INTO coupons
         (id, store_id, code, kind, value, min_subtotal_cents, max_discount_cents,
          starts_at, ends_at, usage_limit, per_user_limit, created_by)
       VALUES ($1, $2, $3, $4, $5, $6, $7, $8, $9, $10, $11, $12)
       ON CONFLICT (code) DO NOTHING
       RETURNING id, code`,
      [
        input.id,
        input.storeId,
        input.code,
        input.kind,
        input.value,
        input.minSubtotalCents,
        input.maxDiscountCents,
        input.startsAt,
        input.endsAt,
        input.usageLimit,
        input.perUserLimit,
        input.createdBy
      ]
    );
    return rows[0] || null;
  }

  async setActive(storeId: string, couponId: string, active: boolean): Promise<Row | null> {
    const { rows } = await this.db.query(
      `UPDATE coupons SET active = $3, updated_at = NOW()
       WHERE id = $1 AND store_id = $2
       RETURNING id, code, active`,
      [couponId, storeId, active]
    );
    return rows[0] || null;
  }

  /**
   * Kupon satırı kilitlenir: aynı kuponla eşzamanlı iki sipariş sınırı
   * birlikte aşamaz (ikincisi ilkinin kaydını görerek sayar).
   */
  async lockByCode(code: string): Promise<CouponRule | null> {
    const { rows } = await this.db.query(
      `SELECT ${COUPON_RULE}
       FROM coupons c JOIN stores s ON s.id = c.store_id
       WHERE c.code = $1
       FOR UPDATE OF c`,
      [code]
    );
    return rows[0] ? couponRow(rows[0]) : null;
  }

  async usage(couponId: string, buyerKey: string): Promise<{ total: number; buyer: number }> {
    const { rows } = await this.db.query(USAGE_SQL, [couponId, buyerKey]);
    return rows[0];
  }

  async recordRedemption(input: {
    id: string;
    couponId: string;
    orderId: string;
    packageId: string;
    buyerKey: string;
    discountCents: number;
  }): Promise<void> {
    await this.db.query(
      `INSERT INTO coupon_redemptions (id, coupon_id, order_id, package_id, buyer_key, discount_cents)
       VALUES ($1, $2, $3, $4, $5, $6)`,
      [input.id, input.couponId, input.orderId, input.packageId, input.buyerKey, input.discountCents]
    );
  }
}
