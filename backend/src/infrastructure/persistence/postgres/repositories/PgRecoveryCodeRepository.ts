"use strict";

import type { Db } from "../pool";
import type { RecoveryCodeRepository } from "../../../../application/shared/contracts";

export class PgRecoveryCodeRepository implements RecoveryCodeRepository {
  private readonly db: Db;

  constructor(client: Db) {
    this.db = client;
  }

  /** Eski kodların hepsi silinir, yenileri yazılır (tek transaction içinde). */
  async replaceAll(userId: string, hashes: readonly string[]): Promise<void> {
    await this.db.query("DELETE FROM recovery_codes WHERE user_id = $1", [userId]);
    for (const hash of hashes) {
      await this.db.query("INSERT INTO recovery_codes (user_id, code_hash) VALUES ($1, $2)", [userId, hash]);
    }
  }

  /** Kullanılmamış kodu ATOMİK olarak kullanılmış işaretler; eşzamanlı ikinci kullanım false alır. */
  async consume(userId: string, hash: string, now: Date): Promise<boolean> {
    const { rows } = await this.db.query(
      `UPDATE recovery_codes SET used_at = $3
       WHERE user_id = $1 AND code_hash = $2 AND used_at IS NULL
       RETURNING 1`,
      [userId, hash, now]
    );
    return rows.length > 0;
  }

  async remaining(userId: string): Promise<number> {
    const { rows } = await this.db.query(
      "SELECT COUNT(*)::int AS n FROM recovery_codes WHERE user_id = $1 AND used_at IS NULL",
      [userId]
    );
    return rows[0].n;
  }
}
