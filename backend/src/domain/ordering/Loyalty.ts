"use strict";

/** 1 puan = 0,50 TL. Kazanma oranı (10 TL = 1 puan) migration 041'de; geri dönüş %5. */
export const POINT_VALUE_CENTS = 50;
/** Bir siparişin en çok bu yüzdesi puanla ödenebilir (kupon sonrası tutar üzerinden). */
export const MAX_REDEEM_PERCENT = 50;

/** Sipariş tutarına ve bakiyeye göre kullanılabilecek en çok puan. */
export function maxRedeemablePoints(totalCents: number, balance = Number.POSITIVE_INFINITY): number {
  const tavan = Math.floor((totalCents * MAX_REDEEM_PERCENT) / 100 / POINT_VALUE_CENTS);
  return Math.max(0, Math.min(tavan, balance));
}
