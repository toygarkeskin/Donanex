"use strict";

import { ValidationError } from "../shared/errors";
import { optionalText, requireUuid } from "../shared/guards";
import { validateReceipt, type ReceiptItemInput } from "./GoodsReceipt";

/**
 * Satın alma siparişi: tedarikçiye verilen, henüz stoğa girmemiş sipariş.
 *
 * Durumlar: taslak → verildi → alındı; taslak ya da (hiç kabul görmemiş) verildi → iptal.
 * "Alındı" kendiliğinden olur: bağlı kabullerin toplamı siparişi karşılayınca.
 * Kısmi kabul "verildi" durumunda kalır; kalan adet görünür.
 */
export const PURCHASE_ORDER_STATUSES = ["draft", "ordered", "received", "cancelled"] as const;
export type PurchaseOrderStatus = (typeof PURCHASE_ORDER_STATUSES)[number];

const GECISLER: Record<PurchaseOrderStatus, readonly PurchaseOrderStatus[]> = {
  draft: ["ordered", "cancelled"],
  ordered: ["cancelled"],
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
  readonly items: readonly ReceiptItemInput[];
  readonly totalCostCents: number;
  /** İskonto yüzdesi (0–50) ve KDV oranı (0, 1, 10, 20). */
  readonly discountPercent: number;
  readonly vatPercent: number;
}

export const KDV_ORANLARI = [0, 1, 10, 20] as const;
export const AZAMI_ISKONTO = 50;

/** Ara toplam − iskonto + KDV (iskontolu tutar üzerinden); kuruşa yuvarlanır. */
export function purchaseOrderTotals(subtotalCents: number, discountPercent: number, vatPercent: number) {
  const discountCents = Math.round((subtotalCents * discountPercent) / 100);
  const netCents = subtotalCents - discountCents;
  const vatCents = Math.round((netCents * vatPercent) / 100);
  return { subtotalCents, discountCents, netCents, vatCents, totalCents: netCents + vatCents };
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
  return Object.freeze({
    supplierId: requireUuid(d.supplierId, "Tedarikçi"),
    expectedDate: beklenenTarih(d.expectedDate, now),
    note: optionalText(d.note, "Not", 500),
    items: kalemler.items,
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
