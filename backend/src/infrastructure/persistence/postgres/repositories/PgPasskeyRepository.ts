"use strict";

import type { Db } from "../pool";
import type { PasskeyRecord, PasskeyRepository } from "../../../../application/shared/contracts";

const COLUMNS = `id, user_id AS "userId", credential_id AS "credentialId", public_key AS "publicKey",
  counter::float8 AS counter, transports, device_type AS "deviceType", backed_up AS "backedUp",
  name, rp_id AS "rpId", created_at AS "createdAt", last_used_at AS "lastUsedAt"`;

const kayit = (row: Record<string, unknown> | undefined): PasskeyRecord | null =>
  row ? ({ ...row, publicKey: new Uint8Array(row.publicKey as Buffer) } as unknown as PasskeyRecord) : null;

export class PgPasskeyRepository implements PasskeyRepository {
  private readonly db: Db;

  constructor(client: Db) {
    this.db = client;
  }

  async create(input: Omit<PasskeyRecord, "createdAt" | "lastUsedAt">): Promise<void> {
    await this.db.query(
      `INSERT INTO webauthn_credentials
         (id, user_id, credential_id, public_key, counter, transports, device_type, backed_up, name, rp_id)
       VALUES ($1, $2, $3, $4, $5, $6, $7, $8, $9, $10)`,
      [
        input.id,
        input.userId,
        input.credentialId,
        Buffer.from(input.publicKey),
        input.counter,
        input.transports,
        input.deviceType,
        input.backedUp,
        input.name,
        input.rpId
      ]
    );
  }

  async findByCredentialId(credentialId: string): Promise<PasskeyRecord | null> {
    const { rows } = await this.db.query(`SELECT ${COLUMNS} FROM webauthn_credentials WHERE credential_id = $1`, [credentialId]);
    return kayit(rows[0]);
  }

  async listForUser(userId: string): Promise<PasskeyRecord[]> {
    const { rows } = await this.db.query(`SELECT ${COLUMNS} FROM webauthn_credentials WHERE user_id = $1 ORDER BY created_at`, [userId]);
    return rows.map((row) => kayit(row) as PasskeyRecord);
  }

  async countForUser(userId: string): Promise<number> {
    const { rows } = await this.db.query("SELECT COUNT(*)::int AS n FROM webauthn_credentials WHERE user_id = $1", [userId]);
    return rows[0].n;
  }

  async rename(id: string, userId: string, name: string): Promise<boolean> {
    const { rowCount } = await this.db.query("UPDATE webauthn_credentials SET name = $3 WHERE id = $1 AND user_id = $2", [
      id,
      userId,
      name
    ]);
    return (rowCount ?? 0) > 0;
  }

  async remove(id: string, userId: string): Promise<PasskeyRecord | null> {
    const { rows } = await this.db.query(
      `DELETE FROM webauthn_credentials WHERE id = $1 AND user_id = $2 RETURNING ${COLUMNS}`,
      [id, userId]
    );
    return kayit(rows[0]);
  }

  async removeAllForUser(userId: string): Promise<number> {
    const { rowCount } = await this.db.query("DELETE FROM webauthn_credentials WHERE user_id = $1", [userId]);
    return rowCount ?? 0;
  }

  async recordUse(id: string, counter: number, now: Date): Promise<boolean> {
    // Sayaç sıfır kalabilir (birçok platform sayaç tutmuyor); ama asla geri gitmez.
    const { rowCount } = await this.db.query(
      `UPDATE webauthn_credentials SET counter = $2, last_used_at = $3
       WHERE id = $1 AND (counter < $2 OR (counter = 0 AND $2 = 0))`,
      [id, counter, now]
    );
    return (rowCount ?? 0) > 0;
  }
}
