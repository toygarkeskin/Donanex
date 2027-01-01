"use strict";

import crypto from "node:crypto";
import type { Totp } from "../../application/shared/contracts";

/**
 * Zamana dayalı tek kullanımlık kod (RFC 6238): 30 saniyelik adım, 6 hane,
 * HMAC-SHA1. Doğrulama uygulamalarının hepsinin desteklediği tek birleşim bu;
 * SHA-1'in çakışma zayıflığı HMAC kullanımını etkilemez.
 */
const ADIM_SN = 30;
const HANE = 6;
/** Saat kayması: bir önceki ve bir sonraki adım da kabul edilir. */
const PENCERE = 1;
const ALFABE = "ABCDEFGHIJKLMNOPQRSTUVWXYZ234567";

function base32(veri: Buffer): string {
  let bitler = "";
  for (const b of veri) bitler += b.toString(2).padStart(8, "0");
  return (bitler.match(/.{5}/g) ?? []).map((b) => ALFABE[parseInt(b, 2)]).join("");
}

function base32Coz(metin: string): Buffer {
  let bitler = "";
  for (const h of metin) bitler += ALFABE.indexOf(h).toString(2).padStart(5, "0");
  return Buffer.from((bitler.match(/.{8}/g) ?? []).map((b) => parseInt(b, 2)));
}

export class TotpService implements Totp {
  /** 160 bit: RFC 4226'nın HMAC-SHA1 için önerdiği uzunluk; base32'de tam 32 harf. */
  generateSecret(): string {
    return base32(crypto.randomBytes(20));
  }

  keyUri(secret: string, account: string): string {
    return `otpauth://totp/Donanex:${encodeURIComponent(account)}?secret=${secret}&issuer=Donanex&algorithm=SHA1&digits=${HANE}&period=${ADIM_SN}`;
  }

  codeAt(secret: string, step: number): string {
    const sayac = Buffer.alloc(8);
    sayac.writeBigUInt64BE(BigInt(step));
    const ozet = crypto.createHmac("sha1", base32Coz(secret)).update(sayac).digest();
    const konum = ozet[ozet.length - 1] & 0x0f;
    return String((ozet.readUInt32BE(konum) & 0x7fffffff) % 10 ** HANE).padStart(HANE, "0");
  }

  matchStep(secret: string, code: string, now: Date): number | null {
    if (!/^\d{6}$/.test(code)) return null;
    const simdi = Math.floor(now.getTime() / 1000 / ADIM_SN);
    let bulunan: number | null = null;
    // Eşleşince durulmuyor: yanıt süresi hangi adımın tuttuğunu söylemesin.
    for (let adim = simdi - PENCERE; adim <= simdi + PENCERE; adim++) {
      if (crypto.timingSafeEqual(Buffer.from(this.codeAt(secret, adim)), Buffer.from(code))) bulunan = adim;
    }
    return bulunan;
  }
}
