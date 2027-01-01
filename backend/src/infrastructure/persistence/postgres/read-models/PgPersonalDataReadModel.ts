"use strict";

import type { Pool } from "pg";
import { money } from "./sql";
import { ALAN, type FieldCipher } from "../../../security/FieldCipher";
import type { PersonalDataReadModel, Row } from "../../../../application/shared/contracts";

/** Uzun listelerde üst sınır: dosya makul boyutta kalsın (en yeniler). */
const SINIR = 1000;

/**
 * Kişinin kendi verisinin dökümü (KVKK m.11 "verilerime erişim" talebi için
 * teknik araç). Yalnızca kişinin hesabına bağlı kayıtlar; şifreli alanlar
 * çözülür. Dışarıda bırakılanlar BİLEREK: parola özeti, oturum ve belirteç
 * özetleri, passkey açık anahtarları, kurtarma kodu özetleri — bunlar kişiye
 * bilgi vermez, yalnızca saldırgana yarar.
 */
export class PgPersonalDataReadModel implements PersonalDataReadModel {
  private readonly db: Pool;
  private readonly cipher: FieldCipher;

  constructor(pool: Pool, cipher: FieldCipher) {
    this.db = pool;
    this.cipher = cipher;
  }

  async exportForUser(userId: string): Promise<Row | null> {
    const q = async (sql: string) => (await this.db.query(sql, [userId])).rows;

    const [hesap] = await q(
      `SELECT id, email, email_verified AS "emailVerified", full_name AS "fullName", phone, status,
              created_at AS "createdAt", updated_at AS "updatedAt", last_login_at AS "lastLoginAt"
       FROM users WHERE id = $1`
    );
    if (!hesap) return null;

    const roller = await q(
      `SELECT ur.role_code AS "roleCode", s.name AS "storeName", ur.granted_at AS "grantedAt"
       FROM user_roles ur LEFT JOIN stores s ON s.id = ur.store_id WHERE ur.user_id = $1 ORDER BY ur.granted_at`
    );

    const adresler = (
      await q(
        `SELECT title, full_name AS "fullName", phone, city, district, line, postal_code AS "postalCode", created_at AS "createdAt"
         FROM user_addresses WHERE user_id = $1 ORDER BY created_at`
      )
    ).map((a) => ({
      ...a,
      fullName: this.cipher.decrypt(a.fullName, ALAN.ADDRESS_FULL_NAME),
      phone: this.cipher.decrypt(a.phone, ALAN.ADDRESS_PHONE),
      line: this.cipher.decrypt(a.line, ALAN.ADDRESS_LINE),
      postalCode: this.cipher.decrypt(a.postalCode, ALAN.ADDRESS_POSTAL)
    }));

    const siparisler = (
      await q(
        `SELECT o.order_number AS "orderNumber", o.placed_at AS "placedAt", o.status,
                ${money("o.total_cents")} AS total, ${money("o.discount_cents")} AS discount,
                o.contact_email AS "contactEmail", o.contact_full_name AS "contactFullName",
                o.contact_phone AS "contactPhone", o.shipping_address AS "shippingAddress", o.note,
                COALESCE((
                  SELECT json_agg(json_build_object(
                    'storeName', st.name, 'status', op.status,
                    'subtotal', ${money("op.subtotal_cents")}, 'discount', ${money("op.discount_cents")},
                    'couponCode', op.coupon_code, 'carrier', op.carrier, 'trackingNumber', op.tracking_number,
                    'deliveredAt', op.delivered_at,
                    'items', (SELECT json_agg(json_build_object(
                                'name', oi.product_name, 'sku', oi.product_sku, 'quantity', oi.quantity,
                                'unitPrice', ${money("oi.unit_price_cents")}) ORDER BY oi.product_name)
                              FROM order_items oi WHERE oi.package_id = op.id)
                  ) ORDER BY st.name)
                  FROM order_packages op JOIN stores st ON st.id = op.store_id WHERE op.order_id = o.id
                ), '[]'::json) AS packages,
                COALESCE((
                  SELECT json_agg(json_build_object('status', p.status, 'amount', ${money("p.amount_cents")},
                                                    'createdAt', p.created_at) ORDER BY p.created_at)
                  FROM payments p WHERE p.order_id = o.id
                ), '[]'::json) AS payments
         FROM orders o WHERE o.user_id = $1 ORDER BY o.placed_at DESC LIMIT ${SINIR}`
      )
    ).map((o) => ({
      ...o,
      contactPhone: this.cipher.decrypt(o.contactPhone, ALAN.ORDER_PHONE),
      shippingAddress: this.cipher.decryptJson(o.shippingAddress, ALAN.ORDER_ADDRESS)
    }));

    const iadeler = await q(
      `SELECT rr.reference, o.order_number AS "orderNumber", rr.reason, rr.note, rr.status, rr.store_note AS "storeNote",
              CASE WHEN rr.refund_cents IS NULL THEN NULL ELSE ${money("rr.refund_cents")} END AS refund,
              rr.created_at AS "createdAt", rr.decided_at AS "decidedAt", rr.completed_at AS "completedAt",
              (SELECT json_agg(json_build_object('name', ri.product_name, 'quantity', ri.quantity))
                 FROM return_items ri WHERE ri.return_id = rr.id) AS items
       FROM return_requests rr JOIN orders o ON o.id = rr.order_id
       WHERE rr.user_id = $1 ORDER BY rr.created_at DESC`
    );

    const garantiler = await q(
      `SELECT wc.reference, o.order_number AS "orderNumber", wc.product_name AS "productName", wc.quantity,
              wc.description, wc.status, wc.resolution, wc.store_note AS "storeNote",
              CASE WHEN wc.refund_cents IS NULL THEN NULL ELSE ${money("wc.refund_cents")} END AS refund,
              wc.created_at AS "createdAt", wc.decided_at AS "decidedAt", wc.resolved_at AS "resolvedAt"
       FROM warranty_claims wc JOIN orders o ON o.id = wc.order_id
       WHERE wc.user_id = $1 ORDER BY wc.created_at DESC`
    );

    const yorumlar = await q(
      `SELECT p.name AS "productName", r.rating, r.body, r.author_name AS "authorName",
              r.verified_purchase AS "verifiedPurchase", r.created_at AS "createdAt", r.updated_at AS "updatedAt"
       FROM product_reviews r JOIN products p ON p.id = r.product_id
       WHERE r.user_id = $1 ORDER BY r.created_at DESC`
    );
    const sorular = await q(
      `SELECT p.name AS "productName", pq.body, pq.author_name AS "authorName", pq.created_at AS "createdAt"
       FROM product_questions pq JOIN products p ON p.id = pq.product_id
       WHERE pq.user_id = $1 ORDER BY pq.created_at DESC`
    );
    const cevaplar = await q(
      `SELECT p.name AS "productName", pq.body AS question, pa.body, pa.author_name AS "authorName", pa.created_at AS "createdAt"
       FROM product_answers pa JOIN product_questions pq ON pq.id = pa.question_id JOIN products p ON p.id = pq.product_id
       WHERE pa.user_id = $1 ORDER BY pa.created_at DESC`
    );

    const talepler = await q(
      `SELECT t.reference, t.subject, t.message, t.status, t.priority, t.created_at AS "createdAt", t.updated_at AS "updatedAt",
              COALESCE((
                SELECT json_agg(json_build_object('fromStaff', m.is_staff, 'body', m.body, 'createdAt', m.created_at)
                                ORDER BY m.created_at)
                FROM support_messages m WHERE m.ticket_id = t.id
              ), '[]'::json) AS messages
       FROM support_tickets t WHERE t.user_id = $1 ORDER BY t.created_at DESC`
    );

    const bildirimler = await q(
      `SELECT kind, title, body, created_at AS "createdAt", read_at AS "readAt"
       FROM notifications WHERE scope = 'user' AND scope_id = $1 ORDER BY created_at DESC LIMIT ${SINIR}`
    );

    const sepet = await q(
      `SELECT p.name AS "productName", ci.quantity, ci.added_at AS "addedAt"
       FROM carts c JOIN cart_items ci ON ci.cart_id = c.id JOIN products p ON p.id = ci.product_id
       WHERE c.user_id = $1 AND c.status = 'active' ORDER BY ci.added_at`
    );

    const oturumlar = await q(
      `SELECT created_at AS "createdAt", expires_at AS "expiresAt", revoked_at AS "revokedAt", ip, user_agent AS "userAgent"
       FROM auth_sessions WHERE user_id = $1 ORDER BY created_at DESC LIMIT ${SINIR}`
    );
    const passkeyler = await q(
      `SELECT name, device_type AS "deviceType", backed_up AS "backedUp", created_at AS "createdAt", last_used_at AS "lastUsedAt"
       FROM webauthn_credentials WHERE user_id = $1 ORDER BY created_at`
    );
    const [guvenlik] = await q(
      `SELECT (SELECT COUNT(*)::int FROM trusted_devices WHERE user_id = $1 AND expires_at > NOW()) AS "trustedDevices",
              (SELECT COUNT(*)::int FROM recovery_codes WHERE user_id = $1 AND used_at IS NULL) AS "recoveryCodesRemaining",
              EXISTS (SELECT 1 FROM totp_credentials WHERE user_id = $1 AND confirmed_at IS NOT NULL) AS "authenticatorApp",
              (SELECT COUNT(*)::int FROM push_subscriptions WHERE user_id = $1) AS "browserNotificationDevices"`
    );
    const olaylar = await q(
      `SELECT action, created_at AS "createdAt", ip, user_agent AS "userAgent"
       FROM audit_log WHERE actor_user_id = $1 ORDER BY created_at DESC LIMIT ${SINIR}`
    );

    const favoriler = await q(
      `SELECT p.name AS "productName", s.name AS "storeName", f.created_at AS "createdAt"
       FROM favorites f JOIN products p ON p.id = f.product_id JOIN stores s ON s.id = p.store_id
       WHERE f.user_id = $1 ORDER BY f.created_at DESC`
    );

    const sadakat = await q(
      `SELECT l.points, l.reason, l.created_at AS "createdAt", o.order_number AS "orderNumber"
       FROM loyalty_ledger l JOIN order_packages op ON op.id = l.package_id JOIN orders o ON o.id = op.order_id
       WHERE l.user_id = $1 ORDER BY l.id DESC LIMIT ${SINIR}`
    );

    const kapatilanBildirimler = await q(
      `SELECT topic, channel FROM notification_mutes WHERE user_id = $1 ORDER BY topic, channel`
    );

    return {
      notificationMutes: kapatilanBildirimler,
      loyalty: sadakat,
      account: { ...hesap, phone: this.cipher.decrypt(hesap.phone, ALAN.USER_PHONE), roles: roller },
      addresses: adresler,
      favorites: favoriler,
      orders: siparisler,
      returns: iadeler,
      warrantyClaims: garantiler,
      reviews: yorumlar,
      questions: sorular,
      answers: cevaplar,
      supportTickets: talepler,
      notifications: bildirimler,
      cart: sepet,
      security: {
        sessions: oturumlar,
        passkeys: passkeyler,
        trustedDevices: guvenlik.trustedDevices,
        recoveryCodesRemaining: guvenlik.recoveryCodesRemaining,
        events: olaylar
      }
    };
  }
}
