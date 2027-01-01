"use strict";

import crypto from "node:crypto";
import type { PushSender, PushSubscriptionRecord } from "../../application/shared/contracts";

const coz = (s: string) => Buffer.from(s, "base64url");
const hkdf = (ikm: Buffer, salt: Buffer, info: Buffer, n: number) => Buffer.from(crypto.hkdfSync("sha256", ikm, salt, info, n));

/** RFC 8291 + RFC 8188 (aes128gcm): içeriği yalnızca alıcı tarayıcı açabilir, aradaki servis okuyamaz. */
export function encryptPush(
  metin: string,
  { p256dh, auth }: Pick<PushSubscriptionRecord, "p256dh" | "auth">,
  sabit?: { privateKey: Buffer; salt: Buffer }
): Buffer {
  const alici = coz(p256dh);
  const ecdh = crypto.createECDH("prime256v1");
  if (sabit) ecdh.setPrivateKey(sabit.privateKey);
  else ecdh.generateKeys();
  const gonderen = ecdh.getPublicKey();
  const salt = sabit?.salt ?? crypto.randomBytes(16);

  const ikm = hkdf(ecdh.computeSecret(alici), coz(auth), Buffer.concat([Buffer.from("WebPush: info\0"), alici, gonderen]), 32);
  const cek = hkdf(ikm, salt, Buffer.from("Content-Encoding: aes128gcm\0"), 16);
  const nonce = hkdf(ikm, salt, Buffer.from("Content-Encoding: nonce\0"), 12);
  const c = crypto.createCipheriv("aes-128-gcm", cek, nonce);
  // 0x02: son (ve tek) kaydın dolgu işareti.
  const govde = Buffer.concat([c.update(metin, "utf8"), c.update(Buffer.from([2])), c.final(), c.getAuthTag()]);
  const kayitBoyu = Buffer.alloc(4);
  kayitBoyu.writeUInt32BE(4096);
  return Buffer.concat([salt, kayitBoyu, Buffer.from([gonderen.length]), gonderen, govde]);
}

export interface VapidKeys {
  readonly publicKey: string;
  readonly privateKey: string;
  /** Servisin ulaşabileceği adres: https:// ya da mailto:. */
  readonly subject: string;
}

function imzaAnahtari({ publicKey, privateKey }: VapidKeys): crypto.KeyObject {
  const nokta = coz(publicKey);
  if (nokta.length !== 65 || nokta[0] !== 4 || coz(privateKey).length !== 32) throw new Error("VAPID anahtarlarının biçimi geçersiz.");
  const ecdh = crypto.createECDH("prime256v1");
  ecdh.setPrivateKey(coz(privateKey));
  if (!ecdh.getPublicKey().equals(nokta)) throw new Error("VAPID_PUBLIC_KEY ile VAPID_PRIVATE_KEY birbirine ait değil.");
  return crypto.createPrivateKey({
    format: "jwk",
    key: { kty: "EC", crv: "P-256", d: privateKey, x: nokta.subarray(1, 33).toString("base64url"), y: nokta.subarray(33).toString("base64url") }
  });
}

/** Yapılandırma denetimi: sorun varsa açıklaması, yoksa null. */
export function vapidProblem(keys: VapidKeys): string | null {
  try {
    imzaAnahtari(keys);
    return null;
  } catch (e) {
    return e instanceof Error ? e.message : String(e);
  }
}

/** VAPID (RFC 8292): bildirimi bizim gönderdiğimizi servise kanıtlayan kısa ömürlü imza. */
export function vapidHeader(endpoint: string, keys: VapidKeys, now: Date): string {
  const parca = (o: object) => Buffer.from(JSON.stringify(o)).toString("base64url");
  const govde = `${parca({ typ: "JWT", alg: "ES256" })}.${parca({
    aud: new URL(endpoint).origin,
    exp: Math.floor(now.getTime() / 1000) + 12 * 3600,
    sub: keys.subject
  })}`;
  const imza = crypto.sign("sha256", Buffer.from(govde), { key: imzaAnahtari(keys), dsaEncoding: "ieee-p1363" });
  return `vapid t=${govde}.${imza.toString("base64url")}, k=${keys.publicKey}`;
}

/** Anahtar yoksa kapalıdır: publicKey null döner, arayüz seçeneği göstermez. */
export class WebPushSender implements PushSender {
  readonly publicKey: string | null;
  private readonly keys: VapidKeys | null;
  private readonly istek: typeof fetch;

  constructor(keys: VapidKeys | null, istek: typeof fetch = fetch) {
    this.keys = keys;
    this.publicKey = keys?.publicKey ?? null;
    this.istek = istek;
  }

  async send(abone: PushSubscriptionRecord, payload: string): Promise<"sent" | "gone"> {
    if (!this.keys) throw new Error("Web Push yapılandırılmamış.");
    const yanit = await this.istek(abone.endpoint, {
      method: "POST",
      // Yönlendirme izlenmez: izinli servis listesi yalnızca ilk adresi denetledi.
      redirect: "error",
      signal: AbortSignal.timeout(10_000),
      headers: {
        Authorization: vapidHeader(abone.endpoint, this.keys, new Date()),
        "Content-Encoding": "aes128gcm",
        "Content-Type": "application/octet-stream",
        TTL: "86400"
      },
      body: new Uint8Array(encryptPush(payload, abone))
    });
    await yanit.body?.cancel();
    if (yanit.status === 404 || yanit.status === 410) return "gone";
    if (!yanit.ok) throw new Error(`Bildirim servisi ${yanit.status} döndü.`);
    return "sent";
  }
}
