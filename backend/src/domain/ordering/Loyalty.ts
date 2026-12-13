"use strict";

/** 1 puan = 0,50 TL. Kazanma oranı (10 TL = 1 puan) migration 041'de; geri dönüş %5. */
export const POINT_VALUE_CENTS = 50;
/** Bir siparişin en çok bu yüzdesi puanla ödenebilir (kupon sonrası tutar üzerinden). */
export const MAX_REDEEM_PERCENT = 50;

/**
 * Bir iadeyi nakit ve puan kısmına böler.
 *
 * `grossCents` satışın geri alınan tutarıdır (puan düşülmeden). Puan payı kümülatif
 * hesaplanır: parça parça iadelerin toplamı, yuvarlamada kayıp vermeden puan
 * indiriminin tamamına eşit olur. Nakit kısım en az 1 kuruştur (iade kaydı sıfır olamaz).
 */
export function splitRefund(
  grossCents: number,
  alreadyRefundedGrossCents: number,
  packageNetCents: number,
  loyaltyDiscountCents: number
): { cashCents: number; pointsCents: number } {
  const pay = (brut: number) =>
    packageNetCents > 0 ? Math.floor((loyaltyDiscountCents * Math.min(brut, packageNetCents)) / packageNetCents) : 0;
  const pointsCents = Math.max(
    0,
    Math.min(grossCents - 1, pay(alreadyRefundedGrossCents + grossCents) - pay(alreadyRefundedGrossCents))
  );
  return { cashCents: grossCents - pointsCents, pointsCents };
}

/** Sipariş tutarına ve bakiyeye göre kullanılabilecek en çok puan. */
export function maxRedeemablePoints(totalCents: number, balance = Number.POSITIVE_INFINITY): number {
  const tavan = Math.floor((totalCents * MAX_REDEEM_PERCENT) / 100 / POINT_VALUE_CENTS);
  return Math.max(0, Math.min(tavan, balance));
}
