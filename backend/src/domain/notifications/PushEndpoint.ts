"use strict";

import { ValidationError } from "../shared/errors";

/**
 * Tarayıcıların bildirim servisleri (Chrome/Edge/Android, Firefox, Safari, Windows).
 *
 * Adres kullanıcıdan geliyor ve sunucu ona istek atıyor; liste olmasaydı biri
 * iç ağdaki bir adresi "abonelik" diye kaydedip sunucuya çağırtabilirdi.
 */
const SERVISLER = [
  /^fcm\.googleapis\.com$/,
  /^([a-z0-9-]+\.)*push\.services\.mozilla\.com$/,
  /^([a-z0-9-]+\.)*push\.apple\.com$/,
  /^([a-z0-9-]+\.)*notify\.windows\.com$/
];

export interface PushKeys {
  readonly endpoint: string;
  readonly p256dh: string;
  readonly auth: string;
}

export function isPushEndpoint(adres: unknown): adres is string {
  if (typeof adres !== "string" || adres.length > 1000) return false;
  const parca = /^https:\/\/([a-z0-9.-]+)\/[\x21-\x7e]*$/.exec(adres);
  return parca !== null && SERVISLER.some((s) => s.test(parca[1]));
}

/** Tarayıcının PushSubscription.toJSON() çıktısını doğrular. */
export function requirePushSubscription(girdi: unknown): PushKeys {
  const s = (girdi ?? {}) as { endpoint?: unknown; keys?: { p256dh?: unknown; auth?: unknown } };
  const p256dh = s.keys?.p256dh;
  const auth = s.keys?.auth;
  if (!isPushEndpoint(s.endpoint)) throw new ValidationError("Bu tarayıcının bildirim servisi desteklenmiyor.");
  // 65 baytlık açık anahtar ve 16 baytlık sır, base64url.
  if (typeof p256dh !== "string" || !/^B[A-Za-z0-9_-]{86}$/.test(p256dh) || typeof auth !== "string" || !/^[A-Za-z0-9_-]{22}$/.test(auth)) {
    throw new ValidationError("Bildirim aboneliği geçersiz.");
  }
  return { endpoint: s.endpoint, p256dh, auth };
}
