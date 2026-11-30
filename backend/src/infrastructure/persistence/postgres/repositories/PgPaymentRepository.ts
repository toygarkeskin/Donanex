"use strict";

import type { Db } from "../pool";
import type { PaymentRepository, Row } from "../../../../application/shared/contracts";
import { ALAN, type FieldCipher } from "../../../security/FieldCipher";

/** Sağlayıcı ödeme denemeleri, ödeme kalemleri ve webhook tekrarı. */
export class PgPaymentRepository implements PaymentRepository {
  private readonly db: Db;
  private readonly cipher: FieldCipher;

  constructor(client: Db, cipher: FieldCipher) {
    this.db = client;
    this.cipher = cipher;
  }

  /**
   * Ödeme formu için sipariş satırları: tutar satırın ödenen hâli (kupon
   * indirimi düşülmüş), ad varyant açıklamasıyla, kategori ürünün kategorisi.
   */
  async checkoutLines(orderId: string): Promise<Row[]> {
    const { rows } = await this.db.query(
      `SELECT oi.id, op.store_id AS "storeId",
              CASE WHEN oi.variant_label IS NULL THEN oi.product_name ELSE oi.product_name || ' — ' || oi.variant_label END AS name,
              COALESCE(c.name, 'Genel') AS category,
              (oi.unit_price_cents * oi.quantity - oi.discount_cents)::bigint AS "priceCents"
       FROM order_items oi
       JOIN order_packages op ON op.id = oi.package_id
       LEFT JOIN products p ON p.id = oi.product_id
       LEFT JOIN categories c ON c.id = p.category_id
       WHERE op.order_id = $1 AND op.status <> 'cancelled'
       ORDER BY oi.id`,
      [orderId]
    );
    return rows.map((r) => ({ ...r, priceCents: Number(r.priceCents) }));
  }

  /** Alıcı ve teslimat bilgisi (şifreli alanlar çözülerek). */
  async checkoutContact(orderId: string): Promise<Row | null> {
    const { rows } = await this.db.query(
      `SELECT o.id, o.user_id AS "userId", o.contact_email AS email, o.contact_full_name AS "fullName",
              o.contact_phone AS phone, o.shipping_address AS address
       FROM orders o WHERE o.id = $1`,
      [orderId]
    );
    if (!rows[0]) return null;
    return {
      ...rows[0],
      phone: this.cipher.decrypt(rows[0].phone, ALAN.ORDER_PHONE),
      address: this.cipher.decryptJson(rows[0].address, ALAN.ORDER_ADDRESS)
    };
  }

  async createAttempt(input: { id: string; orderId: string; provider: string; tokenHash: string }): Promise<void> {
    await this.db.query(
      "INSERT INTO payment_attempts (id, order_id, provider, token_hash) VALUES ($1, $2, $3, $4)",
      [input.id, input.orderId, input.provider, input.tokenHash]
    );
  }

  async lockAttemptByToken(tokenHash: string): Promise<Row | null> {
    const { rows } = await this.db.query(
      `SELECT id, order_id AS "orderId", provider, status, provider_payment_id AS "providerPaymentId"
       FROM payment_attempts WHERE token_hash = $1 FOR UPDATE`,
      [tokenHash]
    );
    return rows[0] || null;
  }

  async finishAttempt(id: string, input: { status: string; providerPaymentId?: string | null; errorMessage?: string | null }): Promise<void> {
    await this.db.query(
      `UPDATE payment_attempts SET status = $2, provider_payment_id = COALESCE($3, provider_payment_id),
              error_message = $4, updated_at = NOW()
       WHERE id = $1`,
      [id, input.status, input.providerPaymentId ?? null, input.errorMessage ? input.errorMessage.slice(0, 300) : null]
    );
  }

  async recordItems(paymentId: string, items: readonly { orderItemId: string; providerTransactionId: string; priceCents: number }[]): Promise<void> {
    for (const i of items) {
      await this.db.query(
        `INSERT INTO payment_items (payment_id, order_item_id, provider_transaction_id, price_cents)
         VALUES ($1, $2, $3, $4) ON CONFLICT DO NOTHING`,
        [paymentId, i.orderItemId, i.providerTransactionId, i.priceCents]
      );
    }
  }

  /** Olay ilk kez görülüyorsa true; tekrar ise false. */
  async rememberWebhookEvent(provider: string, eventKey: string): Promise<boolean> {
    const { rowCount } = await this.db.query(
      "INSERT INTO payment_webhook_events (provider, event_key) VALUES ($1, $2) ON CONFLICT DO NOTHING",
      [provider, eventKey.slice(0, 200)]
    );
    return (rowCount ?? 0) > 0;
  }
}
