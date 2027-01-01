"use strict";

import type { Db } from "../pool";
import type { TotpCredential, TotpRepository } from "../../../../application/shared/contracts";
import { ALAN, type FieldCipher } from "../../../security/FieldCipher";

/** Doğrulama uygulaması sırları; veritabanında yalnızca şifreli hâli durur. */
export class PgTotpRepository implements TotpRepository {
  private readonly db: Db;
  private readonly cipher: FieldCipher;

  constructor(client: Db, cipher: FieldCipher) {
    this.db = client;
    this.cipher = cipher;
  }

  async find(userId: string): Promise<TotpCredential | null> {
    const { rows } = await this.db.query(
      `SELECT secret_enc AS "secretEnc", confirmed_at AS "confirmedAt" FROM totp_credentials WHERE user_id = $1`,
      [userId]
    );
    if (!rows.length) return null;
    return { secret: this.cipher.decrypt(rows[0].secretEnc, ALAN.TOTP_SECRET) as string, confirmedAt: rows[0].confirmedAt };
  }

  async isActive(userId: string): Promise<boolean> {
    const { rows } = await this.db.query("SELECT 1 FROM totp_credentials WHERE user_id = $1 AND confirmed_at IS NOT NULL", [userId]);
    return rows.length > 0;
  }

  /** Etkin kayıt EZİLMEZ: koşul veritabanında, eşzamanlı iki istekte de geçerli. */
  async savePending({ id, userId, secret }: { id: string; userId: string; secret: string }): Promise<boolean> {
    const { rows } = await this.db.query(
      `INSERT INTO totp_credentials (id, user_id, secret_enc) VALUES ($1, $2, $3)
       ON CONFLICT (user_id) DO UPDATE SET secret_enc = EXCLUDED.secret_enc, last_used_step = 0, created_at = NOW()
         WHERE totp_credentials.confirmed_at IS NULL
       RETURNING 1`,
      [id, userId, this.cipher.encrypt(secret, ALAN.TOTP_SECRET)]
    );
    return rows.length > 0;
  }

  async confirm(userId: string, step: number, now: Date): Promise<boolean> {
    const { rows } = await this.db.query(
      `UPDATE totp_credentials SET confirmed_at = $3, last_used_step = $2
       WHERE user_id = $1 AND confirmed_at IS NULL RETURNING 1`,
      [userId, step, now]
    );
    return rows.length > 0;
  }

  /** Aynı ya da daha eski adım ikinci kez geçmez (atomik). */
  async useStep(userId: string, step: number): Promise<boolean> {
    const { rows } = await this.db.query(
      `UPDATE totp_credentials SET last_used_step = $2
       WHERE user_id = $1 AND confirmed_at IS NOT NULL AND last_used_step < $2 RETURNING 1`,
      [userId, step]
    );
    return rows.length > 0;
  }

  async remove(userId: string): Promise<boolean> {
    const { rows } = await this.db.query("DELETE FROM totp_credentials WHERE user_id = $1 RETURNING confirmed_at", [userId]);
    return rows.length > 0 && rows[0].confirmed_at !== null;
  }
}
