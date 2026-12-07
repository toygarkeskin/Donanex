"use strict";

import type { Db } from "../pool";
import type { InventoryRepository, Row } from "../../../../application/shared/contracts";
import { formatReceiptNumber, type ReceiptInput, type SupplierInput } from "../../../../domain/catalog/GoodsReceipt";
import { PURCHASE_ORDER_TOTAL_SQL } from "../read-models/sql";
import { formatPurchaseOrderNumber, type PurchaseOrderInput, type PurchaseOrderStatus } from "../../../../domain/catalog/PurchaseOrder";

/** Tedarikçi ve mal kabul yazma tarafı. Her sorguda mağaza kimliği var. */
export class PgInventoryRepository implements InventoryRepository {
  private readonly db: Db;

  constructor(client: Db) {
    this.db = client;
  }

  /** Aynı adlı tedarikçi varsa null (benzersiz dizin). */
  async createSupplier(input: SupplierInput & { id: string; storeId: string }): Promise<Row | null> {
    const { rows } = await this.db.query(
      `INSERT INTO suppliers (id, store_id, name, tax_number, note, email)
       VALUES ($1, $2, $3, $4, $5, $6)
       ON CONFLICT DO NOTHING
       RETURNING id, name, tax_number AS "taxNumber", note, active, email`,
      [input.id, input.storeId, input.name, input.taxNumber, input.note, input.email]
    );
    return rows[0] || null;
  }

  async setSupplierActive(storeId: string, supplierId: string, active: boolean): Promise<Row | null> {
    const { rows } = await this.db.query(
      `UPDATE suppliers SET active = $3, updated_at = NOW()
       WHERE id = $1 AND store_id = $2
       RETURNING id, name, active`,
      [supplierId, storeId, active]
    );
    return rows[0] || null;
  }

  async findSupplier(storeId: string, supplierId: string): Promise<Row | null> {
    const { rows } = await this.db.query(
      "SELECT id, name, active FROM suppliers WHERE id = $1 AND store_id = $2",
      [supplierId, storeId]
    );
    return rows[0] || null;
  }

  /**
   * Kabuldeki ürünler kilitlenir. Yalnızca bu mağazanın ürünleri döner:
   * başka mağazanın ürününe stok yazılamaz.
   */
  async lockStoreProducts(storeId: string, productIds: readonly string[]): Promise<Row[]> {
    const { rows } = await this.db.query(
      `SELECT id, name, status FROM products
       WHERE store_id = $1 AND id = ANY($2::uuid[])
       ORDER BY id
       FOR UPDATE`,
      [storeId, productIds]
    );
    return rows;
  }

  async nextReceiptReference(): Promise<string> {
    const { rows } = await this.db.query("SELECT nextval('goods_receipt_number_seq') AS value");
    return formatReceiptNumber(new Date().getUTCFullYear(), rows[0].value);
  }

  async createReceipt(
    input: ReceiptInput & { id: string; storeId: string; reference: string; createdBy: string | null; purchaseOrderId?: string | null }
  ): Promise<Row> {
    const { rows } = await this.db.query(
      `INSERT INTO goods_receipts
         (id, store_id, reference, supplier_id, invoice_number, invoice_date, note, total_cost_cents, created_by, purchase_order_id)
       VALUES ($1, $2, $3, $4, $5, $6, $7, $8, $9, $10)
       RETURNING id, reference, created_at AS "createdAt"`,
      [
        input.id,
        input.storeId,
        input.reference,
        input.supplierId,
        input.invoiceNumber,
        input.invoiceDate,
        input.note,
        input.totalCostCents,
        input.createdBy,
        input.purchaseOrderId ?? null
      ]
    );
    for (const item of input.items) {
      await this.db.query(
        `INSERT INTO goods_receipt_items (receipt_id, product_id, quantity, unit_cost_cents)
         VALUES ($1, $2, $3, $4)`,
        [input.id, item.productId, item.quantity, item.unitCostCents]
      );
    }
    return rows[0];
  }

  async nextPurchaseOrderReference(): Promise<string> {
    const { rows } = await this.db.query("SELECT nextval('purchase_order_number_seq') AS value");
    return formatPurchaseOrderNumber(new Date().getUTCFullYear(), rows[0].value);
  }

  async createPurchaseOrder(
    input: PurchaseOrderInput & { id: string; storeId: string; reference: string; createdBy: string | null }
  ): Promise<Row> {
    const { rows } = await this.db.query(
      `INSERT INTO purchase_orders (id, store_id, reference, supplier_id, expected_date, note, created_by, discount_percent, vat_percent)
       VALUES ($1, $2, $3, $4, $5, $6, $7, $8, $9)
       RETURNING id, reference, status, created_at AS "createdAt"`,
      [input.id, input.storeId, input.reference, input.supplierId, input.expectedDate, input.note, input.createdBy, input.discountPercent, input.vatPercent]
    );
    await this.writePurchaseOrderItems(input.id, input);
    return rows[0];
  }

  private async writePurchaseOrderItems(id: string, input: PurchaseOrderInput): Promise<void> {
    for (const item of input.items) {
      await this.db.query(
        `INSERT INTO purchase_order_items (order_id, product_id, quantity, unit_cost_cents, vat_percent) VALUES ($1, $2, $3, $4, $5)`,
        [id, item.productId, item.quantity, item.unitCostCents, item.vatPercent]
      );
    }
  }

  /** Siparişin ödenecek toplamı (kuruş); okuma tarafıyla aynı SQL formülü. */
  async purchaseOrderTotalCents(id: string): Promise<number> {
    const { rows } = await this.db.query(`SELECT ${PURCHASE_ORDER_TOTAL_SQL} AS total FROM purchase_orders o WHERE o.id = $1`, [id]);
    return Number(rows[0]?.total ?? 0);
  }

  async approvalThreshold(storeId: string): Promise<number | null> {
    const { rows } = await this.db.query("SELECT po_approval_threshold_cents AS t FROM stores WHERE id = $1", [storeId]);
    return rows[0]?.t === null || rows[0]?.t === undefined ? null : Number(rows[0].t);
  }

  async setApprovalThreshold(storeId: string, cents: number | null): Promise<void> {
    await this.db.query("UPDATE stores SET po_approval_threshold_cents = $2 WHERE id = $1", [storeId, cents]);
  }

  async approvePurchaseOrder(id: string, userId: string): Promise<void> {
    await this.db.query("UPDATE purchase_orders SET approved_by = $2, approved_at = NOW(), updated_at = NOW() WHERE id = $1", [id, userId]);
  }

  async markPurchaseOrderEmailed(id: string): Promise<void> {
    await this.db.query("UPDATE purchase_orders SET emailed_at = NOW() WHERE id = $1", [id]);
  }

  /** Tedarikçiye gidecek e-posta için sipariş, kalemler, mağaza ve tedarikçi bilgisi. */
  async purchaseOrderForMail(storeId: string, id: string): Promise<Row | null> {
    const { rows } = await this.db.query(
      `SELECT o.id, o.reference, o.status, o.expected_date::text AS "expectedDate", o.note, o.discount_percent AS "discountPercent",
              o.vat_percent AS "vatPercent", st.name AS "storeName", s.name AS "supplierName", s.email AS "supplierEmail"
       FROM purchase_orders o JOIN stores st ON st.id = o.store_id JOIN suppliers s ON s.id = o.supplier_id
       WHERE o.id = $1 AND o.store_id = $2`,
      [id, storeId]
    );
    if (!rows[0]) return null;
    const { rows: kalemler } = await this.db.query(
      `SELECT p.name, p.sku, i.quantity, i.unit_cost_cents::bigint AS "unitCostCents", i.vat_percent AS "vatPercent"
       FROM purchase_order_items i JOIN products p ON p.id = i.product_id WHERE i.order_id = $1 ORDER BY lower(p.name)`,
      [id]
    );
    return { ...rows[0], items: kalemler.map((k) => ({ ...k, quantity: Number(k.quantity), unitCostCents: Number(k.unitCostCents) })) };
  }

  async lockPurchaseOrder(storeId: string, id: string) {
    const { rows } = await this.db.query(
      `SELECT id, reference, status, supplier_id AS "supplierId", created_by AS "createdBy", approved_by AS "approvedBy" FROM purchase_orders
       WHERE id = $1 AND store_id = $2 FOR UPDATE`,
      [id, storeId]
    );
    return rows[0] || null;
  }

  async replacePurchaseOrder(id: string, input: PurchaseOrderInput): Promise<void> {
    await this.db.query(
      `UPDATE purchase_orders SET supplier_id = $2, expected_date = $3, note = $4, discount_percent = $5, vat_percent = $6, approved_by = NULL, approved_at = NULL, updated_at = NOW() WHERE id = $1`,
      [id, input.supplierId, input.expectedDate, input.note, input.discountPercent, input.vatPercent]
    );
    await this.db.query("DELETE FROM purchase_order_items WHERE order_id = $1", [id]);
    await this.writePurchaseOrderItems(id, input);
  }

  async setPurchaseOrderStatus(id: string, status: PurchaseOrderStatus): Promise<Row> {
    const { rows } = await this.db.query(
      `UPDATE purchase_orders
       SET status = $2::varchar, updated_at = NOW(),
           ordered_at = CASE WHEN $2::varchar = 'ordered' THEN NOW() ELSE ordered_at END,
           closed_at = CASE WHEN $2::varchar IN ('received', 'cancelled') THEN NOW() ELSE closed_at END
       WHERE id = $1
       RETURNING id, reference, status`,
      [id, status]
    );
    return rows[0];
  }

  async purchaseOrderBalance(id: string) {
    const { rows } = await this.db.query(
      `SELECT i.product_id AS "productId", i.quantity AS ordered,
              COALESCE((SELECT SUM(gi.quantity) FROM goods_receipt_items gi
                        JOIN goods_receipts g ON g.id = gi.receipt_id
                        WHERE g.purchase_order_id = i.order_id AND gi.product_id = i.product_id), 0)::int AS received
       FROM purchase_order_items i WHERE i.order_id = $1`,
      [id]
    );
    return rows;
  }
}
