"use strict";

import { ValidationError } from "../shared/errors";
import { requireUuid } from "../shared/guards";
import { Money } from "../shared/Money";

/** Tek seferde en fazla kaç ürünün fiyatı değişir. */
export const MAX_BULK_PRICE = 200;
export const MIN_PERCENT = -90;
export const MAX_PERCENT = 200;

export interface BulkPriceInput {
  readonly productIds: readonly string[];
  /** Yüzdenin yüzde biri (12,5 → 1250): hesap tam sayıyla yapılır. */
  readonly percentBps: number;
}

export function validateBulkPrice(input: { productIds?: unknown; percent?: unknown }): BulkPriceInput {
  const ham = Array.isArray(input.productIds) ? input.productIds : [];
  if (!ham.length) throw new ValidationError("En az bir ürün seçin.");
  if (ham.length > MAX_BULK_PRICE) throw new ValidationError(`Tek seferde en fazla ${MAX_BULK_PRICE} ürünün fiyatı değiştirilebilir.`);
  const productIds = [...new Set(ham.map((id) => requireUuid(id, "Ürün numarası")))];

  const metin = typeof input.percent === "number" || typeof input.percent === "string" ? String(input.percent).trim().replace(",", ".") : "";
  if (!/^[+-]?\d{1,3}(\.\d{1,2})?$/.test(metin)) throw new ValidationError("Oran, en fazla iki ondalıklı bir sayı olmalı (örnek: -10 ya da 12,5).");
  const percentBps = Math.round(Number(metin) * 100);
  if (percentBps === 0) throw new ValidationError("Oran sıfır olamaz.");
  if (percentBps < MIN_PERCENT * 100 || percentBps > MAX_PERCENT * 100) {
    throw new ValidationError(`Oran %${MIN_PERCENT} ile %${MAX_PERCENT} arasında olmalı.`);
  }
  return Object.freeze({ productIds, percentBps });
}

/** Yeni fiyat, en yakın kuruşa yuvarlanır. Satılabilir bir ürün indirimle bedavaya düşmez. */
export function applyPercent(price: Money, percentBps: number): Money {
  const cents = Math.round((price.cents * (10_000 + percentBps)) / 10_000);
  return Money.fromCents(price.cents > 0 ? Math.max(1, cents) : 0);
}
