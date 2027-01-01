"use strict";

import type { Db } from "../pool";
import type { AccountDeletionRepository, Row } from "../../../../application/shared/contracts";
import { ALAN, type FieldCipher } from "../../../security/FieldCipher";

export const SILINMIS_AD = "Silinmiş kullanıcı";

/**
 * Hesap silme: kişisel veriler silinir ya da anonimleşir; mali kayıtlar
 * (sipariş tutarları, ödemeler, iadeler) saklama süresince kalır.
 */
export class PgAccountDeletionRepository implements AccountDeletionRepository {
  private readonly db: Db;
  private readonly cipher: FieldCipher;

  constructor(client: Db, cipher: FieldCipher) {
    this.db = client;
    this.cipher = cipher;
  }

  /** Silmeyi engelleyen durumlar: mağaza sahipliği, açık sipariş, açık iade/garanti. */
  async blockers(userId: string): Promise<Row> {
    const { rows } = await this.db.query(
      `SELECT
         EXISTS (SELECT 1 FROM user_roles ur JOIN stores s ON s.id = ur.store_id
                 WHERE ur.user_id = $1 AND ur.role_code = 'STORE_OWNER' AND s.status <> 'suspended') AS "ownsStore",
         COALESCE((SELECT array_agg(DISTINCT o.order_number) FROM orders o
                   JOIN order_packages op ON op.order_id = o.id
                   WHERE o.user_id = $1
                     -- Ödenmemiş siparişin paketleri iptal edilince sipariş "ödeme bekliyor" kalır: paket durumu esas.
                     AND ((o.status = 'pending_payment' AND op.status <> 'cancelled')
                          OR (o.status = 'paid' AND op.status IN ('pending', 'preparing', 'shipped')))), '{}') AS "openOrders",
         (SELECT COUNT(*)::int FROM return_requests WHERE user_id = $1 AND status IN ('requested', 'approved'))
           + (SELECT COUNT(*)::int FROM warranty_claims WHERE user_id = $1 AND status IN ('requested', 'approved')) AS "openClaims"`,
      [userId]
    );
    return rows[0];
  }

  async purgeNextExpired(now: Date): Promise<{ userId: string; orders: number; accountRemoved: boolean } | null> {
    const { rows } = await this.db.query(
      `SELECT id FROM users WHERE status = 'deleted' AND purge_after <= $1
       ORDER BY purge_after LIMIT 1 FOR UPDATE SKIP LOCKED`,
      [now]
    );
    const userId = rows[0]?.id as string | undefined;
    if (!userId) return null;

    // Mali kayıt kilidinin tek istisnası (göç 057); transaction sonunda kendiliğinden kapanır.
    await this.db.query("SET LOCAL donanex.imha = 'on'");
    const orders = (await this.db.query("DELETE FROM orders WHERE user_id = $1", [userId])).rowCount ?? 0;
    await this.db.query("SET LOCAL donanex.imha = 'off'");

    // Kapanmış mağazanın ya da kütüphane görselinin kaydı bu satıra bağlıysa satır
    // (zaten anonim) kalır; süre silinir ki iş aynı hesaba dönüp durmasın.
    const silinen = await this.db.query(
      `DELETE FROM users u WHERE id = $1
         AND NOT EXISTS (SELECT 1 FROM stores WHERE owner_user_id = u.id)
         AND NOT EXISTS (SELECT 1 FROM media_assets WHERE uploaded_by = u.id)`,
      [userId]
    );
    const accountRemoved = silinen.rowCount === 1;
    if (!accountRemoved) await this.db.query("UPDATE users SET purge_after = NULL, updated_at = NOW() WHERE id = $1", [userId]);
    return { userId, orders, accountRemoved };
  }

  async anonymize(userId: string, input: { anonEmail: string; purgeAfter: Date }): Promise<void> {
    const q = (sql: string, params: unknown[] = [userId]) => this.db.query(sql, params);

    // Erişim: oturumlar, belirteçler, cihazlar, passkey'ler, kurtarma kodları.
    await q("UPDATE auth_sessions SET revoked_at = COALESCE(revoked_at, NOW()) WHERE user_id = $1");
    await q("DELETE FROM oauth_refresh_tokens WHERE user_id = $1");
    await q("DELETE FROM oauth_authorization_codes WHERE user_id = $1");
    await q("DELETE FROM verification_tokens WHERE user_id = $1");
    await q("DELETE FROM login_challenges WHERE user_id = $1");
    await q("DELETE FROM trusted_devices WHERE user_id = $1");
    await q("DELETE FROM webauthn_credentials WHERE user_id = $1");
    await q("DELETE FROM recovery_codes WHERE user_id = $1");
    await q("DELETE FROM totp_credentials WHERE user_id = $1");
    await q("DELETE FROM push_subscriptions WHERE user_id = $1");
    await q("DELETE FROM device_pairings WHERE user_id = $1");
    await q("DELETE FROM user_roles WHERE user_id = $1");

    // Kişisel içerik: adresler, sepet, bildirimler.
    await q("DELETE FROM user_addresses WHERE user_id = $1");
    await q("DELETE FROM favorites WHERE user_id = $1");
    await q("DELETE FROM notification_mutes WHERE user_id = $1");
    await q("DELETE FROM cart_items WHERE cart_id IN (SELECT id FROM carts WHERE user_id = $1)");
    await q("DELETE FROM carts WHERE user_id = $1 AND status = 'active'");
    await q("DELETE FROM notifications WHERE scope = 'user' AND scope_id = $1");

    // Herkese açık katkılar kalır, yazar adı anonimleşir.
    await q("UPDATE product_reviews SET author_name = $2 WHERE user_id = $1", [userId, SILINMIS_AD]);
    await q("UPDATE product_questions SET author_name = $2 WHERE user_id = $1", [userId, SILINMIS_AD]);
    await q("UPDATE product_answers SET author_name = $2 WHERE user_id = $1", [userId, SILINMIS_AD]);
    await q("UPDATE support_tickets SET full_name = $2, email = $3 WHERE user_id = $1", [userId, SILINMIS_AD, input.anonEmail]);

    // Siparişler: tutarlar kalır (saklama), kişi bilgisi anonimleşir. İl, vergisel
    // kayıt için korunur; ad, telefon, açık adres silinir.
    const siparisler = await q(
      "SELECT id, shipping_address AS address FROM orders WHERE user_id = $1 AND anonymized_at IS NULL"
    );
    for (const s of siparisler.rows) {
      const eski = (this.cipher.decryptJson(s.address, ALAN.ORDER_ADDRESS) ?? {}) as Row;
      await this.db.query(
        `UPDATE orders SET contact_full_name = $2, contact_email = $3, contact_phone = $4, contact_phone_bidx = NULL, shipping_address = $5,
                note = NULL, anonymized_at = NOW()
         WHERE id = $1`,
        [
          s.id,
          SILINMIS_AD,
          input.anonEmail,
          this.cipher.encrypt("-", ALAN.ORDER_PHONE),
          JSON.stringify(this.cipher.encryptJson({ fullName: SILINMIS_AD, city: eski.city ?? null }, ALAN.ORDER_ADDRESS))
        ]
      );
    }

    // Güvenlik kaydı işlem olarak kalır; IP ve tarayıcı bilgisi silinir.
    await q("UPDATE audit_log SET ip = NULL, user_agent = NULL WHERE actor_user_id = $1");

    // Kullanıcı: giriş imkânsız (e-posta ve parola özeti kullanılamaz), oturum sürümü artar.
    await this.db.query(
      `UPDATE users SET email = $2, email_verified = FALSE, password_hash = '!silindi', full_name = $3, phone = NULL, phone_bidx = NULL,
              status = 'deleted', session_version = session_version + 1, deleted_at = NOW(), purge_after = $4,
              updated_at = NOW()
       WHERE id = $1`,
      [userId, input.anonEmail, SILINMIS_AD, input.purgeAfter]
    );
  }
}
