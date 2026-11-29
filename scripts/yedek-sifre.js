"use strict";

/**
 * Yedek dosyası şifreleme: AES-256-GCM (Node'un yerleşik crypto modülü).
 *
 * Biçim:  "DNXYEDEK1" (9 bayt) | IV (12) | GCM etiketi (16) | şifreli gövde
 * Başlık ek doğrulanmış veri (AAD) olarak da bağlı: başlıkla oynanırsa çözülmez.
 *
 * Anahtar (32 bayt, base64) şu sırayla aranır:
 *   1. YEDEK_ANAHTARI ortam değişkeni,
 *   2. YEDEK_ANAHTAR_DOSYASI ortam değişkeninin gösterdiği dosya,
 *   3. ~/.donanex/yedek-anahtari (ilk yedekte yoksa üretilir, yalnızca sahibi okur).
 *
 * Anahtar yedeklerin YANINDA durmamalı: yedekler başka diske/sunucuya
 * kopyalanırken anahtar ayrı bir yerde (parola yöneticisi, gizli kasa) saklanmalı.
 * Anahtarı kaybeden, şifreli yedeği açamaz.
 */

const crypto = require("node:crypto");
const fs = require("node:fs");
const os = require("node:os");
const path = require("node:path");

const BASLIK = Buffer.from("DNXYEDEK1", "ascii");

function anahtarDosyasi() {
  return process.env.YEDEK_ANAHTAR_DOSYASI || path.join(os.homedir(), ".donanex", "yedek-anahtari");
}

function coz64(metin, kaynak) {
  const anahtar = Buffer.from(String(metin).trim(), "base64");
  if (anahtar.length !== 32) throw new Error(`${kaynak}: anahtar 32 bayt (base64) olmalı.`);
  return anahtar;
}

/** Anahtarı bulur; `olustur` ise ve hiç yoksa yenisini üretip dosyaya yazar. */
function anahtarAl({ olustur = false } = {}) {
  if (process.env.YEDEK_ANAHTARI) return { anahtar: coz64(process.env.YEDEK_ANAHTARI, "YEDEK_ANAHTARI"), yeni: false };
  const dosya = anahtarDosyasi();
  // Önce "var mı" diye bakıp sonra okumak yerine doğrudan okunuyor: arada dosya değişemez.
  const oku = () => ({ anahtar: coz64(fs.readFileSync(dosya, "utf8"), dosya), yeni: false, dosya });
  try {
    return oku();
  } catch (e) {
    if (e.code !== "ENOENT") throw e;
  }
  if (!olustur) throw new Error(`Yedek anahtarı bulunamadı (${dosya}). YEDEK_ANAHTARI ya da YEDEK_ANAHTAR_DOSYASI verin.`);
  const anahtar = crypto.randomBytes(32);
  fs.mkdirSync(path.dirname(dosya), { recursive: true });
  try {
    // "wx": yalnızca dosya YOKSA yaz; aynı anda iki yedek alınırsa ikincisi var olanı ezmez, onu okur.
    fs.writeFileSync(dosya, anahtar.toString("base64") + "\n", { mode: 0o600, flag: "wx" });
  } catch (e) {
    if (e.code === "EEXIST") return oku();
    throw e;
  }
  return { anahtar, yeni: true, dosya };
}

function sifreliMi(veri) {
  return veri.length > BASLIK.length && veri.subarray(0, BASLIK.length).equals(BASLIK);
}

function sifrele(veri, anahtar) {
  const iv = crypto.randomBytes(12);
  const c = crypto.createCipheriv("aes-256-gcm", anahtar, iv);
  c.setAAD(BASLIK);
  const govde = Buffer.concat([c.update(veri), c.final()]);
  return Buffer.concat([BASLIK, iv, c.getAuthTag(), govde]);
}

/** Şifreli değilse olduğu gibi döner (eski, şifresiz yedekler okunabilsin). */
function coz(veri, anahtar) {
  if (!sifreliMi(veri)) return veri;
  const iv = veri.subarray(BASLIK.length, BASLIK.length + 12);
  const etiket = veri.subarray(BASLIK.length + 12, BASLIK.length + 28);
  const d = crypto.createDecipheriv("aes-256-gcm", anahtar, iv);
  d.setAAD(BASLIK);
  d.setAuthTag(etiket);
  return Buffer.concat([d.update(veri.subarray(BASLIK.length + 28)), d.final()]);
}

module.exports = { anahtarAl, anahtarDosyasi, sifrele, coz, sifreliMi };
