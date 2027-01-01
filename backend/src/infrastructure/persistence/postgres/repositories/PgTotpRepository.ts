"use strict";

import type { Db } from "../pool";
import { ALAN, type FieldCipher } from "../../../security/FieldCipher";
import type { TotpRecord, TotpRepository } from "../../../../application/shared/contracts";

/** Doğrulama uygulaması anahtarları; gizli anahtar yalnızca şifreli yazılır. */
export class PgTotpRepository implements TotpRepository {
  private readonly db: Db;
  private readonly cipher: FieldCipher;

  constructor(client: Db, cipher: FieldCipher) {
    this.db = client;
    this.cipher = cipher;
  }

  async isEnabled(userId: string): Promise<boolean> {
    const { rows } = await this.db.query("SELECT 1 FROM user_totp WHERE user_id = $1 AND confirmed_at IS NOT NULL", [userId]);
    return rows.length > 0;
  }

  async lock(userId: string): Promise<TotpRecord | null> {
    const { rows } = await this.db.query(
      `SELECT secret, started_at AS "startedAt", confirmed_at AS "confirmedAt" FROM user_totp WHERE user_id = $1 FOR UPDATE`,
      [userId]
    );
    return rows[0] ? { ...rows[0], secret: this.cipher.decrypt(rows[0].secret, ALAN.TOTP_SECRET) as string } : null;
  }

  /** Onaylı kaydın üzerine yazmaz; yarım kalmış kurulumun anahtarını yeniler. */
  async start(userId: string, secret: string, now: Date): Promise<boolean> {
    const { rowCount } = await this.db.query(
      `INSERT INTO user_totp (user_id, secret, started_at) VALUES ($1, $2, $3)
       ON CONFLICT (user_id) DO UPDATE SET secret = EXCLUDED.secret, started_at = EXCLUDED.started_at
       WHERE user_totp.confirmed_at IS NULL`,
      [userId, this.cipher.encrypt(secret, ALAN.TOTP_SECRET), now]
    );
    return (rowCount ?? 0) > 0;
  }

  async confirm(userId: string, now: Date): Promise<void> {
    await this.db.query("UPDATE user_totp SET confirmed_at = $2 WHERE user_id = $1", [userId, now]);
  }

  /** Atomik: aynı ya da daha eski adım ikinci kez kabul edilmez. */
  async useStep(userId: string, step: number): Promise<boolean> {
    const { rowCount } = await this.db.query("UPDATE user_totp SET last_step = $2 WHERE user_id = $1 AND last_step < $2", [userId, step]);
    return (rowCount ?? 0) > 0;
  }

  async remove(userId: string): Promise<void> {
    await this.db.query("DELETE FROM user_totp WHERE user_id = $1", [userId]);
  }
}
