"use strict";

/**
 * Favori bildirimi kuralları.
 *
 * Fiyat, kişinin EN SON BİLDİĞİ fiyata göre karşılaştırılır (favoriye eklediği ya da son bildirilen).
 * Bilinen fiyat yalnız bildirimle aşağı iner: mağaza önce fiyatı yükseltip sonra eski fiyata
 * döndürerek "indirim" bildirimi üretemez. Küçük oynamalar ve aynı ürün için sık bildirim elenir.
 */
export const MIN_DROP_PERCENT = 5;
export const ALERT_COOLDOWN_HOURS = 24;

export interface FavoriteState {
  readonly knownPriceCents: number;
  readonly priceCents: number;
  readonly knownInStock: boolean;
  readonly inStock: boolean;
}

export type FavoriteAlertReason = "price_drop" | "back_in_stock";

/** Bildirilecek değişiklik; yoksa null. Stokta olmayan ürünün ucuzlaması bildirilmez. */
export function favoriteAlertReason(state: FavoriteState): FavoriteAlertReason | null {
  if (!state.inStock) return null;
  if (state.priceCents * 100 <= state.knownPriceCents * (100 - MIN_DROP_PERCENT)) return "price_drop";
  return state.knownInStock ? null : "back_in_stock";
}
