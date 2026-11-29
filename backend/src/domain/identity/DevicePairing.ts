"use strict";

/**
 * QR ile cihaz eşleştirme kuralları.
 *
 *   pending ──(girişli cihaz, doğru sayı)──▶ approved ──(yeni cihaz sorar)──▶ completed
 *      └──(ret ya da 3 yanlış sayı)──▶ denied
 *
 * QR TEK BAŞINA kimlik doğrulamaz: girişli bir hesabın açık onayı ve yeni
 * cihazdaki sayının o cihazda yazılması gerekir. Sayı eşleşmesi, kullanıcının
 * başkasının ekranındaki (saldırganın gönderdiği) QR'ı farkında olmadan
 * onaylamasını zorlaştırır. Onaylanan oturum, QR'ı okutana değil isteği açan
 * cihaza verilir (ayrı sorgulama belirteci).
 */
export const PAIRING_TTL_MS = 2 * 60 * 1000;
export const PAIRING_MAX_ATTEMPTS = 3;

export const PairingStatus = {
  PENDING: "pending",
  APPROVED: "approved",
  DENIED: "denied",
  COMPLETED: "completed"
} as const;
export type PairingStatusKind = (typeof PairingStatus)[keyof typeof PairingStatus];

/** 2 haneli eşleşme sayısı ("07" gibi baştaki sıfır korunur). */
export function normalizePairingCode(girdi: unknown): string | null {
  if (typeof girdi !== "string" && typeof girdi !== "number") return null;
  const temiz = String(girdi).replace(/\s+/g, "");
  return /^\d{2}$/.test(temiz) ? temiz : null;
}

export const isPairingExpired = (expiresAt: Date | string, now: Date): boolean =>
  new Date(expiresAt).getTime() <= now.getTime();
