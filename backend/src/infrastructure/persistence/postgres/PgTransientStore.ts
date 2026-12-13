"use strict";

import type { Pool } from "pg";
import type { TransientStore } from "../../../application/shared/contracts";

/** Süresi dolan kayıt yok sayılır; satırı zamanlanmış temizlik siler. */
export class PgTransientStore implements TransientStore {
  private readonly db: Pool;

  constructor(pool: Pool) {
    this.db = pool;
  }

  async set(key: string, value: unknown, ttlSeconds: number): Promise<void> {
    await this.db.query(
      `INSERT INTO transient_entries (key, value, expires_at)
       VALUES ($1, $2, NOW() + make_interval(secs => $3))
       ON CONFLICT (key) DO UPDATE SET value = EXCLUDED.value, expires_at = EXCLUDED.expires_at`,
      [key, JSON.stringify(value), ttlSeconds]
    );
  }

  async get<T = any>(key: string): Promise<T | null> {
    const { rows } = await this.db.query("SELECT value FROM transient_entries WHERE key = $1 AND expires_at > NOW()", [key]);
    return rows.length ? (rows[0].value as T) : null;
  }

  /** DELETE … RETURNING tek komuttur: iki eşzamanlı istek aynı kaydı alamaz. */
  async take<T = any>(key: string): Promise<T | null> {
    const { rows } = await this.db.query("DELETE FROM transient_entries WHERE key = $1 AND expires_at > NOW() RETURNING value", [key]);
    return rows.length ? (rows[0].value as T) : null;
  }

  async purgeExpired(): Promise<void> {
    await this.db.query("DELETE FROM transient_entries WHERE expires_at <= NOW()");
  }
}
