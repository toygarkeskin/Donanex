"use strict";

import { ValidationError } from "../shared/errors";
import { Money } from "../shared/Money";
import { isPositiveInteger, optionalText, requireEmail, requireText, requireUuid } from "../shared/guards";

/**
 * Mal kabul (tedarikçiden gelen ürünün stoğa girişi).
 *
 * Kayıt değiştirilemez: yanlış girilen bir kabul silinmez, stok elle
 * düzeltilir ve iki kayıt da izde kalır. Alış fiyatı yalnızca bu kayıtlarda
 * durur; ürün satırında maliyet sütunu yok, vitrin sorguları maliyete hiç
 * dokunmaz.
 */
export const MAX_RECEIPT_ITEMS = 100;
const MAX_QUANTITY = 100_000;

export interface SupplierInput {
  readonly name: string;
  readonly taxNumber: string | null;
  readonly note: string | null;
  /** Siparişleri göndermek için isteğe bağlı e-posta. */
  readonly email: string | null;
}

export interface ReceiptItemInput {
  readonly productId: string;
  readonly quantity: number;
  readonly unitCostCents: number;
}

export interface ReceiptInput {
  readonly supplierId: string;
  readonly invoiceNumber: string | null;
  readonly invoiceDate: string | null;
  readonly note: string | null;
  readonly items: readonly ReceiptItemInput[];
  readonly totalCostCents: number;
}

/** Vergi numarası: 10 haneli VKN ya da 11 haneli TCKN (yalnızca biçim). */
function vergiNo(value: unknown): string | null {
  if (value === undefined || value === null || String(value).trim() === "") return null;
  const v = String(value).replace(/\s/g, "");
  if (!/^\d{10,11}$/.test(v)) throw new ValidationError("Vergi numarası 10 ya da 11 haneli olmalı.");
  return v;
}

export function validateSupplier(data: Record<string, unknown> | null | undefined): SupplierInput {
  const d = data ?? {};
  return Object.freeze({
    name: requireText(d.name, "Tedarikçi adı", 150),
    taxNumber: vergiNo(d.taxNumber),
    note: optionalText(d.note, "Not", 500),
    email: d.email === undefined || d.email === null || String(d.email).trim() === "" ? null : requireEmail(d.email, "Tedarikçi e-postası")
  });
}

/** "2026-11-29" biçimi; gelecekteki fatura tarihi kabul edilmez. */
function faturaTarihi(value: unknown, now: Date): string | null {
  if (value === undefined || value === null || value === "") return null;
  const s = String(value);
  if (!/^\d{4}-\d{2}-\d{2}$/.test(s) || Number.isNaN(new Date(`${s}T00:00:00Z`).getTime())) {
    throw new ValidationError("Fatura tarihi geçersiz (YYYY-AA-GG).");
  }
  const bugun = new Date(now.getTime() + 3 * 3600_000).toISOString().slice(0, 10); // Europe/Istanbul
  if (s > bugun) throw new ValidationError("Fatura tarihi ileri bir gün olamaz.");
  return s;
}

export function validateReceipt(data: Record<string, unknown> | null | undefined, now: Date): ReceiptInput {
  const d = data ?? {};
  const supplierId = requireUuid(d.supplierId, "Tedarikçi");
  const ham = Array.isArray(d.items) ? d.items : [];
  if (!ham.length) throw new ValidationError("En az bir ürün satırı girin.");
  if (ham.length > MAX_RECEIPT_ITEMS) throw new ValidationError(`Bir kabulde en fazla ${MAX_RECEIPT_ITEMS} ürün olabilir.`);

  const gorulen = new Set<string>();
  const items = ham.map((satir: Record<string, unknown>, i: number) => {
    const n = i + 1;
    const productId = requireUuid(satir?.productId, `${n}. satırın ürünü`);
    if (gorulen.has(productId)) throw new ValidationError("Aynı ürün iki satırda olamaz; adetleri birleştirin.");
    gorulen.add(productId);
    const quantity = Number(satir?.quantity);
    if (!isPositiveInteger(quantity, MAX_QUANTITY)) {
      throw new ValidationError(`${n}. satırın adedi 1 ile ${MAX_QUANTITY} arasında bir tam sayı olmalı.`);
    }
    const unitCostCents = Money.fromAmount(satir?.unitCost as string | number, `${n}. satırın alış fiyatı`).cents;
    return Object.freeze({ productId, quantity, unitCostCents });
  });

  const totalCostCents = Money.sum(items.map((k) => Money.fromCents(k.unitCostCents).multiply(k.quantity))).cents;

  return Object.freeze({
    supplierId,
    invoiceNumber: optionalText(d.invoiceNumber, "Fatura numarası", 50),
    invoiceDate: faturaTarihi(d.invoiceDate, now),
    note: optionalText(d.note, "Not", 500),
    items,
    totalCostCents
  });
}

export const formatReceiptNumber = (year: number, sequence: number | string): string =>
  `MK-${year}-${String(sequence).padStart(6, "0")}`;

const MK = /^MK-\d{4}-\d{6}$/;

/** Kabul referansı: kimlik (UUID) ya da MK-2026-001000. */
export function receiptReference(value: unknown): { id: string | null; number: string | null } {
  const s = typeof value === "string" ? value.trim().toUpperCase() : "";
  if (MK.test(s)) return { id: null, number: s };
  return { id: requireUuid(String(value ?? "").toLowerCase(), "Mal kabul numarası"), number: null };
}
