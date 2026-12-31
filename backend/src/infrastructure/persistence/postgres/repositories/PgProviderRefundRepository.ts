"use strict";

import type { Db } from "../pool";
import type { ProviderRefundRepository, Row } from "../../../../application/shared/contracts";
import { satisOdemesi } from "../surplusPayments";

/** Kalemin sağlayıcıda iade edilebilecek kalanı. */
const KALAN = `(pi.price_cents - COALESCE((
                 SELECT SUM(pp.price_cents) FROM provider_refund_parts pp
                 WHERE pp.provider_transaction_id = pi.provider_transaction_id AND pp.status IN ('sent', 'succeeded')
               ), 0))::bigint AS "remainingCents"`;

/** Sağlayıcıya iade iletimi: durum, parçalar ve kurtarma. */
export class PgProviderRefundRepository implements ProviderRefundRepository {
  private readonly db: Db;

  constructor(client: Db) {
    this.db = client;
  }

  /** Fazla ödemenin tamamı için iade açar; ödeme başına bir kez. */
  async openForPayment(input: { id: string; paymentId: string; provider: string }): Promise<void> {
    await this.db.query(
      "INSERT INTO provider_refunds (refund_id, payment_id, provider) VALUES ($1, $2, $3) ON CONFLICT (payment_id) DO NOTHING",
      [input.id, input.paymentId, input.provider]
    );
  }

  /** Bekleyen iadeleri işleme alır (aynı anda iki worker aynı iadeyi almaz). */
  async claimPending(limit: number): Promise<string[]> {
    const { rows } = await this.db.query(
      `UPDATE provider_refunds SET status = 'processing', attempts = attempts + 1, updated_at = NOW()
       WHERE refund_id IN (
         SELECT refund_id FROM provider_refunds WHERE status = 'pending'
         ORDER BY created_at LIMIT $1 FOR UPDATE SKIP LOCKED
       )
       RETURNING refund_id AS "refundId"`,
      [limit]
    );
    return rows.map((r) => r.refundId as string);
  }

  /** İşlemde takılı kalan (ör. çağrı sırasında süreç durdu) iadeler insan incelemesine. */
  async markStaleProcessing(olderThanMinutes: number): Promise<number> {
    const { rowCount } = await this.db.query(
      `UPDATE provider_refunds SET status = 'needs_review', updated_at = NOW(),
              last_error = 'İşlem yarıda kaldı; sağlayıcı panelinden kontrol edin.'
       WHERE status = 'processing' AND updated_at < NOW() - make_interval(mins => $1)`,
      [olderThanMinutes]
    );
    return rowCount ?? 0;
  }

  async detail(refundId: string): Promise<Row | null> {
    const { rows } = await this.db.query(
      `SELECT pr.refund_id AS id, COALESCE(r.order_id, p.order_id) AS "orderId", r.package_id AS "packageId", r.return_id AS "returnId",
              r.warranty_claim_id AS "warrantyClaimId", COALESCE(r.amount_cents, p.amount_cents)::bigint AS "amountCents",
              COALESCE(r.kind, 'surplus') AS kind,
              pr.status, pr.provider,
              COALESCE((SELECT SUM(price_cents) FROM provider_refund_parts WHERE refund_id = pr.refund_id AND status = 'succeeded'), 0)::bigint AS "doneCents",
              (SELECT COUNT(*)::int FROM provider_refund_parts WHERE refund_id = pr.refund_id AND status = 'sent') AS "unknownParts"
       FROM provider_refunds pr
       LEFT JOIN refunds r ON r.id = pr.refund_id
       LEFT JOIN payments p ON p.id = pr.payment_id
       WHERE pr.refund_id = $1`,
      [refundId]
    );
    if (!rows[0]) return null;
    return { ...rows[0], amountCents: Number(rows[0].amountCents), doneCents: Number(rows[0].doneCents) };
  }

  /**
   * İadenin hedef kalemleri ve her işlemde iade edilebilecek kalan:
   * iade talebinde talebin ürünleri, garantide talebin ürünü, iptal ve elle
   * iadede paketin tüm kalemleri; fazla ödemede yalnızca o ödemenin kalemleri.
   * Satış iadesi fazla ödemenin kalemlerinden karşılanmaz: o para ayrıca iade edilir.
   */
  async candidates(refundId: string): Promise<Row[]> {
    const { rows } = await this.db.query(
      `SELECT pi.order_item_id AS sira, pi.provider_transaction_id AS "providerTransactionId", ${KALAN}
       FROM refunds r
       JOIN order_items oi ON oi.package_id = r.package_id
       JOIN payment_items pi ON pi.order_item_id = oi.id
       JOIN payments p ON p.id = pi.payment_id AND p.status = 'succeeded' AND ${satisOdemesi("p")}
       WHERE r.id = $1
         AND (r.return_id IS NULL OR oi.product_id IN (SELECT product_id FROM return_items WHERE return_id = r.return_id))
         AND (r.warranty_claim_id IS NULL OR oi.product_id = (SELECT product_id FROM warranty_claims WHERE id = r.warranty_claim_id))
       UNION ALL
       SELECT pi.order_item_id, pi.provider_transaction_id, ${KALAN}
       FROM provider_refunds pr JOIN payment_items pi ON pi.payment_id = pr.payment_id
       WHERE pr.refund_id = $1
       ORDER BY sira`,
      [refundId]
    );
    return rows.map((r) => ({ providerTransactionId: r.providerTransactionId, remainingCents: Number(r.remainingCents) }));
  }

  async insertPart(input: { id: string; refundId: string; providerTransactionId: string; priceCents: number }): Promise<void> {
    await this.db.query(
      `INSERT INTO provider_refund_parts (id, refund_id, provider_transaction_id, price_cents, status)
       VALUES ($1, $2, $3, $4, 'sent')`,
      [input.id, input.refundId, input.providerTransactionId, input.priceCents]
    );
  }

  async finishPart(id: string, input: { status: "succeeded" | "failed"; reference?: string | null; error?: string | null }): Promise<void> {
    await this.db.query(
      `UPDATE provider_refund_parts SET status = $2, provider_reference = $3, error_message = $4, updated_at = NOW()
       WHERE id = $1 AND status = 'sent'`,
      [id, input.status, input.reference ?? null, input.error ? input.error.slice(0, 300) : null]
    );
  }

  async setStatus(refundId: string, status: string, input: { error?: string | null; note?: string | null } = {}): Promise<void> {
    await this.db.query(
      `UPDATE provider_refunds SET status = $2, last_error = $3, note = COALESCE($4, note), updated_at = NOW()
       WHERE refund_id = $1`,
      [refundId, status, input.error ? input.error.slice(0, 300) : null, input.note ?? null]
    );
  }

  async lockForAdmin(refundId: string): Promise<Row | null> {
    const { rows } = await this.db.query(
      "SELECT refund_id AS \"refundId\", status FROM provider_refunds WHERE refund_id = $1 FOR UPDATE",
      [refundId]
    );
    return rows[0] || null;
  }
}
