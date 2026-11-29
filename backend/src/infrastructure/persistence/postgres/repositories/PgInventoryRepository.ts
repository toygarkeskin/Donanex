"use strict";

import type { Db } from "../pool";
import type { InventoryRepository, Row } from "../../../../application/shared/contracts";
import { formatReceiptNumber, type ReceiptInput, type SupplierInput } from "../../../../domain/catalog/GoodsReceipt";

/** Tedarikçi ve mal kabul yazma tarafı. Her sorguda mağaza kimliği var. */
export class PgInventoryRepository implements InventoryRepository {
  private readonly db: Db;

  constructor(client: Db) {
    this.db = client;
  }

  /** Aynı adlı tedarikçi varsa null (benzersiz dizin). */
  async createSupplier(input: SupplierInput & { id: string; storeId: string }): Promise<Row | null> {
    const { rows } = await this.db.query(
      `INSERT INTO suppliers (id, store_id, name, tax_number, note)
       VALUES ($1, $2, $3, $4, $5)
       ON CONFLICT DO NOTHING
       RETURNING id, name, tax_number AS "taxNumber", note, active`,
      [input.id, input.storeId, input.name, input.taxNumber, input.note]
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
    input: ReceiptInput & { id: string; storeId: string; reference: string; createdBy: string | null }
  ): Promise<Row> {
    const { rows } = await this.db.query(
      `INSERT INTO goods_receipts
         (id, store_id, reference, supplier_id, invoice_number, invoice_date, note, total_cost_cents, created_by)
       VALUES ($1, $2, $3, $4, $5, $6, $7, $8, $9)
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
        input.createdBy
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
}
