"use strict";

import crypto from "node:crypto";
import type { Totp } from "../../application/shared/contracts";

const ALFABE = "ABCDEFGHIJKLMNOPQRSTUVWXYZ234567";
const ADIM_SN = 30;
const HANE = 6;
/** Saat farkı payı: bir önceki ve bir sonraki 30 saniye de geçerli. */
const PENCERE = 1;

function base32(veri: Buffer): string {
  let bitler = "";
  for (const b of veri) bitler += b.toString(2).padStart(8, "0");
  let sonuc = "";
  for (let i = 0; i < bitler.length; i += 5) sonuc += ALFABE[parseInt(bitler.slice(i, i + 5).padEnd(5, "0"), 2)];
  return sonuc;
}

function base32Coz(metin: string): Buffer {
  let bitler = "";
  for (const h of metin) {
    const i = ALFABE.indexOf(h);
    if (i < 0) throw new Error("TOTP sırrı geçersiz.");
    bitler += i.toString(2).padStart(5, "0");
  }
  const baytlar = bitler.match(/.{8}/g) ?? [];
  return Buffer.from(baytlar.map((b) => parseInt(b, 2)));
}

/** RFC 6238 (HMAC-SHA1, 30 sn, 6 hane): yaygın doğrulama uygulamalarının ortak biçimi. */
export class TotpService implements Totp {
  /** 160 bit: RFC 4226'nın önerdiği uzunluk. */
  generateSecret(): string {
    return base32(crypto.randomBytes(20));
  }

  uri(secret: string, account: string): string {
    const etiket = encodeURIComponent(`Donanex:${account}`);
    return `otpauth://totp/${etiket}?secret=${secret}&issuer=Donanex&algorithm=SHA1&digits=${HANE}&period=${ADIM_SN}`;
  }

  codeAt(secret: string, step: number): string {
    const sayac = Buffer.alloc(8);
    sayac.writeBigUInt64BE(BigInt(step));
    const ozet = crypto.createHmac("sha1", base32Coz(secret)).update(sayac).digest();
    const kayma = ozet[ozet.length - 1] & 0x0f;
    return String((ozet.readUInt32BE(kayma) & 0x7fffffff) % 10 ** HANE).padStart(HANE, "0");
  }

  matchStep(secret: string, code: string, now: Date): number | null {
    if (!/^\d{6}$/.test(code)) return null;
    const simdi = Math.floor(now.getTime() / 1000 / ADIM_SN);
    let bulunan: number | null = null;
    for (let adim = simdi - PENCERE; adim <= simdi + PENCERE; adim++) {
      if (crypto.timingSafeEqual(Buffer.from(this.codeAt(secret, adim)), Buffer.from(code))) bulunan = adim;
    }
    return bulunan;
  }
}
