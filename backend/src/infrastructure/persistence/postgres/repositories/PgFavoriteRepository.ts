"use strict";

import type { Db } from "../pool";
import type { FavoriteRepository } from "../../../../application/shared/contracts";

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
      `SELECT p.id FROM products p JOIN stores s ON s.id = p.store_id
       WHERE p.id = $1 AND p.status = 'active' AND s.status = 'active'`,
      [productId]
    );
    if (!urun.rows[0]) return "missing";
    const var_ = await this.db.query("SELECT 1 FROM favorites WHERE user_id = $1 AND product_id = $2", [userId, productId]);
    if (var_.rows[0]) return "exists";
    const sayi = await this.db.query("SELECT COUNT(*)::int AS n FROM favorites WHERE user_id = $1", [userId]);
    if (sayi.rows[0].n >= EN_FAZLA_FAVORI) return "limit";
    await this.db.query("INSERT INTO favorites (user_id, product_id) VALUES ($1, $2)", [userId, productId]);
    return "added";
  }

  async remove(userId: string, productId: string): Promise<boolean> {
    const r = await this.db.query("DELETE FROM favorites WHERE user_id = $1 AND product_id = $2", [userId, productId]);
    return (r.rowCount ?? 0) > 0;
  }
}
