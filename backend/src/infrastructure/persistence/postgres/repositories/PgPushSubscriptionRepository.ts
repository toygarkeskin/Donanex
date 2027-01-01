"use strict";

import type { Db } from "../pool";
import type { PushSubscriptionRecord, PushSubscriptionRepository } from "../../../../application/shared/contracts";

/** Bir hesabın en fazla bu kadar tarayıcısı bildirim alır; fazlasında en eskisi düşer. */
const EN_FAZLA = 10;

export class PgPushSubscriptionRepository implements PushSubscriptionRepository {
  private readonly db: Db;

  constructor(client: Db) {
    this.db = client;
  }

  async save(input: PushSubscriptionRecord & { id: string; userId: string; sessionId: string }): Promise<void> {
    await this.db.query(
      `INSERT INTO push_subscriptions (id, user_id, session_id, endpoint, p256dh, auth) VALUES ($1, $2, $3, $4, $5, $6)
       ON CONFLICT (endpoint) DO UPDATE SET user_id = EXCLUDED.user_id, session_id = EXCLUDED.session_id,
         p256dh = EXCLUDED.p256dh, auth = EXCLUDED.auth, created_at = NOW()`,
      [input.id, input.userId, input.sessionId, input.endpoint, input.p256dh, input.auth]
    );
    await this.db.query(
      `DELETE FROM push_subscriptions WHERE id IN (
         SELECT id FROM push_subscriptions WHERE user_id = $1 ORDER BY created_at DESC, id OFFSET ${EN_FAZLA})`,
      [input.userId]
    );
  }

  /** Yalnızca açık oturumların tarayıcıları. */
  async listActive(userId: string, now: Date): Promise<PushSubscriptionRecord[]> {
    const { rows } = await this.db.query(
      `SELECT p.endpoint, p.p256dh, p.auth FROM push_subscriptions p JOIN auth_sessions s ON s.id = p.session_id
       WHERE p.user_id = $1 AND s.revoked_at IS NULL AND s.expires_at > $2`,
      [userId, now]
    );
    return rows as PushSubscriptionRecord[];
  }

  async removeOwned(userId: string, endpoint: string): Promise<void> {
    await this.db.query("DELETE FROM push_subscriptions WHERE user_id = $1 AND endpoint = $2", [userId, endpoint]);
  }

  async removeEndpoint(endpoint: string): Promise<void> {
    await this.db.query("DELETE FROM push_subscriptions WHERE endpoint = $1", [endpoint]);
  }

  async purgeInactive(now: Date): Promise<number> {
    const { rowCount } = await this.db.query(
      `DELETE FROM push_subscriptions p USING auth_sessions s
       WHERE s.id = p.session_id AND (s.revoked_at IS NOT NULL OR s.expires_at <= $1)`,
      [now]
    );
    return rowCount ?? 0;
  }
}
