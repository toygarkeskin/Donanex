"use strict";

import type { Pool } from "pg";
import { binder, escapeLike, paginate } from "./sql";
import type { ListFilters, Row, SecurityReadModel } from "../../../../application/shared/contracts";

/** Pano için "güvenlik olayı" sayılan eylemler. */
export const SECURITY_ACTIONS = [
  "user.signin_failed",
  "user.signin_blocked",
  "user.signin_throttled",
  "user.login_code_locked",
  "user.passkey_failed",
  "user.signed_in",
  "user.password_changed",
  "user.password_reset",
  "user.passkey_added",
  "user.passkey_removed",
  "user.session_revoked",
  "user.other_sessions_revoked",
  "user.sessions_revoked_by_admin",
  "user.recovery_codes_generated",
  "user.recovery_code_used",
  "user.totp_enabled",
  "user.totp_disabled",
  "user.device_pairing_approved",
  "user.device_pairing_denied",
  "user.data_exported",
  "user.suspended",
  "user.active",
  "role.assigned",
  "role.revoked"
] as const;

/** Başarısızlık sayılanlar: hedef alınan hesap ve kaynak IP sıralaması bunlardan. */
const FAILURES = "('user.signin_failed', 'user.signin_blocked', 'user.signin_throttled', 'user.login_code_locked', 'user.passkey_failed')";

/**
 * Yönetici güvenlik panosu: sistem geneli sayılar, en çok hedef alınan
 * hesaplar, en çok başarısız deneme yapan IP'ler ve aranabilir olay listesi.
 *
 * Hesap, olayın HANGİ HESAP ÜZERİNDE olduğuna göre bulunuyor: kullanıcıyla
 * ilgili olaylarda resource_id (hatalı parola, yönetici işlemi, giriş),
 * diğerlerinde işlemi yapan (actor_user_id).
 */
const HESAP = `CASE WHEN a.resource_type = 'user' AND a.resource_id IS NOT NULL THEN a.resource_id ELSE a.actor_user_id::text END`;

export class PgSecurityReadModel implements SecurityReadModel {
  private readonly db: Pool;

  constructor(pool: Pool) {
    this.db = pool;
  }

  async overview(now: Date): Promise<Row> {
    const sayilar = await this.db.query(
      `SELECT
         COUNT(*) FILTER (WHERE action = 'user.signin_failed' AND created_at > $1::timestamptz - INTERVAL '24 hours')::int AS "failedSignIns24h",
         COUNT(*) FILTER (WHERE action = 'user.signin_failed' AND created_at > $1::timestamptz - INTERVAL '7 days')::int AS "failedSignIns7d",
         COUNT(*) FILTER (WHERE action = 'user.login_code_locked' AND created_at > $1::timestamptz - INTERVAL '7 days')::int AS "lockedCodes7d",
         COUNT(*) FILTER (WHERE action = 'user.passkey_failed' AND created_at > $1::timestamptz - INTERVAL '7 days')::int AS "passkeyFailures7d",
         COUNT(*) FILTER (WHERE action = 'user.signin_blocked' AND created_at > $1::timestamptz - INTERVAL '7 days')::int AS "blockedSignIns7d",
         COUNT(*) FILTER (WHERE action = 'user.signed_in' AND created_at > $1::timestamptz - INTERVAL '24 hours')::int AS "signIns24h"
       FROM audit_log
       WHERE created_at > $1::timestamptz - INTERVAL '7 days'`,
      [now]
    );
    const durum = await this.db.query(
      `SELECT
         (SELECT COUNT(*)::int FROM users WHERE status = 'suspended') AS "suspendedUsers",
         (SELECT COUNT(*)::int FROM users WHERE email_verified = FALSE) AS "unverifiedUsers",
         (SELECT COUNT(DISTINCT user_id)::int FROM webauthn_credentials) AS "usersWithPasskey",
         (SELECT COUNT(*)::int FROM users) AS "totalUsers",
         (SELECT COUNT(*)::int FROM auth_sessions WHERE revoked_at IS NULL AND expires_at > $1) AS "activeSessions"`,
      [now]
    );
    const hedefler = await this.db.query(
      `SELECT u.id, u.email, u.full_name AS "fullName", u.status, COUNT(*)::int AS failures, MAX(a.created_at) AS "lastAt"
       FROM audit_log a
       JOIN users u ON u.id::text = ${HESAP}
       WHERE a.action IN ${FAILURES} AND a.created_at > $1::timestamptz - INTERVAL '24 hours'
       GROUP BY u.id
       ORDER BY failures DESC, "lastAt" DESC
       LIMIT 10`,
      [now]
    );
    const ipler = await this.db.query(
      `SELECT a.ip, COUNT(*)::int AS failures, COUNT(DISTINCT ${HESAP})::int AS accounts, MAX(a.created_at) AS "lastAt"
       FROM audit_log a
       WHERE a.action IN ${FAILURES} AND a.ip IS NOT NULL AND a.created_at > $1::timestamptz - INTERVAL '24 hours'
       GROUP BY a.ip
       ORDER BY failures DESC, "lastAt" DESC
       LIMIT 10`,
      [now]
    );
    return {
      ...sayilar.rows[0],
      ...durum.rows[0],
      targetedAccounts: hedefler.rows,
      sourceIps: ipler.rows
    };
  }

  async listEvents(filters: ListFilters): Promise<Row> {
    const { params, bind } = binder();
    const where = [`a.action = ANY(${bind([...SECURITY_ACTIONS])})`];
    if (filters.action) where.push(`a.action = ${bind(filters.action)}`);
    if (filters.failuresOnly) where.push(`a.action IN ${FAILURES}`);
    if (filters.ip) where.push(`a.ip = ${bind(filters.ip)}`);
    if (filters.userId) where.push(`${HESAP} = ${bind(filters.userId)}`);
    if (filters.search) {
      const term = bind(`%${escapeLike(filters.search)}%`);
      where.push(`(u.email ILIKE ${term} OR u.full_name ILIKE ${term} OR a.ip ILIKE ${term} OR a.metadata->>'email' ILIKE ${term})`);
    }

    const from = `FROM audit_log a LEFT JOIN users u ON u.id::text = ${HESAP} WHERE ${where.join(" AND ")}`;
    const count = await this.db.query(`SELECT COUNT(*)::int AS total ${from}`, params);
    const { rows } = await this.db.query(
      `SELECT a.id::text AS id, a.action, a.created_at AS "createdAt", a.ip, a.user_agent AS "userAgent",
              a.metadata, u.id AS "userId", u.email, u.full_name AS "fullName",
              (a.actor_user_id IS NOT NULL AND a.actor_user_id::text <> COALESCE(a.resource_id, '')
                AND a.resource_type = 'user') AS "byOther"
       ${from}
       ORDER BY a.created_at DESC
       LIMIT ${bind(filters.limit)} OFFSET ${bind(filters.offset)}`,
      params
    );
    return paginate(rows, count.rows[0].total, filters);
  }
}
