"use strict";

/**
 * Hesap kurtarma kodları: 8 karakter, "ABCD-EFGH" biçiminde gösterilir.
 *
 * Alfabe karışan harfleri içermiyor (0/O, 1/I/L): kağıttan okunup yazılıyor.
 * 31 harfli alfabeden 8 karakter ≈ 39,6 bit; tek kullanımlık, parolanın
 * ARDINDAN soruluyor ve deneme sayısı sınırlı (giriş isteği başına 5).
 */
export const RECOVERY_CODE_COUNT = 10;
export const RECOVERY_CODE_LENGTH = 8;
const ALFABE = "ABCDEFGHJKMNPQRSTUVWXYZ23456789";

/** Yazılan kodu karşılaştırılabilir hâle getirir: boşluk/tire atılır, büyük harf. */
export function normalizeRecoveryCode(girdi: unknown): string | null {
  if (typeof girdi !== "string") return null;
  const temiz = girdi.replace(/[\s-]+/g, "").toUpperCase();
  if (temiz.length !== RECOVERY_CODE_LENGTH) return null;
  for (const harf of temiz) if (!ALFABE.includes(harf)) return null;
  return temiz;
}

/** Güvenli rastgele onaltılık dizgiden (en az 16 karakter) bir kod üretir. */
export function recoveryCodeFromHex(hex: string): string {
  let kod = "";
  for (let i = 0; i < RECOVERY_CODE_LENGTH; i++) {
    // İki onaltılık hane = 0..255; 31'e bölümden kalan hafif eğilimli ama
    // 8 bağımsız karakterde ihmal edilebilir (≈ %0,4 sapma).
    const sayi = parseInt(hex.slice(i * 2, i * 2 + 2), 16);
    kod += ALFABE[sayi % ALFABE.length];
  }
  return kod;
}

/** Gösterim biçimi: "ABCD-EFGH". */
export const formatRecoveryCode = (kod: string): string => `${kod.slice(0, 4)}-${kod.slice(4)}`;
