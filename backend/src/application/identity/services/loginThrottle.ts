"use strict";

import type { Cache, Clock } from "../../shared/contracts";

/**
 * Hesap başına giriş denemesi sınırı.
 *
 * IP sınırı dağıtık denemeyi durdurmaz: her istek başka adresten gelebilir.
 * Burada sayaç e-postanın özetine bağlıdır ve hesap KİLİTLENMEZ; yalnızca
 * denemeler arasına giderek uzayan bir bekleme girer. Kayıtlı olmayan adres de
 * aynı davranır, sınır hesabın varlığını ele vermez.
 *
 * Deneme parola doğrulanmadan ÖNCE sayılır: eşzamanlı istekler sınırı aşamaz.
 * Doğru parola sayacı siler. Önbellek erişilemezse sınır uygulanmaz (IP sınırı
 * yine durur).
 */
const SERBEST_DENEME = 5;
const ILK_BEKLEME_SN = 30;
const EN_UZUN_BEKLEME_SN = 15 * 60;
const SAYAC_OMRU_SN = 60 * 60;

const sayac = (anahtar: string) => `login:fail:${anahtar}`;
const bekleme = (anahtar: string) => `login:wait:${anahtar}`;

/** 0: deneme yapılabilir. Aksi halde beklenmesi gereken saniye. */
export async function acquireSignInAttempt(cache: Cache, clock: Clock, anahtar: string): Promise<number> {
  const simdi = clock.now().getTime();
  const bitis = await cache.get<number>(bekleme(anahtar));
  if (bitis && bitis > simdi) return Math.ceil((bitis - simdi) / 1000);

  const sira = await cache.increment(sayac(anahtar), SAYAC_OMRU_SN);
  if (sira <= SERBEST_DENEME) return 0;

  const sure = Math.min(EN_UZUN_BEKLEME_SN, ILK_BEKLEME_SN * 2 ** (sira - SERBEST_DENEME - 1));
  // add atomik: aynı anda gelenlerden yalnızca biri deneme hakkını alır.
  return (await cache.add(bekleme(anahtar), simdi + sure * 1000, sure)) ? 0 : sure;
}

export async function clearSignInAttempts(cache: Cache, anahtar: string): Promise<void> {
  await cache.delete(sayac(anahtar));
  await cache.delete(bekleme(anahtar));
}

/*
 * E-posta kodu için hesap başına sınır.
 *
 * Her girişte yeni 5 deneme açılıyor; parolayı bilen biri girişi tekrarlayarak
 * kodu sınırsız deneyebilirdi. Sayaç kullanıcıya bağlı; doğru kod ve parola
 * sıfırlama siler. Kurtarma kodu, passkey ve güvenilen cihaz etkilenmez.
 */
export const KOD_DENEME_SINIRI = 15;
export const KOD_BEKLEME_SN = 60 * 60;

const kodSayaci = (userId: string) => `login:code:${userId}`;

/** false: bu hesapta kod denemesi hakkı kalmadı. */
export async function acquireCodeAttempt(cache: Cache, userId: string): Promise<boolean> {
  return (await cache.increment(kodSayaci(userId), KOD_BEKLEME_SN)) <= KOD_DENEME_SINIRI;
}

export async function clearCodeAttempts(cache: Cache, userId: string): Promise<void> {
  await cache.delete(kodSayaci(userId));
}
