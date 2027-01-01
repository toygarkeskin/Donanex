"use strict";

import crypto from "node:crypto";

/**
 * Alan düzeyinde şifreleme: AES-256-GCM (Node'un yerleşik crypto modülü;
 * algoritma kendimiz yazılmıyor).
 *
 * Saklama biçimi:  enc:<sürüm>:<iv>.<etiket>.<şifreli metin>   (base64url)
 *
 * - IV her şifrelemede 12 rastgele bayt: aynı telefon iki kez aynı çıktıyı vermez.
 * - GCM etiketi bütünlüğü korur: veritabanında oynanan değer çözülmez, hata verir.
 * - AAD (ek doğrulanmış veri) tablo.sütun adı: bir sütunun şifreli değerini
 *   başka sütuna kopyalamak çözülemez hâle getirir.
 * - Anahtarlar sürümlü: listenin İLK anahtarı yeni yazımlarda kullanılır,
 *   diğerleri yalnızca eski değerleri okumak için durur. Yenileme: yeni anahtarı
 *   başa ekle, uygulamayı yeniden başlat (açılışta eski değerler yeniden
 *   şifrelenir), bir sonraki sürümde eski anahtarı listeden çıkar.
 * - "enc:" ile başlamayan değer (şifreleme öncesinden kalan düz veri) olduğu
 *   gibi döner; açılıştaki yeniden şifreleme onları da şifreler.
 *
 * Anahtarlar veriden AYRI tutulur (ortam değişkeni / gizli yönetim servisi);
 * veritabanında anahtar yoktur. KMS/HSM'e geçişte yalnızca anahtarın nereden
 * okunduğu değişir (bkz. docs/security/encryption.md).
 */
export interface FieldKey {
  readonly version: string;
  readonly key: Buffer;
}

const ONEK = "enc:";
const SURUM = /^[a-z0-9]{1,8}$/;

const b64 = (b: Buffer) => b.toString("base64url");

/** Karşılaştırılabilir numara: son 10 hane ("+90 555…", "0555…" ve "555…" aynı). Kısaysa null. */
export function phoneDigits(metin: string): string | null {
  const rakamlar = metin.replace(/\D/g, "");
  return rakamlar.length >= 10 ? rakamlar.slice(-10) : null;
}

/** Arama metni bir telefon numarası mı? (Sipariş numarası ya da ad değil.) */
export const looksLikePhone = (metin: string): boolean => /^[\d\s()+.-]+$/.test(metin) && phoneDigits(metin) !== null;

export class FieldCipher {
  private readonly keys: ReadonlyMap<string, Buffer>;
  readonly activeVersion: string;

  constructor(keys: readonly FieldKey[]) {
    if (!keys.length) throw new Error("En az bir şifreleme anahtarı gerekir.");
    for (const k of keys) {
      if (!SURUM.test(k.version)) throw new Error(`Anahtar sürüm adı geçersiz: ${k.version}`);
      if (k.key.length !== 32) throw new Error(`Anahtar ${k.version} 32 bayt (AES-256) olmalı.`);
    }
    this.keys = new Map(keys.map((k) => [k.version, k.key]));
    this.activeVersion = keys[0].version;
  }

  /**
   * "v2:<base64 32 bayt>,v1:<base64 32 bayt>" biçimini okur. Boşsa ve
   * `gelistirmeSirri` verildiyse ondan HKDF ile türetilmiş tek bir "dev"
   * anahtarı kullanılır (yalnızca geliştirme/test; üretimde yapılandırma
   * doğrulaması anahtarı zorunlu tutar).
   */
  static fromSpec(spec: string, gelistirmeSirri?: string): FieldCipher {
    const parcalar = spec
      .split(",")
      .map((s) => s.trim())
      .filter(Boolean);
    if (!parcalar.length) {
      if (!gelistirmeSirri) throw new Error("DATA_ENCRYPTION_KEYS tanımlı değil.");
      const turetilen = Buffer.from(crypto.hkdfSync("sha256", gelistirmeSirri, "donanex", "alan-sifreleme-dev", 32));
      return new FieldCipher([{ version: "dev", key: turetilen }]);
    }
    return new FieldCipher(
      parcalar.map((p) => {
        const ayrac = p.indexOf(":");
        if (ayrac < 1) throw new Error("DATA_ENCRYPTION_KEYS biçimi: v1:<base64 anahtar>[,v0:<base64 anahtar>]");
        return { version: p.slice(0, ayrac), key: Buffer.from(p.slice(ayrac + 1), "base64") };
      })
    );
  }

  isEncrypted(value: unknown): boolean {
    return typeof value === "string" && value.startsWith(ONEK);
  }

  /** Etkin anahtarla şifreli değilse (düz ya da eski sürüm) yeniden yazılmalı. */
  needsRekey(value: unknown): boolean {
    if (value === null || value === undefined || value === "") return false;
    return !(typeof value === "string" && value.startsWith(`${ONEK}${this.activeVersion}:`));
  }

  encrypt(plain: string | null | undefined, aad: string): string | null {
    if (plain === null || plain === undefined || plain === "") return plain ?? null;
    const key = this.keys.get(this.activeVersion)!;
    const iv = crypto.randomBytes(12);
    const c = crypto.createCipheriv("aes-256-gcm", key, iv);
    c.setAAD(Buffer.from(aad, "utf8"));
    const govde = Buffer.concat([c.update(plain, "utf8"), c.final()]);
    return `${ONEK}${this.activeVersion}:${b64(iv)}.${b64(c.getAuthTag())}.${b64(govde)}`;
  }

  decrypt(value: string | null | undefined, aad: string): string | null {
    if (value === null || value === undefined) return null;
    if (!value.startsWith(ONEK)) return value; // şifreleme öncesinden kalan düz değer
    const ikinci = value.indexOf(":", ONEK.length);
    const surum = value.slice(ONEK.length, ikinci);
    const key = this.keys.get(surum);
    if (!key) throw new Error(`Şifreli alan için anahtar bulunamadı (sürüm ${surum}). DATA_ENCRYPTION_KEYS eksik.`);
    const [iv, etiket, govde] = value.slice(ikinci + 1).split(".");
    const d = crypto.createDecipheriv("aes-256-gcm", key, Buffer.from(iv, "base64url"));
    d.setAAD(Buffer.from(aad, "utf8"));
    d.setAuthTag(Buffer.from(etiket, "base64url"));
    return Buffer.concat([d.update(Buffer.from(govde, "base64url")), d.final()]).toString("utf8");
  }

  /**
   * Şifreli telefonda tam eşleşmeyle arama için özet: "<sürüm>:<HMAC>".
   * Anahtar, şifreleme anahtarından HKDF ile AYRI türetilir. Telefon sayılmayan
   * değer "<sürüm>:-" alır: işlenmiş sayılır ama hiçbir aramayla eşleşmez.
   */
  phoneIndex(plain: string | null | undefined, aad: string): string | null {
    if (plain === null || plain === undefined || plain === "") return null;
    const numara = phoneDigits(plain);
    if (!numara) return `${this.activeVersion}:-`;
    const key = Buffer.from(crypto.hkdfSync("sha256", this.keys.get(this.activeVersion)!, "donanex", `kor-indeks:${aad}`, 32));
    return `${this.activeVersion}:${crypto.createHmac("sha256", key).update(numara).digest("hex")}`;
  }

  /** JSON nesne (ör. teslimat adresi) için: { enc: "<şifreli JSON>" }. */
  encryptJson(obj: unknown, aad: string): { enc: string } | null {
    if (obj === null || obj === undefined) return null;
    return { enc: this.encrypt(JSON.stringify(obj), aad) as string };
  }

  decryptJson<T = unknown>(stored: unknown, aad: string): T | null {
    if (stored === null || stored === undefined) return null;
    if (typeof stored === "object" && stored !== null && typeof (stored as { enc?: unknown }).enc === "string") {
      return JSON.parse(this.decrypt((stored as { enc: string }).enc, aad) as string) as T;
    }
    return stored as T; // şifreleme öncesinden kalan düz JSON
  }

  /** Saklanan JSON etkin anahtarla şifreli mi? */
  jsonNeedsRekey(stored: unknown): boolean {
    if (stored === null || stored === undefined) return false;
    const enc = (stored as { enc?: unknown }).enc;
    return !(typeof enc === "string" && enc.startsWith(`${ONEK}${this.activeVersion}:`));
  }
}

/** Şifrelenen alanların AAD adları (tek yerde: yazan ve okuyan aynı adı kullansın). */
export const ALAN = Object.freeze({
  USER_PHONE: "users.phone",
  ADDRESS_FULL_NAME: "user_addresses.full_name",
  ADDRESS_PHONE: "user_addresses.phone",
  ADDRESS_LINE: "user_addresses.line",
  ADDRESS_POSTAL: "user_addresses.postal_code",
  ORDER_PHONE: "orders.contact_phone",
  ORDER_ADDRESS: "orders.shipping_address",
  ORDER_TRACKING_CODE: "orders.tracking_code_enc",
  TOTP_SECRET: "totp_credentials.secret_enc"
});
