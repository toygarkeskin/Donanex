"use strict";

import { ValidationError } from "../../../domain/shared/errors";

/**
 * Passkey törenlerinin ortak kuralları.
 *
 * ORIGIN ve RP ID: tören isteği tarayıcının Origin başlığıyla geliyor; o
 * adres sitenin kendi adreslerinden (PUBLIC_URL ve geliştirmedeki yerel
 * adresler) biri değilse tören hiç başlatılmıyor. RP ID o adresin alan adı:
 * passkey yalnızca kaydedildiği alan adında geçer (tarayıcı da bunu zorlar).
 *
 * Tören durumu (challenge, origin, RP ID) önbellekte TEK KULLANIMLIK ve
 * kısa ömürlü duruyor; doğrulamada atomik olarak alınıp siliniyor.
 */
export interface PasskeyTorenDurumu {
  readonly challenge: string;
  readonly origin: string;
  readonly rpId: string;
}

export function torenAdresi(origin: unknown, izinli: readonly string[]): { origin: string; rpId: string } {
  if (typeof origin !== "string" || !izinli.includes(origin)) {
    throw new ValidationError("Passkey yalnızca Donanex sitesinin kendi adresinden kullanılabilir.");
  }
  return { origin, rpId: new URL(origin).hostname };
}

export const kayitAnahtari = (userId: string) => `passkey:kayit:${userId}`;
export const girisAnahtari = (torenId: string) => `passkey:giris:${torenId}`;

/** Passkey adı: kullanıcının cihazı tanıması için ("iPhone", "İş bilgisayarı"). */
export function passkeyAdi(ad: unknown, varsayilan: string): string {
  if (ad === undefined || ad === null || (typeof ad === "string" && !ad.trim())) return varsayilan;
  if (typeof ad !== "string") throw new ValidationError("Passkey adı geçersiz.");
  const temiz = ad.trim().replace(/\s+/g, " ");
  if (temiz.length > 60) throw new ValidationError("Passkey adı en fazla 60 karakter olabilir.");
  return temiz;
}

/** Tarayıcı bilgisinden okunur bir varsayılan ad ("Windows · Chrome"). Kişisel veri değil. */
export function varsayilanAd(userAgent: unknown): string {
  const ua = typeof userAgent === "string" ? userAgent : "";
  const sistem = /iPhone|iPad/.test(ua)
    ? "iPhone/iPad"
    : /Android/.test(ua)
      ? "Android"
      : /Mac OS X/.test(ua)
        ? "Mac"
        : /Windows/.test(ua)
          ? "Windows"
          : /Linux/.test(ua)
            ? "Linux"
            : "Cihaz";
  const tarayici = /Edg\//.test(ua)
    ? "Edge"
    : /Chrome\//.test(ua)
      ? "Chrome"
      : /Firefox\//.test(ua)
        ? "Firefox"
        : /Safari\//.test(ua)
          ? "Safari"
          : "";
  return tarayici ? `${sistem} · ${tarayici}` : sistem;
}
