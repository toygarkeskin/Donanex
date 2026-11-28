"use strict";

/**
 * Testler için YAZILIM DOĞRULAYICISI (sanal passkey cihazı).
 *
 * Gerçek bir cihazın (Touch ID, Windows Hello…) yaptığını yapıyor: P-256
 * anahtar çifti üretiyor, kayıtta açık anahtarı WebAuthn'ün beklediği
 * biçimde (CBOR + COSE) veriyor, girişte sunucunun challenge'ını ECDSA ile
 * imzalıyor. Sunucu tarafında doğrulamayı GERÇEK kütüphane (@simplewebauthn/
 * server) yapıyor; burada taklit edilen yalnızca cihaz.
 *
 * Sahte cihazın kusurlarını da seçerek üretebiliyor (yanlış origin, imza
 * sayacını geri almak, kullanıcı doğrulaması yapmamak) ki güvenlik
 * kontrolleri gerçekten sınansın.
 */
import crypto from "node:crypto";

/* ---------- en küçük CBOR kodlayıcı (yalnız WebAuthn'ün kullandığı tipler) ---------- */

function bas(major: number, deger: number): Buffer {
  if (deger < 24) return Buffer.from([(major << 5) | deger]);
  if (deger < 0x100) return Buffer.from([(major << 5) | 24, deger]);
  if (deger < 0x10000) {
    const b = Buffer.alloc(3);
    b[0] = (major << 5) | 25;
    b.writeUInt16BE(deger, 1);
    return b;
  }
  const b = Buffer.alloc(5);
  b[0] = (major << 5) | 26;
  b.writeUInt32BE(deger, 1);
  return b;
}

type Cbor = number | string | Buffer | Map<Cbor, Cbor> | { [k: string]: Cbor };

function cbor(deger: Cbor): Buffer {
  if (typeof deger === "number") return deger >= 0 ? bas(0, deger) : bas(1, -1 - deger);
  if (typeof deger === "string") {
    const b = Buffer.from(deger, "utf8");
    return Buffer.concat([bas(3, b.length), b]);
  }
  if (Buffer.isBuffer(deger)) return Buffer.concat([bas(2, deger.length), deger]);
  const girdiler = deger instanceof Map ? [...deger.entries()] : Object.entries(deger);
  return Buffer.concat([bas(5, girdiler.length), ...girdiler.flatMap(([k, v]) => [cbor(k), cbor(v)])]);
}

const b64url = (b: Buffer | Uint8Array) => Buffer.from(b).toString("base64url");
const sha256 = (b: Buffer | string) => crypto.createHash("sha256").update(b).digest();

export interface SanalCihazSecenekleri {
  /** Kullanıcı doğrulaması (parmak izi/PIN) yapılmış gibi davran; false ise UV bayrağı yok. */
  kullaniciDogrular?: boolean;
}

export class SanalPasskeyCihazi {
  private readonly anahtar = crypto.generateKeyPairSync("ec", { namedCurve: "P-256" });
  readonly credentialId = crypto.randomBytes(32);
  private sayac = 0;
  private kullaniciKimligi: string | null = null;

  constructor(private readonly secenek: SanalCihazSecenekleri = {}) {}

  private bayraklar(kayit: boolean): number {
    const uv = this.secenek.kullaniciDogrular === false ? 0 : 0x04;
    return 0x01 | uv | (kayit ? 0x40 : 0);
  }

  private coseAcikAnahtar(): Buffer {
    const jwk = this.anahtar.publicKey.export({ format: "jwk" }) as { x: string; y: string };
    return cbor(
      new Map<Cbor, Cbor>([
        [1, 2], // kty: EC2
        [3, -7], // alg: ES256
        [-1, 1], // crv: P-256
        [-2, Buffer.from(jwk.x, "base64url")],
        [-3, Buffer.from(jwk.y, "base64url")]
      ])
    );
  }

  /** navigator.credentials.create() karşılığı: sunucunun seçeneklerine kayıt yanıtı. */
  // eslint-disable-next-line @typescript-eslint/no-explicit-any -- sunucunun seçenek nesnesi olduğu gibi geliyor
  kayitYaniti(options: Record<string, any>, origin: string) {
    this.kullaniciKimligi = options.user.id;
    const clientDataJSON = Buffer.from(
      JSON.stringify({ type: "webauthn.create", challenge: options.challenge, origin, crossOrigin: false })
    );
    const sayacB = Buffer.alloc(4);
    sayacB.writeUInt32BE(this.sayac);
    const idUzunluk = Buffer.alloc(2);
    idUzunluk.writeUInt16BE(this.credentialId.length);
    const authData = Buffer.concat([
      sha256(options.rp.id),
      Buffer.from([this.bayraklar(true)]),
      sayacB,
      Buffer.alloc(16), // AAGUID: sıfır (attestation "none")
      idUzunluk,
      this.credentialId,
      this.coseAcikAnahtar()
    ]);
    const attestationObject = cbor({ fmt: "none", attStmt: new Map(), authData });
    return {
      id: b64url(this.credentialId),
      rawId: b64url(this.credentialId),
      type: "public-key",
      response: {
        clientDataJSON: b64url(clientDataJSON),
        attestationObject: b64url(attestationObject),
        transports: ["internal"]
      },
      clientExtensionResults: {},
      authenticatorAttachment: "platform"
    };
  }

  /** navigator.credentials.get() karşılığı: challenge'ı özel anahtarla imzalar. */
  // eslint-disable-next-line @typescript-eslint/no-explicit-any -- sunucunun seçenek nesnesi olduğu gibi geliyor
  girisYaniti(options: Record<string, any>, origin: string, ayar: { sayac?: number } = {}) {
    this.sayac = ayar.sayac ?? this.sayac + 1;
    const clientDataJSON = Buffer.from(
      JSON.stringify({ type: "webauthn.get", challenge: options.challenge, origin, crossOrigin: false })
    );
    const sayacB = Buffer.alloc(4);
    sayacB.writeUInt32BE(this.sayac);
    const authenticatorData = Buffer.concat([sha256(options.rpId), Buffer.from([this.bayraklar(false)]), sayacB]);
    const imza = crypto.sign("sha256", Buffer.concat([authenticatorData, sha256(clientDataJSON)]), this.anahtar.privateKey);
    return {
      id: b64url(this.credentialId),
      rawId: b64url(this.credentialId),
      type: "public-key",
      response: {
        clientDataJSON: b64url(clientDataJSON),
        authenticatorData: b64url(authenticatorData),
        signature: b64url(imza),
        userHandle: this.kullaniciKimligi ?? undefined
      },
      clientExtensionResults: {},
      authenticatorAttachment: "platform"
    };
  }
}
