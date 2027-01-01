"use strict";

import type { Pool } from "pg";
import { ALAN, looksLikePhone, type FieldCipher } from "../../../security/FieldCipher";
import { escapeLike, binder, paginate } from "./sql";
import type { RoleAssignment as RoleAssignmentRow } from "../../../../domain/identity/AccessPolicy";
import type { ListFilters, Row, UserReadModel } from "../../../../application/shared/contracts";

export class PgUserReadModel implements UserReadModel {
  private readonly db: Pool;
  private readonly cipher: FieldCipher;

  constructor(pool: Pool, cipher: FieldCipher) {
    this.db = pool;
    this.cipher = cipher;
  }

  async getProfile(userId: string): Promise<Row | null> {
    const { rows } = await this.db.query(
      `SELECT id, email, full_name AS "fullName", phone,
              email_verified AS "emailVerified", status, created_at AS "createdAt"
       FROM users WHERE id = $1`,
      [userId]
    );
    return rows[0] ? { ...rows[0], phone: this.cipher.decrypt(rows[0].phone, ALAN.USER_PHONE) } : null;
  }

  /** AccessPolicy'nin kurulduğu kaynak: rol atamaları ve getirdikleri izinler. */
  async getAccessPolicy(userId: string): Promise<RoleAssignmentRow[]> {
    const { rows } = await this.db.query(
      `SELECT ur.role_code AS "roleCode",
              ur.store_id  AS "storeId",
              COALESCE(ARRAY_AGG(rp.permission_code) FILTER (WHERE rp.permission_code IS NOT NULL), '{}') AS permissions
       FROM user_roles ur
       LEFT JOIN role_permissions rp ON rp.role_code = ur.role_code
       WHERE ur.user_id = $1
       GROUP BY ur.role_code, ur.store_id`,
      [userId]
    );
    return rows;
  }

  async isSessionRevoked(sessionId: string): Promise<boolean> {
    const { rows } = await this.db.query("SELECT 1 FROM auth_sessions WHERE id = $1 AND revoked_at IS NOT NULL", [sessionId]);
    return rows.length > 0;
  }

  async getSessionVersion(userId: string): Promise<number | null> {
    const { rows } = await this.db.query("SELECT session_version AS version, status FROM users WHERE id = $1", [
      userId
    ]);
    if (!rows[0] || rows[0].status !== "active") return null;
    return rows[0].version;
  }

  async listAddresses(userId: string): Promise<Row[]> {
    const { rows } = await this.db.query(
      `SELECT id, title, full_name AS "fullName", phone, city, district, line,
              postal_code AS "postalCode"
       FROM user_addresses WHERE user_id = $1 ORDER BY created_at`,
      [userId]
    );
    return rows.map((r) => ({
      ...r,
      fullName: this.cipher.decrypt(r.fullName, ALAN.ADDRESS_FULL_NAME),
      phone: this.cipher.decrypt(r.phone, ALAN.ADDRESS_PHONE),
      line: this.cipher.decrypt(r.line, ALAN.ADDRESS_LINE),
      postalCode: this.cipher.decrypt(r.postalCode, ALAN.ADDRESS_POSTAL)
    }));
  }

  async listPasskeys(userId: string): Promise<Row[]> {
    const { rows } = await this.db.query(
      `SELECT id, name, device_type AS "deviceType", backed_up AS "backedUp", transports,
              rp_id AS "rpId", created_at AS "createdAt", last_used_at AS "lastUsedAt"
       FROM webauthn_credentials WHERE user_id = $1 ORDER BY created_at`,
      [userId]
    );
    return rows;
  }

  async listSessions(userId: string, now: Date): Promise<Row[]> {
    // Son etkinlik: oturuma bağlı en son yenileme jetonu (jeton her yenilemede dönüyor).
    const { rows } = await this.db.query(
      `SELECT s.id, s.ip, s.user_agent AS "userAgent", s.created_at AS "createdAt", s.expires_at AS "expiresAt",
              COALESCE(MAX(r.created_at), s.created_at) AS "lastActiveAt",
              COALESCE(ARRAY_AGG(DISTINCT r.client_id) FILTER (WHERE r.client_id IS NOT NULL), '{}') AS clients
       FROM auth_sessions s
       LEFT JOIN oauth_refresh_tokens r ON r.session_id = s.id
       WHERE s.user_id = $1 AND s.revoked_at IS NULL AND s.expires_at > $2
       GROUP BY s.id
       ORDER BY "lastActiveAt" DESC`,
      [userId, now]
    );
    return rows;
  }

  async listSecurityEvents(userId: string, limit: number): Promise<Row[]> {
    const { rows } = await this.db.query(
      `SELECT id::text AS id, action, created_at AS "createdAt", ip, user_agent AS "userAgent",
              metadata->>'yontem' AS method, metadata->>'name' AS "passkeyName"
       FROM audit_log
       WHERE (actor_user_id = $1
         AND (action IN ('user.signed_in', 'user.password_changed', 'user.password_reset', 'user.login_code_locked',
                         'user.passkey_added', 'user.passkey_removed', 'user.passkey_renamed', 'user.passkey_failed',
                         'user.session_revoked', 'user.other_sessions_revoked', 'user.trusted_devices_forgotten',
                         'user.recovery_codes_generated', 'user.recovery_code_used', 'user.totp_enabled', 'user.totp_disabled',
                         'user.device_pairing_approved', 'user.device_pairing_denied', 'user.data_exported')))
          -- Hatalı parola ve yönetici işlemleri kullanıcı adına değil, kullanıcı ÜZERİNDE kaydediliyor.
          OR (resource_type = 'user' AND resource_id = $1::text
              AND action IN ('user.signin_failed', 'user.signin_blocked', 'user.signin_throttled', 'user.sessions_revoked_by_admin'))
       ORDER BY created_at DESC LIMIT $2`,
      [userId, limit]
    );
    return rows;
  }

  async securityCounts(
    userId: string,
    now: Date
  ): Promise<{ trustedDevices: number; recentFailures: number; emailVerified: boolean; recoveryCodes: number; totpEnabled: boolean }> {
    const { rows } = await this.db.query(
      `SELECT
         (SELECT COUNT(*)::int FROM trusted_devices WHERE user_id = $1 AND expires_at > $2) AS "trustedDevices",
         (SELECT COUNT(*)::int FROM audit_log
            WHERE actor_user_id = $1 AND action IN ('user.login_code_locked', 'user.passkey_failed')
              AND created_at > $2::timestamptz - INTERVAL '30 days') AS "recentFailures",
         (SELECT email_verified FROM users WHERE id = $1) AS "emailVerified",
         (SELECT COUNT(*)::int FROM recovery_codes WHERE user_id = $1 AND used_at IS NULL) AS "recoveryCodes",
         EXISTS (SELECT 1 FROM totp_credentials WHERE user_id = $1 AND confirmed_at IS NOT NULL) AS "totpEnabled"`,
      [userId, now]
    );
    return {
      trustedDevices: rows[0].trustedDevices,
      recentFailures: rows[0].recentFailures,
      emailVerified: Boolean(rows[0].emailVerified),
      recoveryCodes: rows[0].recoveryCodes,
      totpEnabled: rows[0].totpEnabled
    };
  }

  async listForAdmin(filters: ListFilters): Promise<Row> {
    const { params, bind } = binder();
    const where: string[] = [];

    if (filters.search) {
      const term = bind(`%${escapeLike(filters.search)}%`);
      // Telefon şifreli: yalnızca tam numara, kör indeksle.
      const telefon = looksLikePhone(filters.search)
        ? ` OR u.phone_bidx = ${bind(this.cipher.phoneIndex(filters.search, ALAN.USER_PHONE))}`
        : "";
      where.push(`(u.full_name ILIKE ${term} OR u.email ILIKE ${term}${telefon})`);
    }
    if (filters.status) where.push(`u.status = ${bind(filters.status)}`);
    if (filters.role) {
      where.push(
        `EXISTS (SELECT 1 FROM user_roles ur WHERE ur.user_id = u.id AND ur.role_code = ${bind(filters.role)})`
      );
    }

    const from = `FROM users u ${where.length ? `WHERE ${where.join(" AND ")}` : ""}`;
    const count = await this.db.query(`SELECT COUNT(*)::int AS total ${from}`, params);
    const { rows } = await this.db.query(
      `SELECT u.id, u.email, u.full_name AS "fullName", u.status,
              u.email_verified AS "emailVerified", u.created_at AS "createdAt",
              u.last_login_at AS "lastLoginAt",
              COALESCE((
                SELECT json_agg(json_build_object(
                  'roleCode', ur.role_code, 'storeId', ur.store_id, 'storeName', st.name
                ) ORDER BY ur.role_code)
                FROM user_roles ur
                LEFT JOIN stores st ON st.id = ur.store_id
                WHERE ur.user_id = u.id
              ), '[]'::json) AS roles
       ${from}
       ORDER BY u.created_at DESC
       LIMIT ${bind(filters.limit)} OFFSET ${bind(filters.offset)}`,
      params
    );
    return paginate(rows, count.rows[0].total, filters);
  }
}
