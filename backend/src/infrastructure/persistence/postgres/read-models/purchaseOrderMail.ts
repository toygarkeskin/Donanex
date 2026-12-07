"use strict";

import type { Db } from "../pool";
import type { Row } from "../../../../application/shared/contracts";

/** E-posta ve PDF için sipariş, kalemler, mağaza ve tedarikçi bilgisi (okuma ve komut tarafı aynı sorguyu kullanır). */
export async function loadPurchaseOrderForMail(db: Db, storeId: string, id: string): Promise<Row | null> {
  const { rows } = await db.query(
    `SELECT o.id, o.reference, o.status, o.expected_date::text AS "expectedDate", o.note, o.discount_percent AS "discountPercent",
            o.vat_percent AS "vatPercent", st.name AS "storeName", s.name AS "supplierName", s.email AS "supplierEmail"
     FROM purchase_orders o JOIN stores st ON st.id = o.store_id JOIN suppliers s ON s.id = o.supplier_id
     WHERE o.id = $1 AND o.store_id = $2`,
    [id, storeId]
  );
  if (!rows[0]) return null;
  const { rows: kalemler } = await db.query(
    `SELECT p.name, p.sku, i.quantity, i.unit_cost_cents::bigint AS "unitCostCents", i.vat_percent AS "vatPercent"
     FROM purchase_order_items i JOIN products p ON p.id = i.product_id WHERE i.order_id = $1 ORDER BY lower(p.name)`,
    [id]
  );
  return { ...rows[0], items: kalemler.map((k) => ({ ...k, quantity: Number(k.quantity), unitCostCents: Number(k.unitCostCents) })) };
}
