"use strict";

import { ConflictError } from "../shared/errors";

/**
 * Sağlayıcıya iade: tutar, iadenin ilgili olduğu kalemlerin sağlayıcı işlem
 * numaralarına dağıtılır (iyzico kalem bazında iade alır; bir kaleme
 * ödenenden fazlası iade edilemez).
 *
 * `candidates`: hedef kalemler, sırayla; `remainingCents` = o işleme ödenen
 * eksi daha önce gönderilmiş/başarılı iadeler. Yer yetmezse hata: tutar
 * sessizce eksik iade edilmez, insan incelemesine düşer.
 */
export interface RefundCandidate {
  readonly providerTransactionId: string;
  readonly remainingCents: number;
}

export interface RefundPart {
  readonly providerTransactionId: string;
  readonly priceCents: number;
}

export function allocateRefund(amountCents: number, candidates: readonly RefundCandidate[]): RefundPart[] {
  if (!Number.isSafeInteger(amountCents) || amountCents <= 0) throw new ConflictError("İade tutarı geçersiz.");
  const parcalar: RefundPart[] = [];
  let kalan = amountCents;
  for (const c of candidates) {
    if (kalan === 0) break;
    const pay = Math.min(kalan, Math.max(0, c.remainingCents));
    if (pay > 0) {
      parcalar.push({ providerTransactionId: c.providerTransactionId, priceCents: pay });
      kalan -= pay;
    }
  }
  if (kalan > 0) {
    throw new ConflictError(`İade tutarı sağlayıcıdaki kalemlerin kalanını ${kalan} kuruş aşıyor.`, { reason: "refund_exceeds_capacity" });
  }
  return parcalar;
}
