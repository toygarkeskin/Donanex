"use strict";

import type { Db } from "../pool";
import type { AuthSessionRepository, Row } from "../../../../application/shared/contracts";

const COLUMNS = `id, user_id AS "userId", expires_at AS "expiresAt", revoked_at AS "revokedAt"`;

export class PgAuthSessionRepository implements AuthSessionRepository {
  private readonly db: Db;

  constructor(client: Db) {
    this.db = client;
  }

  async create({
    userId,
    tokenHash,
    expiresAt,
    ip,
    userAgent
  }: {
    userId: string;
    tokenHash: string;
    expiresAt: Date;
    ip?: string | null;
    userAgent?: string | null;
  }): Promise<Row> {
    const { rows } = await this.db.query(
      `INSERT INTO auth_sessions (id, user_id, token_hash, expires_at, ip, user_agent)
       VALUES (gen_random_uuid(), $1, $2, $3, $4, $5)
       RETURNING ${COLUMNS}`,
      [userId, tokenHash, expiresAt, ip, userAgent ? String(userAgent).slice(0, 300) : null]
    );
    return rows[0];
  }

  async findByTokenHash(tokenHash: string): Promise<Row | null> {
    const { rows } = await this.db.query(`SELECT ${COLUMNS} FROM auth_sessions WHERE token_hash = $1`, [tokenHash]);
    return rows[0] || null;
  }

  async findActiveByTokenHash(tokenHash: string, now: Date): Promise<Row | null> {
    const { rows } = await this.db.query(
      `SELECT ${COLUMNS} FROM auth_sessions
       WHERE token_hash = $1 AND revoked_at IS NULL AND expires_at > $2`,
      [tokenHash, now]
    );
    return rows[0] || null;
  }

  async findActiveById(id: string | null, now: Date): Promise<Row | null> {
    if (!id) return null;
    const { rows } = await this.db.query(
      `SELECT ${COLUMNS} FROM auth_sessions
       WHERE id = $1 AND revoked_at IS NULL AND expires_at > $2`,
      [id, now]
    );
    return rows[0] || null;
  }

  async revoke(id: string | null): Promise<void> {
    if (!id) return;
    await this.db.query("UPDATE auth_sessions SET revoked_at = NOW() WHERE id = $1 AND revoked_at IS NULL", [id]);
  }

  async revokeOwned(id: string, userId: string): Promise<boolean> {
    const { rowCount } = await this.db.query(
      "UPDATE auth_sessions SET revoked_at = NOW() WHERE id = $1 AND user_id = $2 AND revoked_at IS NULL",
      [id, userId]
    );
    return (rowCount ?? 0) > 0;
  }

  async listActiveIds(userId: string, now: Date, exceptId: string | null = null): Promise<string[]> {
    const { rows } = await this.db.query(
      `SELECT id FROM auth_sessions
       WHERE user_id = $1 AND revoked_at IS NULL AND expires_at > $2
         AND ($3::uuid IS NULL OR id <> $3::uuid)`,
      [userId, now, exceptId]
    );
    return rows.map((r) => r.id as string);
  }

  async seenUserAgent(userId: string, userAgent: string | null): Promise<{ any: boolean; same: boolean }> {
    const { rows } = await this.db.query(
      `SELECT COUNT(*)::int AS hepsi,
              COUNT(*) FILTER (WHERE user_agent IS NOT DISTINCT FROM $2)::int AS ayni
       FROM auth_sessions WHERE user_id = $1`,
      [userId, userAgent ? String(userAgent).slice(0, 300) : null]
    );
    return { any: rows[0].hepsi > 0, same: rows[0].ayni > 0 };
  }

  async revokeAllForUser(userId: string): Promise<void> {
    await this.db.query("UPDATE auth_sessions SET revoked_at = NOW() WHERE user_id = $1 AND revoked_at IS NULL", [
      userId
    ]);
  }

  async purgeExpired(): Promise<void> {
    await this.db.query("DELETE FROM auth_sessions WHERE expires_at < NOW() - INTERVAL '7 days'");
  }
}
