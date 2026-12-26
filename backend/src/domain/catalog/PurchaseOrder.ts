"use strict";

import { ValidationError } from "../shared/errors";
import { optionalText, requireUuid } from "../shared/guards";
import { validateReceipt, type ReceiptItemInput } from "./GoodsReceipt";

/**
 * Satın alma siparişi: tedarikçiye verilen, henüz stoğa girmemiş sipariş.
 *
 * Durumlar: taslak → verildi → alındı; taslak ya da (hiç kabul görmemiş) verildi → iptal.
 * "Alındı" kendiliğinden olur: bağlı kabullerin toplamı siparişi karşılayınca.
 * Kısmi kabul "verildi" durumunda kalır; kalan adet görünür. Tedarikçi kalanı göndermeyecekse elle kapatılır.
 */
export const PURCHASE_ORDER_STATUSES = ["draft", "ordered", "received", "cancelled"] as const;
export type PurchaseOrderStatus = (typeof PURCHASE_ORDER_STATUSES)[number];

const GECISLER: Record<PurchaseOrderStatus, readonly PurchaseOrderStatus[]> = {
  draft: ["ordered", "cancelled"],
  // "received" elle de verilir: kısmen gelen siparişin kalanı beklenmeden kapatılır.
  ordered: ["cancelled", "received"],
  received: [],
  cancelled: []
};

export function assertPurchaseOrderTransition(from: PurchaseOrderStatus, to: PurchaseOrderStatus): void {
  if (!GECISLER[from]?.includes(to)) {
    throw new ValidationError("Siparişin durumu bu geçişe izin vermiyor.");
  }
}

export interface PurchaseOrderInput {
  readonly supplierId: string;
  readonly expectedDate: string | null;
  readonly note: string | null;
  /** vatPercent null: siparişin KDV oranı geçerli. */
  readonly items: readonly (ReceiptItemInput & { vatPercent: number | null })[];
  readonly totalCostCents: number;
  /** İskonto yüzdesi (0–50) ve KDV oranı (0, 1, 10, 20). */
  readonly discountPercent: number;
  readonly vatPercent: number;
}

export const KDV_ORANLARI = [0, 1, 10, 20] as const;
export const AZAMI_ISKONTO = 50;

/**
 * Ara toplam − iskonto + KDV. KDV oran grubuna göre, iskontolu tutar üzerinden hesaplanır ve kuruşa yuvarlanır
 * (SQL'deki PURCHASE_ORDER_TOTAL_SQL ile birebir aynı formül).
 */
export function purchaseOrderTotalsByLines(lines: readonly { amountCents: number; vatPercent: number }[], discountPercent: number) {
  const subtotalCents = lines.reduce((t, l) => t + l.amountCents, 0);
  const discountCents = Math.round((subtotalCents * discountPercent) / 100);
  const gruplar = new Map<number, number>();
  for (const l of lines) gruplar.set(l.vatPercent, (gruplar.get(l.vatPercent) ?? 0) + l.amountCents);
  let vatCents = 0;
  for (const [oran, tutar] of gruplar) vatCents += Math.round((tutar * (100 - discountPercent) * oran) / 10000);
  const netCents = subtotalCents - discountCents;
  return { subtotalCents, discountCents, netCents, vatCents, totalCents: netCents + vatCents };
}

/** Tek KDV oranlı kısa yol. */
export function purchaseOrderTotals(subtotalCents: number, discountPercent: number, vatPercent: number) {
  return purchaseOrderTotalsByLines([{ amountCents: subtotalCents, vatPercent }], discountPercent);
}

function tamSayi(value: unknown, ad: string, izinli: (n: number) => boolean, mesaj: string): number {
  if (value === undefined || value === null || value === "") return 0;
  const n = Number(value);
  if (!Number.isInteger(n) || !izinli(n)) throw new ValidationError(`${ad} ${mesaj}`);
  return n;
}

/** "2026-12-24" biçimi; geçmiş tarih olmaz, en fazla bir yıl sonrası. */
function beklenenTarih(value: unknown, now: Date): string | null {
  if (value === undefined || value === null || value === "") return null;
  const s = String(value);
  if (!/^\d{4}-\d{2}-\d{2}$/.test(s) || Number.isNaN(new Date(`${s}T00:00:00Z`).getTime())) {
    throw new ValidationError("Beklenen teslim tarihi geçersiz (YYYY-AA-GG).");
  }
  const bugun = new Date(now.getTime() + 3 * 3600_000).toISOString().slice(0, 10); // Europe/Istanbul
  const sinir = new Date(now.getTime() + 3 * 3600_000 + 366 * 86400_000).toISOString().slice(0, 10);
  if (s < bugun) throw new ValidationError("Beklenen teslim tarihi geçmişte olamaz.");
  if (s > sinir) throw new ValidationError("Beklenen teslim tarihi en fazla bir yıl sonrası olabilir.");
  return s;
}

export function validatePurchaseOrder(data: Record<string, unknown> | null | undefined, now: Date): PurchaseOrderInput {
  const d = data ?? {};
  // Satır kuralları (adet, alış fiyatı, tekrar eden ürün) mal kabulle aynıdır.
  const kalemler = validateReceipt({ supplierId: d.supplierId, items: d.items }, now);
  const ham = (Array.isArray(d.items) ? d.items : []) as Record<string, unknown>[];
  const items = kalemler.items.map((k, i) =>
    Object.freeze({
      ...k,
      vatPercent:
        ham[i]?.vatPercent === undefined || ham[i]?.vatPercent === null || ham[i]?.vatPercent === ""
          ? null
          : tamSayi(ham[i].vatPercent, `${i + 1}. satırın KDV oranı`, (n) => (KDV_ORANLARI as readonly number[]).includes(n), `şunlardan biri olmalı: ${KDV_ORANLARI.join(", ")}.`)
    })
  );
  return Object.freeze({
    supplierId: requireUuid(d.supplierId, "Tedarikçi"),
    expectedDate: beklenenTarih(d.expectedDate, now),
    note: optionalText(d.note, "Not", 500),
    items,
    totalCostCents: kalemler.totalCostCents,
    discountPercent: tamSayi(d.discountPercent, "İskonto", (n) => n >= 0 && n <= AZAMI_ISKONTO, `0 ile ${AZAMI_ISKONTO} arasında tam sayı olmalı.`),
    vatPercent: tamSayi(d.vatPercent, "KDV oranı", (n) => (KDV_ORANLARI as readonly number[]).includes(n), `şunlardan biri olmalı: ${KDV_ORANLARI.join(", ")}.`)
  });
}

export const formatPurchaseOrderNumber = (year: number, sequence: number | string): string =>
  `SA-${year}-${String(sequence).padStart(6, "0")}`;

const SA = /^SA-\d{4}-\d{6}$/;

/** Sipariş referansı: kimlik (UUID) ya da SA-2026-001000. */
export function purchaseOrderReference(value: unknown): { id: string | null; number: string | null } {
  const s = typeof value === "string" ? value.trim().toUpperCase() : "";
  if (SA.test(s)) return { id: null, number: s };
  return { id: requireUuid(String(value ?? "").toLowerCase(), "Sipariş numarası"), number: null };
}

export interface PurchaseOrderMailInput {
  readonly reference: string;
  readonly storeName: string;
  readonly supplierName: string;
  readonly expectedDate: string | null;
  readonly note: string | null;
  readonly discountPercent: number;
  readonly vatPercent: number;
  readonly items: readonly { name: string; sku: string | null; quantity: number; unitCostCents: number; vatPercent: number | null }[];
}

const tl = (cents: number) => `${(cents / 100).toLocaleString("tr-TR", { minimumFractionDigits: 2, maximumFractionDigits: 2 })} TL`;

/** Tedarikçiye giden sipariş e-postasının konusu ve düz metni (HTML yok: kullanıcı verisi kaçışsız gömülmez). */
export function purchaseOrderMail(o: PurchaseOrderMailInput): { subject: string; text: string } {
  const toplam = purchaseOrderTotalsByLines(
    o.items.map((k) => ({ amountCents: k.quantity * k.unitCostCents, vatPercent: k.vatPercent ?? o.vatPercent })),
    o.discountPercent
  );
  const satirlar = o.items.map(
    (k, i) => `${i + 1}. ${k.name}${k.sku ? ` (${k.sku})` : ""} — ${k.quantity} adet × ${tl(k.unitCostCents)} = ${tl(k.quantity * k.unitCostCents)} (KDV %${k.vatPercent ?? o.vatPercent})`
  );
  const text = [
    `Sayın ${o.supplierName},`,
    "",
    `${o.storeName} adına ${o.reference} numaralı satın alma siparişimiz aşağıdadır.`,
    "",
    ...satirlar,
    "",
    `Ara toplam: ${tl(toplam.subtotalCents)}`,
    ...(o.discountPercent ? [`İskonto (%${o.discountPercent}): -${tl(toplam.discountCents)}`] : []),
    `KDV: ${tl(toplam.vatCents)}`,
    `Toplam: ${tl(toplam.totalCents)}`,
    ...(o.expectedDate ? ["", `Beklenen teslim tarihi: ${o.expectedDate}`] : []),
    ...(o.note ? ["", `Not: ${o.note}`] : []),
    "",
    "Siparişin onayını ve teslim tarihini bu e-postayı yanıtlayarak bildirmenizi rica ederiz."
  ].join("\n");
  return { subject: `Satın alma siparişi ${o.reference} — ${o.storeName}`, text };
}
