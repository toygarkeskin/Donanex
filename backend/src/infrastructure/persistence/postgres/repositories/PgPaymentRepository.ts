"use strict";

import type { Db } from "../pool";
import type { PaymentRepository, Row } from "../../../../application/shared/contracts";
import { satisOdemesi } from "../surplusPayments";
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
      `SELECT oi.id, op.store_id AS "storeId", s.iyzico_sub_merchant_key AS "subMerchantKey",
              op.commission_bps AS "commissionBps",
              CASE WHEN oi.variant_label IS NULL THEN oi.product_name ELSE oi.product_name || ' — ' || oi.variant_label END AS name,
              COALESCE(c.name, 'Genel') AS category,
              (oi.unit_price_cents * oi.quantity - oi.discount_cents)::bigint AS "priceCents"
       FROM order_items oi
       JOIN order_packages op ON op.id = oi.package_id
       JOIN stores s ON s.id = op.store_id
       LEFT JOIN products p ON p.id = oi.product_id
       LEFT JOIN categories c ON c.id = p.category_id
       WHERE op.order_id = $1 AND op.status <> 'cancelled'
       ORDER BY oi.id`,
      [orderId]
    );
    return rows.map((r) => ({ ...r, priceCents: Number(r.priceCents), commissionBps: Number(r.commissionBps) }));
  }

  async payoutCandidates(input: { limit: number; holdDays: number; maxAttempts: number }): Promise<Row[]> {
    const { rows } = await this.db.query(
      `SELECT pi.payment_id AS "paymentId", pi.order_item_id AS "orderItemId",
              pi.provider_transaction_id AS "providerTransactionId"
       FROM payment_items pi
       JOIN payments p ON p.id = pi.payment_id AND p.status = 'succeeded' AND ${satisOdemesi("p")}
       JOIN order_items oi ON oi.id = pi.order_item_id
       JOIN order_packages op ON op.id = oi.package_id
       WHERE pi.sub_merchant_key IS NOT NULL
         AND (pi.approval_status IS NULL OR (pi.approval_status = 'failed' AND pi.approval_attempts < $3))
         AND op.status = 'delivered'
         AND op.delivered_at < NOW() - make_interval(days => $2)
         AND NOT EXISTS (SELECT 1 FROM return_requests rr WHERE rr.package_id = op.id AND rr.status IN ('requested', 'approved'))
         AND NOT EXISTS (SELECT 1 FROM warranty_claims wc WHERE wc.package_id = op.id AND wc.status IN ('requested', 'approved'))
         AND NOT EXISTS (
           SELECT 1 FROM refunds r JOIN provider_refunds pr ON pr.refund_id = r.id
           WHERE r.package_id = op.id AND pr.status <> 'succeeded'
         )
       ORDER BY op.delivered_at
       LIMIT $1
       FOR UPDATE OF pi SKIP LOCKED`,
      [input.limit, input.holdDays, input.maxAttempts]
    );
    return rows;
  }

  async finishApproval(paymentId: string, orderItemId: string, result: { ok: boolean; error: string | null }): Promise<void> {
    await this.db.query(
      `UPDATE payment_items
       SET approval_status = $3::varchar, approval_attempts = approval_attempts + 1,
           approval_error = $4, approved_at = CASE WHEN $3::varchar = 'approved' THEN NOW() ELSE approved_at END
       WHERE payment_id = $1 AND order_item_id = $2`,
      [paymentId, orderItemId, result.ok ? "approved" : "failed", result.error ? result.error.slice(0, 300) : null]
    );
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

  async recordItems(
    paymentId: string,
    items: readonly {
      orderItemId: string;
      providerTransactionId: string;
      priceCents: number;
      subMerchantKey?: string | null;
      subMerchantPriceCents?: number | null;
    }[]
  ): Promise<void> {
    for (const i of items) {
      await this.db.query(
        `INSERT INTO payment_items (payment_id, order_item_id, provider_transaction_id, price_cents, sub_merchant_key, sub_merchant_price_cents)
         VALUES ($1, $2, $3, $4, $5, $6) ON CONFLICT DO NOTHING`,
        [paymentId, i.orderItemId, i.providerTransactionId, i.priceCents, i.subMerchantKey ?? null, i.subMerchantPriceCents ?? null]
      );
    }
  }

  async seenWebhookEvent(provider: string, eventKey: string): Promise<boolean> {
    const { rowCount } = await this.db.query("SELECT 1 FROM payment_webhook_events WHERE provider = $1 AND event_key = $2", [
      provider,
      eventKey.slice(0, 200)
    ]);
    return (rowCount ?? 0) > 0;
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
