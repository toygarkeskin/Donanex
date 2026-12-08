"use strict";

import type { Pool } from "pg";
import { paginate } from "./sql";
import type {
  ListFilters,
  NotificationReadModel,
  NotificationTarget,
  Row
} from "../../../../application/shared/contracts";
import type { NotificationMute, PreferenceTopic } from "../../../../domain/notifications/Preferences";

const BILDIRIM = `
  n.id, n.kind, n.title, n.body, n.url,
  n.read_at AS "readAt", n.created_at AS "createdAt"`;

/*
 * Alıcı koşulu tek yerde.
 *
 * "=" yerine IS NOT DISTINCT FROM: yönetim bildirimlerinde scope_id NULL ve
 * SQL'de "NULL = NULL" doğru değil BİLİNMEYEN'dir — eşitlikle yazılsa yönetim
 * paneli kendi bildirimlerini hiç göremezdi.
 */
const ALICI = `n.scope = $1 AND n.scope_id IS NOT DISTINCT FROM $2::uuid`;

export class PgNotificationReadModel implements NotificationReadModel {
  private readonly db: Pool;

  constructor(pool: Pool) {
    this.db = pool;
  }

  /**
   * Bildirim listesi.
   *
   * Okunmamışlar üste ÇIKARILMIYOR, sıralama katı biçimde zaman. Deneme
   * sırasında okunmamışları öne almak kafa karıştırıcı çıktı: kullanıcı bir
   * bildirimi okuyunca satır gözünün önünde aşağıya atlıyordu.
   *
   * Okunmamış sayısı listeyle BİRLİKTE dönüyor (ayrı istek değil): zil hem
   * sayıyı hem listeyi aynı anda gösteriyor, iki istek atmak bir ekranda iki
   * farklı anın verisini yan yana koymak olurdu.
   *
   * Sayı ve liste TEK SORGUDA (tek anlık görüntü). Önceden iki ayrı sorguydu:
   * bildirimi işçi tam ikisinin arasında yazınca liste yeni bildirimi
   * gösteriyor, sayaç onu saymıyordu — zil listedekinden bir eksik okunmamış
   * gösteriyordu (entegrasyon testi ara sıra bu yüzden düşüyordu).
   * LEFT JOIN LATERAL: sayfa boş olsa da sayım satırı dönüyor.
   */
  async list(target: NotificationTarget, paging: ListFilters): Promise<Row> {
    const { rows } = await this.db.query(
      `WITH sayim AS (
         SELECT COUNT(*)::int AS total,
                COUNT(*) FILTER (WHERE n.read_at IS NULL)::int AS unread
           FROM notifications n WHERE ${ALICI}
       )
       SELECT sayim.total AS "__total", sayim.unread AS "__unread", liste.*
         FROM sayim
         LEFT JOIN LATERAL (
           SELECT ${BILDIRIM} FROM notifications n
            WHERE ${ALICI}
            ORDER BY n.created_at DESC, n.id
            LIMIT $3 OFFSET $4
         ) liste ON TRUE`,
      [target.scope, target.scopeId, paging.limit, paging.offset]
    );

    const { __total: total, __unread: unread } = rows[0];
    const bildirimler = rows
      .filter((satir) => satir.id !== null)
      .map(({ __total, __unread, ...bildirim }) => bildirim);
    return { ...paginate(bildirimler, total, paging), unread };
  }

  async mutes(userId: string): Promise<NotificationMute[]> {
    const { rows } = await this.db.query("SELECT topic, channel FROM notification_mutes WHERE user_id = $1", [userId]);
    return rows as NotificationMute[];
  }

  async emailMuted(email: string, topic: PreferenceTopic): Promise<boolean> {
    const { rowCount } = await this.db.query(
      `SELECT 1 FROM notification_mutes m JOIN users u ON u.id = m.user_id
        WHERE LOWER(u.email) = LOWER($1) AND m.topic = $2 AND m.channel = 'email'`,
      [email, topic]
    );
    return (rowCount ?? 0) > 0;
  }

  async countUnread(target: NotificationTarget): Promise<number> {
    const { rows } = await this.db.query(
      `SELECT COUNT(*)::int AS unread FROM notifications n WHERE ${ALICI} AND n.read_at IS NULL`,
      [target.scope, target.scopeId]
    );
    return rows[0].unread;
  }
}
