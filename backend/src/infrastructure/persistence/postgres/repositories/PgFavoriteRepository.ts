"use strict";

import type { Db } from "../pool";
import type { FavoriteRepository, Row } from "../../../../application/shared/contracts";

/** Bir kullanıcının tutabileceği en fazla favori. Sınırsız liste kötüye kullanıma açıktır. */
export const EN_FAZLA_FAVORI = 200;

export class PgFavoriteRepository implements FavoriteRepository {
  private readonly db: Db;

  constructor(client: Db) {
    this.db = client;
  }

  async add(userId: string, productId: string): Promise<"added" | "exists" | "missing" | "limit"> {
    // Kullanıcı satırı kilitlenir: eşzamanlı eklemeler sınırı birlikte aşamaz.
    await this.db.query("SELECT id FROM users WHERE id = $1 FOR UPDATE", [userId]);
    const urun = await this.db.query(
      `SELECT p.id, p.price_cents, p.stock > 0 AS in_stock FROM products p JOIN stores s ON s.id = p.store_id
       WHERE p.id = $1 AND p.status = 'active' AND s.status = 'active'`,
      [productId]
    );
    if (!urun.rows[0]) return "missing";
    const var_ = await this.db.query("SELECT 1 FROM favorites WHERE user_id = $1 AND product_id = $2", [userId, productId]);
    if (var_.rows[0]) return "exists";
    const sayi = await this.db.query("SELECT COUNT(*)::int AS n FROM favorites WHERE user_id = $1", [userId]);
    if (sayi.rows[0].n >= EN_FAZLA_FAVORI) return "limit";
    await this.db.query(
      "INSERT INTO favorites (user_id, product_id, known_price_cents, known_in_stock) VALUES ($1, $2, $3, $4)",
      [userId, productId, urun.rows[0].price_cents, urun.rows[0].in_stock]
    );
    return "added";
  }

  async remove(userId: string, productId: string): Promise<boolean> {
    const r = await this.db.query("DELETE FROM favorites WHERE user_id = $1 AND product_id = $2", [userId, productId]);
    return (r.rowCount ?? 0) > 0;
  }

  async markOutOfStock(): Promise<void> {
    await this.db.query(
      `UPDATE favorites f SET known_in_stock = FALSE FROM products p
       WHERE p.id = f.product_id AND p.stock = 0 AND f.known_in_stock`
    );
  }

  /** Kaba eleme; kesin karar favoriteAlertReason'dadır. Kullanıcıya göre sıralı: tek kişinin ürünleri bir arada gelir. */
  async claimAlertCandidates(input: { limit: number; minDropPercent: number; cooldownHours: number }): Promise<Row[]> {
    const { rows } = await this.db.query(
      `SELECT f.user_id AS "userId", f.product_id AS "productId", p.name, p.slug AS "productSlug", s.slug AS "storeSlug",
              f.known_price_cents::float8 AS "knownPriceCents", p.price_cents::float8 AS "priceCents",
              f.known_in_stock AS "knownInStock", p.stock > 0 AS "inStock"
       FROM favorites f
       JOIN products p ON p.id = f.product_id
       JOIN stores s ON s.id = p.store_id
       JOIN users u ON u.id = f.user_id
       WHERE p.status = 'active' AND s.status = 'active' AND u.status = 'active' AND p.stock > 0
         AND (NOT f.known_in_stock OR p.price_cents * 100 <= f.known_price_cents * (100 - $2::int))
         AND (f.last_alert_at IS NULL OR f.last_alert_at < NOW() - make_interval(hours => $3::int))
       ORDER BY f.user_id, f.product_id
       LIMIT $1
       FOR UPDATE OF f SKIP LOCKED`,
      [input.limit, input.minDropPercent, input.cooldownHours]
    );
    return rows;
  }

  async markAlerted(userId: string, productId: string): Promise<void> {
    await this.db.query(
      `UPDATE favorites f SET known_price_cents = LEAST(f.known_price_cents, p.price_cents), known_in_stock = TRUE, last_alert_at = NOW()
       FROM products p WHERE p.id = f.product_id AND f.user_id = $1 AND f.product_id = $2`,
      [userId, productId]
    );
  }
}
