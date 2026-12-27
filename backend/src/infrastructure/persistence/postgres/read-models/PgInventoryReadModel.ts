"use strict";

import type { Pool } from "pg";
import { loadPurchaseOrderForMail } from "./purchaseOrderMail";
import { binder, escapeLike, money, paginate, PURCHASE_ORDER_TOTAL_SQL } from "./sql";
import type { InventoryReadModel, ListFilters, Row } from "../../../../application/shared/contracts";

/** Tedarikçiler, mal kabuller ve alış fiyatı geçmişi. Her sorgu mağazaya bağlı. */
export class PgInventoryReadModel implements InventoryReadModel {
  private readonly db: Pool;

  constructor(pool: Pool) {
    this.db = pool;
  }

  async listSuppliers(storeId: string): Promise<Row[]> {
    const { rows } = await this.db.query(
      `SELECT s.id, s.name, s.tax_number AS "taxNumber", s.email, s.note, s.active,
              COUNT(r.id)::int AS receipts,
              ${money("COALESCE(SUM(r.total_cost_cents), 0)")} AS "totalCost",
              MAX(r.created_at) AS "lastReceiptAt"
       FROM suppliers s
       LEFT JOIN goods_receipts r ON r.supplier_id = s.id
       WHERE s.store_id = $1
       GROUP BY s.id
       ORDER BY s.active DESC, lower(s.name)`,
      [storeId]
    );
    return rows;
  }

  async listReceipts(storeId: string, filters: ListFilters): Promise<Row> {
    const { params, bind } = binder([storeId]);
    const where = ["r.store_id = $1"];
    if (filters.supplierId) where.push(`r.supplier_id = ${bind(filters.supplierId)}::uuid`);
    if (filters.q) {
      const term = bind(`%${escapeLike(filters.q)}%`);
      where.push(`(r.reference ILIKE ${term} OR r.invoice_number ILIKE ${term} OR s.name ILIKE ${term})`);
    }
    const from = `FROM goods_receipts r JOIN suppliers s ON s.id = r.supplier_id WHERE ${where.join(" AND ")}`;
    const count = await this.db.query(`SELECT COUNT(*)::int AS total ${from}`, params);
    const { rows } = await this.db.query(
      `SELECT r.id, r.reference, r.invoice_number AS "invoiceNumber", r.invoice_date::text AS "invoiceDate",
              r.created_at AS "createdAt", s.id AS "supplierId", s.name AS "supplierName",
              ${money("r.total_cost_cents")} AS "totalCost",
              (SELECT COUNT(*)::int FROM goods_receipt_items i WHERE i.receipt_id = r.id) AS "lineCount",
              (SELECT SUM(i.quantity)::int FROM goods_receipt_items i WHERE i.receipt_id = r.id) AS "unitCount"
       ${from}
       ORDER BY r.created_at DESC
       LIMIT ${bind(filters.limit)} OFFSET ${bind(filters.offset)}`,
      params
    );
    return paginate(rows, count.rows[0].total, filters);
  }

  async getReceipt(storeId: string, ref: { id: string | null; number: string | null }): Promise<Row | null> {
    const { rows } = await this.db.query(
      `SELECT r.id, r.reference, r.invoice_number AS "invoiceNumber", r.invoice_date::text AS "invoiceDate",
              r.note, r.created_at AS "createdAt", u.full_name AS "createdBy",
              s.id AS "supplierId", s.name AS "supplierName", s.tax_number AS "supplierTaxNumber",
              ${money("r.total_cost_cents")} AS "totalCost",
              COALESCE((
                SELECT json_agg(json_build_object(
                  'productId', i.product_id,
                  'name', p.name,
                  'sku', p.sku,
                  'quantity', i.quantity,
                  'unitCost', ${money("i.unit_cost_cents")},
                  'lineTotal', ${money("i.unit_cost_cents * i.quantity")}
                ) ORDER BY i.id)
                FROM goods_receipt_items i JOIN products p ON p.id = i.product_id
                WHERE i.receipt_id = r.id
              ), '[]'::json) AS items
       FROM goods_receipts r
       JOIN suppliers s ON s.id = r.supplier_id
       LEFT JOIN users u ON u.id = r.created_by
       WHERE r.store_id = $1
         AND (($2::uuid IS NOT NULL AND r.id = $2::uuid) OR ($3::text IS NOT NULL AND r.reference = $3))`,
      [storeId, ref.id, ref.number]
    );
    return rows[0] || null;
  }

  /**
   * Ürünün alış fiyatı geçmişi (en yenisi önce) ve özet: son alış fiyatı,
   * ağırlıklı ortalama, toplam alınan adet. Satış fiyatıyla birlikte brüt
   * kâr payını gösterebilmek için güncel satış fiyatı da döner.
   */
  async listPurchaseOrders(storeId: string, filters: ListFilters): Promise<Row> {
    const { params, bind } = binder([storeId]);
    const where = ["o.store_id = $1"];
    if (filters.status) where.push(`o.status = ${bind(filters.status)}`);
    if (filters.supplierId) where.push(`o.supplier_id = ${bind(filters.supplierId)}::uuid`);
    const from = `FROM purchase_orders o JOIN suppliers s ON s.id = o.supplier_id WHERE ${where.join(" AND ")}`;
    const count = await this.db.query(`SELECT COUNT(*)::int AS total ${from}`, params);
    const { rows } = await this.db.query(
      `SELECT o.id, o.reference, o.status, o.expected_date::text AS "expectedDate", o.created_at AS "createdAt", o.ordered_at AS "orderedAt",
              s.id AS "supplierId", s.name AS supplier,
              (SELECT COUNT(*)::int FROM purchase_order_items i WHERE i.order_id = o.id) AS "lineCount",
              ${money(PURCHASE_ORDER_TOTAL_SQL)} AS total,
              o.discount_percent AS "discountPercent", o.vat_percent AS "vatPercent"
       ${from}
       ORDER BY o.created_at DESC
       LIMIT ${bind(filters.limit)} OFFSET ${bind(filters.offset)}`,
      params
    );
    const esik = await this.db.query("SELECT po_approval_threshold_cents AS t FROM stores WHERE id = $1", [storeId]);
    const t = esik.rows[0]?.t;
    return { ...paginate(rows, count.rows[0].total, filters), approvalThresholdCents: t === null || t === undefined ? null : Number(t) };
  }

  async purchaseOrderForMail(storeId: string, id: string): Promise<Row | null> {
    return loadPurchaseOrderForMail(this.db, storeId, id);
  }

  async getPurchaseOrder(storeId: string, ref: { id: string | null; number: string | null }): Promise<Row | null> {
    const { rows } = await this.db.query(
      `SELECT o.id, o.reference, o.status, o.expected_date::text AS "expectedDate", o.note, o.created_at AS "createdAt",
              o.discount_percent AS "discountPercent", o.vat_percent AS "vatPercent", o.approved_at AS "approvedAt", o.emailed_at AS "emailedAt",
              o.created_by AS "createdBy", o.edited_by AS "editedBy", o.approved_by AS "approvedBy", st.po_approval_threshold_cents AS "approvalThresholdCents",
              ${money(PURCHASE_ORDER_TOTAL_SQL)} AS total,
              o.ordered_at AS "orderedAt", o.closed_at AS "closedAt", s.id AS "supplierId", s.name AS supplier
       FROM purchase_orders o JOIN suppliers s ON s.id = o.supplier_id JOIN stores st ON st.id = o.store_id
       WHERE o.store_id = $1 AND (o.id = $2 OR o.reference = $3)`,
      [storeId, ref.id, ref.number]
    );
    const siparis = rows[0];
    if (!siparis) return null;
    const { rows: kalemler } = await this.db.query(
      `SELECT i.product_id AS "productId", p.name, p.sku, i.quantity AS ordered,
              ${money("i.unit_cost_cents")} AS "unitCost", i.vat_percent AS "vatPercent",
              COALESCE((SELECT SUM(gi.quantity) FROM goods_receipt_items gi JOIN goods_receipts g ON g.id = gi.receipt_id
                        WHERE g.purchase_order_id = i.order_id AND gi.product_id = i.product_id), 0)::int AS received
       FROM purchase_order_items i JOIN products p ON p.id = i.product_id
       WHERE i.order_id = $1 ORDER BY lower(p.name)`,
      [siparis.id]
    );
    const { rows: kabuller } = await this.db.query(
      `SELECT id, reference, created_at AS "createdAt" FROM goods_receipts WHERE purchase_order_id = $1 ORDER BY created_at`,
      [siparis.id]
    );
    return {
      ...siparis,
      items: kalemler.map((k) => ({ ...k, remaining: Math.max(0, k.ordered - k.received) })),
      receipts: kabuller
    };
  }

  async reorderSuggestions(storeId: string, threshold: number): Promise<Row[]> {
    const { rows } = await this.db.query(
      `WITH satis AS (
         SELECT oi.product_id, SUM(oi.quantity)::int AS adet
         FROM order_items oi
         JOIN order_packages p ON p.id = oi.package_id
         WHERE p.store_id = $1 AND p.status NOT IN ('cancelled', 'refunded') AND p.created_at >= NOW() - INTERVAL '30 days'
         GROUP BY oi.product_id
       ), son AS (
         SELECT DISTINCT ON (i.product_id) i.product_id, r.supplier_id, s.name AS supplier, i.unit_cost_cents, r.created_at
         FROM goods_receipt_items i
         JOIN goods_receipts r ON r.id = i.receipt_id
         JOIN suppliers s ON s.id = r.supplier_id
         WHERE r.store_id = $1
         ORDER BY i.product_id, r.created_at DESC, i.id DESC
       )
       SELECT pr.id, pr.name, pr.sku, pr.stock, COALESCE(satis.adet, 0) AS "sold30",
              GREATEST($2 * 2 - pr.stock, COALESCE(satis.adet, 0) - pr.stock, 1)::int AS "suggestedQuantity",
              son.supplier_id AS "lastSupplierId", son.supplier AS "lastSupplier",
              ${money("son.unit_cost_cents")} AS "lastUnitCost", son.created_at AS "lastReceiptAt"
       FROM products pr
       LEFT JOIN satis ON satis.product_id = pr.id
       LEFT JOIN son ON son.product_id = pr.id
       WHERE pr.store_id = $1 AND pr.status = 'active' AND pr.stock <= $2
       ORDER BY pr.stock ASC, COALESCE(satis.adet, 0) DESC, lower(pr.name)
       LIMIT 200`,
      [storeId, threshold]
    );
    return rows;
  }

  async supplierPerformance(storeId: string): Promise<Row[]> {
    const { rows } = await this.db.query(
      `SELECT s.id, s.name, s.active,
              COUNT(DISTINCT r.id)::int AS receipts,
              COALESCE(SUM(i.quantity), 0)::int AS "totalQuantity",
              ${money("COALESCE(SUM(i.quantity * i.unit_cost_cents), 0)")} AS "totalCost",
              COUNT(DISTINCT i.product_id)::int AS products,
              MAX(r.created_at) AS "lastReceiptAt",
              CASE WHEN COUNT(DISTINCT r.id) > 1
                   THEN ROUND(EXTRACT(EPOCH FROM (MAX(r.created_at) - MIN(r.created_at))) / 86400.0 / (COUNT(DISTINCT r.id) - 1), 1)::float
              END AS "avgDaysBetweenReceipts",
              (SELECT COUNT(*)::int FROM purchase_orders o WHERE o.supplier_id = s.id AND o.status IN ('ordered', 'received')) AS "ordersPlaced",
              (SELECT COUNT(*)::int FROM purchase_orders o WHERE o.supplier_id = s.id AND o.status = 'received') AS "ordersReceived",
              (SELECT ROUND(AVG(EXTRACT(EPOCH FROM (o.closed_at - o.ordered_at)) / 86400.0)::numeric, 1)::float
                 FROM purchase_orders o WHERE o.supplier_id = s.id AND o.status = 'received') AS "avgLeadDays",
              (SELECT ROUND(100.0 * COUNT(*) FILTER (WHERE (o.closed_at AT TIME ZONE 'Europe/Istanbul')::date <= o.expected_date) / NULLIF(COUNT(*), 0))::int
                 FROM purchase_orders o WHERE o.supplier_id = s.id AND o.status = 'received' AND o.expected_date IS NOT NULL) AS "onTimePercent"
       FROM suppliers s
       LEFT JOIN goods_receipts r ON r.supplier_id = s.id
       LEFT JOIN goods_receipt_items i ON i.receipt_id = r.id
       WHERE s.store_id = $1
       GROUP BY s.id
       ORDER BY s.active DESC, COALESCE(SUM(i.quantity * i.unit_cost_cents), 0) DESC, lower(s.name)`,
      [storeId]
    );
    return rows;
  }

  async productPriceHistory(storeId: string, productId: string, filters: ListFilters): Promise<Row | null> {
    const urun = await this.db.query("SELECT price_cents FROM products WHERE id = $1 AND store_id = $2", [productId, storeId]);
    if (!urun.rows[0]) return null;
    const count = await this.db.query("SELECT COUNT(*)::int AS total FROM product_price_history WHERE product_id = $1", [productId]);
    const { rows } = await this.db.query(
      `SELECT h.created_at AS "createdAt", h.old_price_cents AS old, h.new_price_cents AS new, u.full_name AS "actorName"
       FROM product_price_history h LEFT JOIN users u ON u.id = h.actor_user_id
       WHERE h.product_id = $1
       ORDER BY h.id DESC
       LIMIT $2 OFFSET $3`,
      [productId, filters.limit, filters.offset]
    );
    const para = (c: unknown) => (c === null || c === undefined ? null : { cents: Number(c), amount: (Number(c) / 100).toFixed(2), currency: "TRY" });
    const items = rows.map((r) => {
      const eski = r.old === null ? null : Number(r.old);
      const yeni = Number(r.new);
      const degisim = eski && eski > 0 ? Math.round(((yeni - eski) / eski) * 1000) / 10 : null;
      return {
        createdAt: r.createdAt,
        actorName: r.actorName ?? null,
        oldPrice: para(r.old),
        newPrice: para(r.new),
        changePercent: degisim,
        // Anormal: tek seferde yarıdan fazla düşüş ya da iki katı aşan artış (yanlış fiyat girişi şüphesi).
        anomaly: degisim !== null && (degisim <= -50 || degisim >= 100)
      };
    });
    return { ...paginate(items, count.rows[0].total, filters), price: para(urun.rows[0].price_cents) };
  }

  async productCostHistory(storeId: string, productId: string, filters: ListFilters): Promise<Row | null> {
    const urun = await this.db.query("SELECT price_cents FROM products WHERE id = $1 AND store_id = $2", [productId, storeId]);
    if (!urun.rows[0]) return null;
    const kosul = `FROM goods_receipt_items i
       JOIN goods_receipts r ON r.id = i.receipt_id
       JOIN suppliers s ON s.id = r.supplier_id
       WHERE r.store_id = $1 AND i.product_id = $2`;
    const count = await this.db.query(`SELECT COUNT(*)::int AS total ${kosul}`, [storeId, productId]);
    const { rows } = await this.db.query(
      `SELECT r.reference, r.created_at AS "createdAt", r.invoice_number AS "invoiceNumber",
              s.name AS "supplierName", i.quantity, ${money("i.unit_cost_cents")} AS "unitCost"
       ${kosul}
       ORDER BY r.created_at DESC, i.id DESC
       LIMIT $3 OFFSET $4`,
      [storeId, productId, filters.limit, filters.offset]
    );
    const ozet = await this.db.query(
      `SELECT COALESCE(SUM(i.quantity), 0)::int AS "totalQuantity",
              CASE WHEN SUM(i.quantity) > 0
                   THEN ROUND(SUM(i.unit_cost_cents * i.quantity)::numeric / SUM(i.quantity))::bigint END AS ortalama,
              (SELECT i2.unit_cost_cents FROM goods_receipt_items i2
                 JOIN goods_receipts r2 ON r2.id = i2.receipt_id
                WHERE r2.store_id = $1 AND i2.product_id = $2
                ORDER BY r2.created_at DESC, i2.id DESC LIMIT 1) AS son
       ${kosul}`,
      [storeId, productId]
    );
    const o = ozet.rows[0];
    const para = (c: unknown) =>
      c === null || c === undefined ? null : { cents: Number(c), amount: (Number(c) / 100).toFixed(2), currency: "TRY" };
    return {
      ...paginate(rows, count.rows[0].total, filters),
      totalQuantity: o.totalQuantity,
      averageCost: para(o.ortalama),
      lastCost: para(o.son),
      price: para(urun.rows[0].price_cents)
    };
  }
}
