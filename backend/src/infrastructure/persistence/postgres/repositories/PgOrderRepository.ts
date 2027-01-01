"use strict";

import type { Db } from "../pool";
import type { OrderRepository, Row } from "../../../../application/shared/contracts";
import { ALAN, type FieldCipher } from "../../../security/FieldCipher";

const ORDER_LOCK = `
  o.id, o.order_number AS "orderNumber", o.status, o.total_cents AS "totalCents",
  o.user_id AS "userId", o.contact_email AS "contactEmail",
  o.contact_full_name AS "contactFullName",
  (o.total_cents::numeric / 100)::text AS total`;

const PACKAGE = `
  id, order_id AS "orderId", store_id AS "storeId", status,
  subtotal_cents AS "subtotalCents", discount_cents AS "discountCents", stock_released AS "stockReleased",
  carrier, tracking_number AS "trackingNumber", tracking_url AS "trackingUrl",
  delivered_at AS "deliveredAt"`;

export class PgOrderRepository implements OrderRepository {
  private readonly db: Db;
  private readonly cipher: FieldCipher;

  /** Teslimat adresi ve iletişim telefonu ŞİFRELİ yazılır (bkz. FieldCipher). */
  constructor(client: Db, cipher: FieldCipher) {
    this.db = client;
    this.cipher = cipher;
  }

  /** PZ-2026-001234 biçiminde okunabilir, tahmin edilmesi zor olmayan numara. */
  async nextOrderNumber(): Promise<string> {
    const { rows } = await this.db.query("SELECT nextval('order_number_seq') AS value");
    const year = new Date().getUTCFullYear();
    return `PZ-${year}-${String(rows[0].value).padStart(6, "0")}`;
  }

  async lockLoyaltyBalance(userId: string): Promise<number> {
    await this.db.query("SELECT 1 FROM users WHERE id = $1 FOR UPDATE", [userId]);
    const { rows } = await this.db.query(
      "SELECT COALESCE(SUM(points), 0)::int AS balance FROM loyalty_ledger WHERE user_id = $1",
      [userId]
    );
    return Number(rows[0].balance);
  }

  async create(order: Row): Promise<Row> {
    const { rows } = await this.db.query(
      `INSERT INTO orders
         (id, order_number, user_id, contact_email, contact_full_name, contact_phone,
          shipping_address, note, total_cents, status, tracking_code_hash, placed_at, discount_cents,
          loyalty_points_used, loyalty_discount_cents, tracking_code_enc, contact_phone_bidx)
       VALUES ($1, $2, $3, $4, $5, $6, $7, $8, $9, $10, $11, $12, $13, $14, $15, $16, $17)
       RETURNING id, order_number AS "orderNumber", status, total_cents AS "totalCents"`,
      [
        order.id,
        order.orderNumber,
        order.userId,
        order.contact.email,
        order.contact.fullName,
        this.cipher.encrypt(order.contact.phone, ALAN.ORDER_PHONE),
        this.cipher.encryptJson(order.shippingAddress, ALAN.ORDER_ADDRESS),
        order.note,
        order.total.cents,
        order.status,
        order.trackingCodeHash,
        order.placedAt,
        order.discount?.cents ?? 0,
        order.loyaltyPoints ?? 0,
        order.loyaltyDiscount?.cents ?? 0,
        // Açık kod yalnızca şifreli saklanır; özet (yukarıda) sorgu içindir.
        this.cipher.encrypt(order.trackingCode ?? null, ALAN.ORDER_TRACKING_CODE),
        this.cipher.phoneIndex(order.contact.phone, ALAN.ORDER_PHONE)
      ]
    );
    const saved = rows[0];
    const paketler: { id: string; storeId: string }[] = [];

    for (const pkg of order.packages) {
      const { rows: packageRows } = await this.db.query(
        `INSERT INTO order_packages (id, order_id, store_id, subtotal_cents, status, discount_cents, coupon_code, commission_bps,
                                     loyalty_points_used, loyalty_discount_cents)
         VALUES (gen_random_uuid(), $1, $2, $3, $4, $5, $6, $7, $8, $9)
         RETURNING id`,
        [
          saved.id,
          pkg.storeId,
          pkg.subtotal.cents,
          pkg.status,
          pkg.discount?.cents ?? 0,
          pkg.couponCode ?? null,
          order.commissionBps ?? 0,
          pkg.loyaltyPoints ?? 0,
          pkg.loyaltyDiscount?.cents ?? 0
        ]
      );
      paketler.push({ id: packageRows[0].id, storeId: pkg.storeId });
      for (const item of pkg.items) {
        // Ürün adı, stok kodu, görseli ve fiyatı O ANKİ haliyle kopyalanır:
        // ürün sonradan değişse de geçmiş sipariş bozulmaz.
        await this.db.query(
          `INSERT INTO order_items
             (id, package_id, product_id, product_name, product_sku, product_image_url, unit_price_cents, quantity, discount_cents, variant_label)
           VALUES (gen_random_uuid(), $1, $2, $3, $7, $4, $5, $6, $8, $9)`,
          [
            packageRows[0].id,
            item.productId,
            item.productName,
            item.productImageUrl,
            item.unitPrice.cents,
            item.quantity,
            item.productSku ?? null,
            item.discount?.cents ?? 0,
            item.variantLabel ?? null
          ]
        );
      }
    }
    return { ...saved, packages: paketler };
  }

  async findById(id: string): Promise<Row | null> {
    const { rows } = await this.db.query(`SELECT ${ORDER_LOCK} FROM orders o WHERE o.id = $1`, [id]);
    return rows[0] || null;
  }

  /** Müşterinin kendi siparişi; başkasınınki bulunamaz muamelesi görür. */
  async lockForUser(orderId: string, userId: string | null): Promise<Row | null> {
    const { rows } = await this.db.query(
      `SELECT ${ORDER_LOCK} FROM orders o WHERE o.id = $1 AND o.user_id = $2 FOR UPDATE`,
      [orderId, userId]
    );
    return rows[0] || null;
  }

  /**
   * Ödeme için sipariş kilidi. Erişim ya sahiplikle ya takip koduyla kanıtlanır;
   * ikisi de yoksa sipariş bulunamaz.
   */
  async lockById(orderId: string): Promise<Row | null> {
    const { rows } = await this.db.query(`SELECT ${ORDER_LOCK} FROM orders o WHERE o.id = $1 FOR UPDATE`, [orderId]);
    return rows[0] || null;
  }

  async lockForPayment({
    orderId,
    userId,
    trackingCodeHash
  }: {
    orderId: string;
    userId?: string | null;
    trackingCodeHash?: string | null;
  }): Promise<Row | null> {
    if (!userId && !trackingCodeHash) return null;
    const { rows } = await this.db.query(
      `SELECT ${ORDER_LOCK} FROM orders o
       WHERE o.id = $1
         AND (($2::uuid IS NOT NULL AND o.user_id = $2::uuid)
              OR ($3::text IS NOT NULL AND o.tracking_code_hash = $3::text))
       FOR UPDATE`,
      [orderId, userId, trackingCodeHash]
    );
    return rows[0] || null;
  }

  /**
   * SKIP LOCKED: birden çok worker aynı siparişi iki kez işlemez.
   * Sağlayıcı incelemesi siparişi en çok 72 saat açık tutar; süre denemenin açılışından sayılır
   * (tekrar gelen bildirim uzatmaz). Sonradan onaylanan ödeme otomatik iade edilir.
   */
  async lockUnpaidOlderThan(cutoff: Date, limit: number): Promise<Row[]> {
    const { rows } = await this.db.query(
      `SELECT ${ORDER_LOCK} FROM orders o
       WHERE o.status = 'pending_payment' AND o.placed_at < $1
         AND NOT EXISTS (
           SELECT 1 FROM payment_attempts pa
           WHERE pa.order_id = o.id
             AND ((pa.status = 'review' AND pa.created_at > NOW() - INTERVAL '72 hours') OR (pa.status = 'initialized' AND pa.created_at > NOW() - INTERVAL '1 hour'))
         )
       ORDER BY o.placed_at
       LIMIT $2
       FOR UPDATE SKIP LOCKED`,
      [cutoff, limit]
    );
    return rows;
  }

  async listPackages(orderId: string): Promise<Row[]> {
    const { rows } = await this.db.query(
      `SELECT ${PACKAGE} FROM order_packages WHERE order_id = $1 ORDER BY created_at`,
      [orderId]
    );
    return rows;
  }

  async listPackageStatuses(orderId: string): Promise<string[]> {
    const { rows } = await this.db.query("SELECT status FROM order_packages WHERE order_id = $1", [orderId]);
    return rows.map((row) => row.status as string);
  }

  async listPackageItems(packageId: string): Promise<Row[]> {
    const { rows } = await this.db.query(
      `SELECT product_id AS "productId", quantity FROM order_items WHERE package_id = $1 ORDER BY product_id`,
      [packageId]
    );
    return rows;
  }

  async lockPackageForStore(ref: { id: string | null; number: string | null }, storeId: string): Promise<Row | null> {
    /*
     * KİLİT SIRASI: önce sipariş, sonra paket. Müşteri iptali (CancelOrder) ve
     * ödeme de bu sırayla kilitliyor; mağaza yolu paketi önce kilitleyince iki
     * iptal yarışında "deadlock detected" ile 500 dönüyordu.
     */
    const hedef = await this.db.query(
      `SELECT order_id FROM order_packages
        WHERE store_id = $3
          AND (($1::uuid IS NOT NULL AND id = $1::uuid)
            OR ($2::text IS NOT NULL AND order_id = (SELECT id FROM orders WHERE order_number = $2)))`,
      [ref.id, ref.number, storeId]
    );
    if (!hedef.rows[0]) return null;
    await this.db.query("SELECT 1 FROM orders WHERE id = $1 FOR UPDATE", [hedef.rows[0].order_id]);
    const { rows } = await this.db.query(
      `SELECT ${PACKAGE} FROM order_packages
        WHERE store_id = $3
          AND (($1::uuid IS NOT NULL AND id = $1::uuid)
            OR ($2::text IS NOT NULL AND order_id = (SELECT id FROM orders WHERE order_number = $2)))
        FOR UPDATE`,
      [ref.id, ref.number, storeId]
    );
    return rows[0] || null;
  }

  async setStatus(orderId: string, status: string): Promise<Row | null> {
    const { rows } = await this.db.query(
      `UPDATE orders SET status = $1, updated_at = NOW() WHERE id = $2
       RETURNING id, order_number AS "orderNumber", status`,
      [status, orderId]
    );
    return rows[0] || null;
  }

  async setPackageStatus(packageId: string, status: string): Promise<Row | null> {
    const { rows } = await this.db.query(
      // Teslim anı ayrıca tutuluyor: cayma (iade) süresi ondan sayılıyor.
      `UPDATE order_packages
       SET status = $1::varchar, updated_at = NOW(),
           delivered_at = CASE WHEN $1::varchar = 'delivered' THEN NOW() ELSE delivered_at END
       WHERE id = $2 RETURNING ${PACKAGE}`,
      [status, packageId]
    );
    return rows[0] || null;
  }

  /** Stoğun yalnızca BİR KEZ iade edilmesini sağlayan işaret. */
  async markPackageStockReleased(packageId: string): Promise<void> {
    await this.db.query("UPDATE order_packages SET stock_released = TRUE WHERE id = $1", [packageId]);
  }

  async setPackageShipping(packageId: string, storeId: string, shipping: Row): Promise<Row | null> {
    const { rows } = await this.db.query(
      `UPDATE order_packages
       SET carrier = $1, tracking_number = $2, tracking_url = $3, updated_at = NOW()
       WHERE id = $4 AND store_id = $5
       RETURNING ${PACKAGE}`,
      [shipping.carrier, shipping.trackingNumber, shipping.trackingUrl, packageId, storeId]
    );
    return rows[0] || null;
  }

  async recordPayment(payment: Row): Promise<void> {
    await this.db.query(
      `INSERT INTO payments (id, order_id, provider, status, amount_cents, reference, created_at)
       VALUES ($1, $2, $3, $4, $5, $6, $7)`,
      [
        payment.id,
        payment.orderId,
        payment.provider,
        payment.status,
        payment.amountCents,
        payment.reference,
        payment.createdAt
      ]
    );
  }
}
