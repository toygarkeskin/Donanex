"use strict";

import type { Pool } from "pg";
import { ALAN, looksLikePhone, type FieldCipher } from "../../../security/FieldCipher";
import { escapeLike, money, binder, paginate } from "./sql";
import type { ListFilters, OrderReadModel, Row } from "../../../../application/shared/contracts";
import type { OrderRef } from "../../../../domain/ordering/orderReference";
import { RETURN_WINDOW_DAYS } from "../../../../domain/ordering/ReturnRequest";
import { PACKAGE_RETURNS } from "./PgReturnReadModel";
import { PACKAGE_WARRANTY_CLAIMS } from "./PgWarrantyReadModel";
import { WARRANTY_YEARS } from "../../../../domain/ordering/WarrantyClaim";

/** Paketin iade bilgisi: teslim anı, son iade tarihi, iade edilen tutar, talepler. */
const PACKAGE_RETURN_FIELDS = `
  'deliveredAt', op.delivered_at,
  'returnableUntil', CASE WHEN op.status = 'delivered' AND op.delivered_at IS NOT NULL
                          THEN op.delivered_at + INTERVAL '${RETURN_WINDOW_DAYS} days' END,
  'refunded', ${money("(SELECT COALESCE(SUM(rf.amount_cents), 0) FROM refunds rf WHERE rf.package_id = op.id)")},
  'returns', ${PACKAGE_RETURNS("op.id")},
  'warrantyUntil', CASE WHEN op.status = 'delivered' AND op.delivered_at IS NOT NULL
                        THEN op.delivered_at + INTERVAL '${WARRANTY_YEARS} years' END,
  'warrantyClaims', ${PACKAGE_WARRANTY_CLAIMS("op.id")}`;

/** Bir paketin ürün satırları — alt sorgu olarak JSON üretir. */
const ITEMS = `
  COALESCE((
    SELECT json_agg(json_build_object(
      'productId', oi.product_id,
      'name', oi.product_name,
      'sku', oi.product_sku,
      'variantLabel', oi.variant_label,
      'imageUrl', oi.product_image_url,
      'quantity', oi.quantity,
      'unitPrice', ${money("oi.unit_price_cents")},
      'lineTotal', ${money("oi.unit_price_cents * oi.quantity")},
      'discount', ${money("oi.discount_cents")}
    ) ORDER BY oi.product_name)
    FROM order_items oi WHERE oi.package_id = op.id
  ), '[]'::json)`;

/**
 * Siparişin mağaza bazlı paketleri.
 *
 * İade alanları (talepler, notlar, iade tutarı) yalnızca hesaba bağlı
 * görünümlerde var; takip koduyla açılan misafir takibinde YOK: takip yanıtı
 * kişisel ya da serbest metin taşımıyor.
 */
const paketler = (iadeli: boolean): string => `
  COALESCE((
    SELECT json_agg(json_build_object(
      'id', op.id,
      'storeId', op.store_id,
      'storeName', st.name,
      'storeSlug', st.slug,
      'status', op.status,
      'subtotal', ${money("op.subtotal_cents")},
      'discount', ${money("op.discount_cents")},
      'couponCode', op.coupon_code,
      'total', ${money("op.subtotal_cents - op.discount_cents")},
      'carrier', op.carrier,
      'trackingNumber', op.tracking_number,
      'trackingUrl', op.tracking_url,
      'items', ${ITEMS}${iadeli ? `, ${PACKAGE_RETURN_FIELDS}` : ""}
    ) ORDER BY st.name)
    FROM order_packages op
    JOIN stores st ON st.id = op.store_id
    WHERE op.order_id = o.id
  ), '[]'::json)`;
const PACKAGES = paketler(true);
const PACKAGES_PUBLIC = paketler(false);

const SUMMARY = `
  o.id, o.order_number AS "orderNumber", o.status, o.placed_at AS "placedAt",
  ${money("o.total_cents")} AS total,
  ${money("o.discount_cents")} AS discount,
  ${money("o.loyalty_discount_cents")} AS "loyaltyDiscount", o.loyalty_points_used AS "loyaltyPointsUsed"`;

/**
 * Referansla eşleşme koşulu: $1 kimlik (UUID), $2 sipariş numarası.
 *
 * İkisinden yalnızca biri dolu gelir ve hangisinin kullanılacağı koşulun
 * içinde yazılı. Tek alanda taşınıp "önce uuid'ye çevirmeyi dene" deseydik,
 * numara biçimindeki bir metin uuid'ye çevrilirken veritabanı hata
 * fırlatırdı — kullanıcıya 500 dönerdi.
 *
 * Her iki dal da kendi indeksini kullanabiliyor: birincil anahtar ve
 * order_number üzerindeki tekillik indeksi.
 *
 * @param kimlikSutunu eşleşilecek UUID sütunu (sipariş ya da paket)
 */
const REFERANS = (kimlikSutunu: string): string =>
  `(($1::uuid IS NOT NULL AND ${kimlikSutunu} = $1::uuid)
     OR ($2::text IS NOT NULL AND o.order_number = $2))`;

export class PgOrderReadModel implements OrderReadModel {
  private readonly db: Pool;
  private readonly cipher: FieldCipher;

  constructor(pool: Pool, cipher: FieldCipher) {
    this.db = pool;
    this.cipher = cipher;
  }

  /** Teslimat adresi ve telefon veritabanında şifreli; yanıtta çözülür. */
  private ac(row: Row | undefined): Row | null {
    if (!row) return null;
    const sonuc: Row = { ...row };
    if ("shippingAddress" in row) sonuc.shippingAddress = this.cipher.decryptJson(row.shippingAddress, ALAN.ORDER_ADDRESS);
    if ("contactPhone" in row) sonuc.contactPhone = this.cipher.decrypt(row.contactPhone, ALAN.ORDER_PHONE);
    if ("customerPhone" in row) sonuc.customerPhone = this.cipher.decrypt(row.customerPhone, ALAN.ORDER_PHONE);
    return sonuc;
  }

  /** Sahibine açık takip kodu: şifreli sütundan çözülür; eski siparişlerde yoktur (null). */
  private kodlu(row: Row): Row {
    const { trackingCodeEnc, ...rest } = row;
    return { ...rest, trackingCode: this.cipher.decrypt(trackingCodeEnc ?? null, ALAN.ORDER_TRACKING_CODE) };
  }

  async listForUser(userId: string, paging: ListFilters): Promise<Row> {
    const count = await this.db.query("SELECT COUNT(*)::int AS total FROM orders WHERE user_id = $1", [userId]);
    const { rows } = await this.db.query(
      `SELECT ${SUMMARY}, o.tracking_code_enc AS "trackingCodeEnc", ${PACKAGES} AS packages
       FROM orders o
       WHERE o.user_id = $1
       ORDER BY o.placed_at DESC
       LIMIT $2 OFFSET $3`,
      [userId, paging.limit, paging.offset]
    );
    return paginate(rows.map((r) => this.kodlu(r)), count.rows[0].total, paging);
  }

  /** Kullanıcı kimliği sorgunun parçası: başkasının siparişi dönmez. */
  async getForUser(ref: OrderRef, userId: string): Promise<Row | null> {
    const { rows } = await this.db.query(
      `SELECT ${SUMMARY}, o.shipping_address AS "shippingAddress", o.note,
              o.contact_email AS "contactEmail", o.contact_full_name AS "contactFullName",
              o.contact_phone AS "contactPhone", o.tracking_code_enc AS "trackingCodeEnc",
              ${PACKAGES} AS packages
       FROM orders o
       WHERE ${REFERANS("o.id")} AND o.user_id = $3`,
      [ref.id, ref.number, userId]
    );
    const satir = this.ac(rows[0]);
    return satir ? this.kodlu(satir) : null;
  }

  /**
   * Misafir takibi. Yanıt kişisel veri İÇERMEZ: adres, telefon ve e-posta
   * dönmez; yalnızca durum, tutar ve kargo bilgisi verilir.
   */
  async getByTrackingCode(orderNumber: string, trackingCodeHash: string): Promise<Row | null> {
    const { rows } = await this.db.query(
      `SELECT ${SUMMARY}, ${PACKAGES_PUBLIC} AS packages
       FROM orders o
       WHERE o.order_number = $1 AND o.tracking_code_hash = $2`,
      [orderNumber, trackingCodeHash]
    );
    return this.ac(rows[0]);
  }

  /** Mağaza paneli: yalnızca o mağazanın paketleri ve kendi ürün satırları. */
  async listForStore(storeId: string, filters: ListFilters): Promise<Row> {
    const { params, bind } = binder([storeId]);
    const where = ["op.store_id = $1"];

    if (filters.search) {
      const term = bind(`%${escapeLike(filters.search)}%`);
      where.push(`(o.order_number ILIKE ${term} OR o.contact_full_name ILIKE ${term}
                   OR EXISTS (SELECT 1 FROM order_items oi WHERE oi.package_id = op.id AND oi.product_name ILIKE ${term}))`);
    }
    if (filters.status) where.push(`op.status = ${bind(filters.status)}`);
    if (filters.from) where.push(`(o.placed_at AT TIME ZONE 'Europe/Istanbul')::date >= ${bind(filters.from)}::date`);
    if (filters.to) where.push(`(o.placed_at AT TIME ZONE 'Europe/Istanbul')::date <= ${bind(filters.to)}::date`);

    const from = `FROM order_packages op JOIN orders o ON o.id = op.order_id WHERE ${where.join(" AND ")}`;
    const count = await this.db.query(`SELECT COUNT(*)::int AS total ${from}`, params);
    const { rows } = await this.db.query(
      `SELECT op.id AS "packageId", op.status, ${money("op.subtotal_cents")} AS subtotal,
              ${money("op.discount_cents")} AS discount, op.coupon_code AS "couponCode",
              ${money("op.subtotal_cents - op.discount_cents")} AS total,
              op.commission_bps AS "commissionBps",
              ${money("ROUND((op.subtotal_cents - op.discount_cents) * op.commission_bps / 10000.0)::bigint")} AS commission,
              ${money("(op.subtotal_cents - op.discount_cents) - ROUND((op.subtotal_cents - op.discount_cents) * op.commission_bps / 10000.0)::bigint")} AS payout,
              op.carrier, op.tracking_number AS "trackingNumber",
              o.id AS "orderId", o.order_number AS "orderNumber", o.placed_at AS "placedAt",
              o.status AS "orderStatus", o.contact_full_name AS "customerName",
              ${ITEMS} AS items
       ${from}
       ORDER BY o.placed_at DESC
       LIMIT ${bind(filters.limit)} OFFSET ${bind(filters.offset)}`,
      params
    );
    return paginate(rows, count.rows[0].total, filters);
  }

  /** Paket detayı. Mağaza, müşterinin teslimat bilgisini görür (kargo için gerekli). */
  async getForStore(ref: OrderRef, storeId: string): Promise<Row | null> {
    const { rows } = await this.db.query(
      `SELECT op.id AS "packageId", op.status, ${money("op.subtotal_cents")} AS subtotal,
              ${money("op.discount_cents")} AS discount, op.coupon_code AS "couponCode",
              ${money("op.subtotal_cents - op.discount_cents")} AS total,
              ${money("op.loyalty_discount_cents")} AS "loyaltyDiscount",
              op.commission_bps AS "commissionBps",
              ${money("ROUND((op.subtotal_cents - op.discount_cents) * op.commission_bps / 10000.0)::bigint")} AS commission,
              ${money("(op.subtotal_cents - op.discount_cents) - ROUND((op.subtotal_cents - op.discount_cents) * op.commission_bps / 10000.0)::bigint")} AS payout,
              -- Pazaryeri hakedişi: paketin bölünmüş kalemleri sağlayıcıda onaylandı mı.
              (SELECT CASE
                        WHEN COUNT(*) = 0 THEN NULL
                        WHEN COUNT(*) FILTER (WHERE pi.approval_status = 'approved') = COUNT(*) THEN 'approved'
                        WHEN COUNT(*) FILTER (WHERE pi.approval_status = 'failed') > 0 THEN 'failed'
                        ELSE 'held'
                      END
               FROM payment_items pi JOIN order_items poi ON poi.id = pi.order_item_id
               WHERE poi.package_id = op.id AND pi.sub_merchant_key IS NOT NULL
                 AND NOT EXISTS (SELECT 1 FROM provider_refunds fo WHERE fo.payment_id = pi.payment_id)) AS "payoutStatus",
              op.carrier, op.tracking_number AS "trackingNumber", op.tracking_url AS "trackingUrl",
              o.id AS "orderId", o.order_number AS "orderNumber", o.placed_at AS "placedAt",
              o.status AS "orderStatus", o.note,
              o.contact_full_name AS "customerName", o.contact_phone AS "customerPhone",
              o.shipping_address AS "shippingAddress",
              ${ITEMS} AS items,
              op.delivered_at AS "deliveredAt",
              ${money("(SELECT COALESCE(SUM(rf.amount_cents), 0) FROM refunds rf WHERE rf.package_id = op.id)")} AS refunded,
              ${PACKAGE_RETURNS("op.id")} AS returns,
              ${PACKAGE_WARRANTY_CLAIMS("op.id")} AS "warrantyClaims"
       FROM order_packages op
       JOIN orders o ON o.id = op.order_id
       WHERE ${REFERANS("op.id")} AND op.store_id = $3`,
      [ref.id, ref.number, storeId]
    );
    return this.ac(rows[0]);
  }

  async listForAdmin(filters: ListFilters): Promise<Row> {
    const { params, bind } = binder();
    const where: string[] = [];

    if (filters.search) {
      const term = bind(`%${escapeLike(filters.search)}%`);
      // Telefon şifreli: yalnızca tam numara, kör indeksle (docs/security/encryption.md).
      const telefon = looksLikePhone(filters.search)
        ? ` OR o.contact_phone_bidx = ${bind(this.cipher.phoneIndex(filters.search, ALAN.ORDER_PHONE))}`
        : "";
      where.push(`(o.order_number ILIKE ${term} OR o.contact_full_name ILIKE ${term}
                   OR o.contact_email ILIKE ${term}${telefon})`);
    }
    if (filters.status) where.push(`o.status = ${bind(filters.status)}`);
    if (filters.from) where.push(`(o.placed_at AT TIME ZONE 'Europe/Istanbul')::date >= ${bind(filters.from)}::date`);
    if (filters.to) where.push(`(o.placed_at AT TIME ZONE 'Europe/Istanbul')::date <= ${bind(filters.to)}::date`);

    const from = `FROM orders o ${where.length ? `WHERE ${where.join(" AND ")}` : ""}`;
    const count = await this.db.query(`SELECT COUNT(*)::int AS total ${from}`, params);
    const { rows } = await this.db.query(
      `SELECT ${SUMMARY}, o.contact_full_name AS "customerName", o.contact_email AS "customerEmail",
              o.user_id AS "userId", ${PACKAGES} AS packages
       ${from}
       ORDER BY o.placed_at DESC
       LIMIT ${bind(filters.limit)} OFFSET ${bind(filters.offset)}`,
      params
    );
    return paginate(rows, count.rows[0].total, filters);
  }

  async getForAdmin(ref: OrderRef): Promise<Row | null> {
    const { rows } = await this.db.query(
      `SELECT ${SUMMARY}, o.shipping_address AS "shippingAddress", o.note,
              o.contact_email AS "contactEmail", o.contact_full_name AS "contactFullName",
              o.contact_phone AS "contactPhone", o.user_id AS "userId",
              ${PACKAGES} AS packages,
              COALESCE((
                SELECT json_agg(json_build_object(
                  'provider', pay.provider, 'status', pay.status,
                  'reference', pay.reference, 'createdAt', pay.created_at,
                  'amount', ${money("pay.amount_cents")}
                ) ORDER BY pay.created_at)
                FROM payments pay WHERE pay.order_id = o.id
              ), '[]'::json) AS payments
       FROM orders o WHERE ${REFERANS("o.id")}`,
      [ref.id, ref.number]
    );
    return this.ac(rows[0]);
  }
}
