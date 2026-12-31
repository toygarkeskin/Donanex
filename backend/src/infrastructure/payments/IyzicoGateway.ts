"use strict";

import crypto from "node:crypto";
import { ConflictError } from "../../domain/shared/errors";
import type {
  CheckoutRequest,
  CheckoutResult,
  CheckoutSession,
  PaymentGateway,
  RefundResult,
  Row,
  SubMerchantRequest
} from "../../application/shared/contracts";

/**
 * iyzico ödeme formu (Checkout Form) adaptörü.
 *
 * Kart bilgisi DONANEX'e hiç gelmez: müşteri iyzico'nun sayfasında öder,
 * iyzico tarayıcıyı callbackUrl'e bir "token" ile döndürür, sonuç o token ile
 * iyzico'ya SORULUR (gelen veriye güvenilmez).
 *
 * Kimlik doğrulama (docs.iyzico.com, HMACSHA256 auth):
 *   signature = HEX(HMACSHA256(secretKey, randomKey + uri.path + body))
 *   Authorization: IYZWSv2 BASE64("apiKey:" + apiKey + "&randomKey:" + randomKey + "&signature:" + signature)
 *
 * Webhook (X-IYZ-SIGNATURE-V3, ödeme formu biçimi):
 *   HEX(HMACSHA256(secretKey, secretKey + iyziEventType + iyziPaymentId + token + paymentConversationId + status))
 */
export interface IyzicoConfig {
  readonly apiKey: string;
  readonly secretKey: string;
  readonly baseUrl: string;
  readonly timeoutMs?: number;
}

export const INITIALIZE_PATH = "/payment/iyzipos/checkoutform/initialize/auth/ecom";
export const RETRIEVE_PATH = "/payment/iyzipos/checkoutform/auth/ecom/detail";
export const REFUND_PATH = "/payment/refund";
export const SUBMERCHANT_PATH = "/onboarding/submerchant";
export const APPROVE_PATH = "/payment/iyzipos/item/approve";

/** Kuruşu iyzico'nun beklediği ondalık metne çevirir ("1234.50"). */
export const tutar = (cents: number): string => (cents / 100).toFixed(2);
/** iyzico'nun ondalık metnini kuruşa çevirir (yuvarlama hatası olmadan). */
export const kurus = (value: unknown): number | null => {
  if (value === null || value === undefined || value === "") return null;
  const n = Number(value);
  return Number.isFinite(n) ? Math.round(n * 100) : null;
};

export function iyzicoAuthorization(apiKey: string, secretKey: string, randomKey: string, path: string, body: string): string {
  const signature = crypto.createHmac("sha256", secretKey).update(randomKey + path + body).digest("hex");
  const acik = `apiKey:${apiKey}&randomKey:${randomKey}&signature:${signature}`;
  return `IYZWSv2 ${Buffer.from(acik, "utf8").toString("base64")}`;
}

export function iyzicoWebhookSignature(secretKey: string, p: Row): string {
  const metin = `${secretKey}${p.iyziEventType ?? ""}${p.iyziPaymentId ?? ""}${p.token ?? ""}${p.paymentConversationId ?? ""}${p.status ?? ""}`;
  return crypto.createHmac("sha256", secretKey).update(metin).digest("hex");
}

/** Bu kadar art arda erişim hatasından sonra, süre dolana dek sağlayıcıya gidilmez. */
const KESICI_ESIGI = 5;
/** Bu hatalarda bağlantı hiç kurulmamıştır: istek sağlayıcıya ulaşmadı. */
const BAGLANTI_KURULMADI = new Set(["ECONNREFUSED", "ENOTFOUND", "EAI_AGAIN", "UND_ERR_CONNECT_TIMEOUT"]);
const KESICI_SURESI_MS = 30_000;

export class IyzicoGateway implements PaymentGateway {
  readonly provider = "iyzico";
  private readonly config: IyzicoConfig;
  private hataSayisi = 0;
  private acikBitis = 0;

  constructor(config: IyzicoConfig) {
    this.config = { ...config, baseUrl: config.baseUrl.replace(/\/+$/, "") };
  }

  private async post(path: string, payload: Row): Promise<Row> {
    const body = JSON.stringify(payload);
    const randomKey = `${Date.now()}${crypto.randomBytes(6).toString("hex")}`;
    let yanit: Response;
    try {
      yanit = await fetch(`${this.config.baseUrl}${path}`, {
        method: "POST",
        headers: {
          "Content-Type": "application/json",
          Accept: "application/json",
          "x-iyzi-rnd": randomKey,
          Authorization: iyzicoAuthorization(this.config.apiKey, this.config.secretKey, randomKey, path, body)
        },
        body,
        signal: AbortSignal.timeout(this.config.timeoutMs ?? 15_000)
      });
    } catch (hata) {
      throw new ConflictError("Ödeme sağlayıcısına şu an ulaşılamıyor. Biraz sonra yeniden deneyin.", {
        reason: "provider_unavailable",
        // Bağlantı hiç kurulmadıysa sağlayıcı isteği görmedi; zaman aşımında görmüş olabilir.
        notSent: BAGLANTI_KURULMADI.has(String((hata as { cause?: { code?: unknown } } | null)?.cause?.code))
      });
    }
    const veri = (await yanit.json().catch(() => null)) as Row | null;
    if (!veri) {
      throw new ConflictError("Ödeme sağlayıcısından geçersiz yanıt geldi.", { reason: "provider_unavailable" });
    }
    return veri;
  }

  /**
   * Yalnız ödeme formu açılışı için: istek gönderilmeden reddetmek güvenlidir.
   * Sonuç sorgusu ve iade her zaman sağlayıcıya gider.
   */
  private async kesiciyle(cagri: () => Promise<Row>): Promise<Row> {
    if (Date.now() < this.acikBitis) {
      throw new ConflictError("Ödeme sağlayıcısına şu an ulaşılamıyor. Biraz sonra yeniden deneyin.", {
        reason: "provider_unavailable"
      });
    }
    try {
      const veri = await cagri();
      this.hataSayisi = 0;
      return veri;
    } catch (hata) {
      if (++this.hataSayisi >= KESICI_ESIGI) this.acikBitis = Date.now() + KESICI_SURESI_MS;
      throw hata;
    }
  }

  async initializeCheckout(r: CheckoutRequest): Promise<CheckoutSession> {
    const adres = (a: CheckoutRequest["shippingAddress"]) => ({
      contactName: a.contactName,
      city: a.city,
      country: a.country,
      address: a.address,
      ...(a.zipCode ? { zipCode: a.zipCode } : {})
    });
    const veri = await this.kesiciyle(() => this.post(INITIALIZE_PATH, {
      locale: "tr",
      conversationId: r.conversationId,
      price: tutar(r.priceCents),
      paidPrice: tutar(r.paidPriceCents),
      currency: "TRY",
      basketId: r.basketId,
      paymentGroup: "PRODUCT",
      callbackUrl: r.callbackUrl,
      enabledInstallments: [1, 2, 3, 6, 9],
      buyer: {
        id: r.buyer.id,
        name: r.buyer.name,
        surname: r.buyer.surname,
        identityNumber: r.buyer.identityNumber,
        email: r.buyer.email,
        gsmNumber: r.buyer.gsmNumber,
        registrationAddress: r.buyer.registrationAddress,
        city: r.buyer.city,
        country: r.buyer.country,
        ...(r.buyer.ip ? { ip: r.buyer.ip } : {})
      },
      shippingAddress: adres(r.shippingAddress),
      billingAddress: adres(r.billingAddress),
      basketItems: r.lines.map((l) => ({
        id: l.id,
        name: l.name.slice(0, 200),
        category1: l.category.slice(0, 100),
        itemType: "PHYSICAL",
        price: tutar(l.priceCents),
        ...(l.subMerchantKey ? { subMerchantKey: l.subMerchantKey, subMerchantPrice: tutar(l.subMerchantPriceCents ?? l.priceCents) } : {})
      }))
    }));
    if (veri.status !== "success" || !veri.token || !veri.paymentPageUrl) {
      throw new ConflictError(`Ödeme sayfası açılamadı: ${String(veri.errorMessage ?? "sağlayıcı isteği reddetti")}`, {
        reason: "provider_rejected"
      });
    }
    return { token: String(veri.token), paymentPageUrl: String(veri.paymentPageUrl) };
  }

  async retrieveCheckout(token: string): Promise<CheckoutResult> {
    const veri = await this.post(RETRIEVE_PATH, { locale: "tr", token });
    const items = Array.isArray(veri.itemTransactions) ? (veri.itemTransactions as Row[]) : [];
    return {
      ok: veri.status === "success",
      paymentStatus: (veri.paymentStatus as string) ?? null,
      paymentId: veri.paymentId ? String(veri.paymentId) : null,
      paidPriceCents: kurus(veri.paidPrice),
      basketId: (veri.basketId as string) ?? null,
      conversationId: (veri.conversationId as string) ?? null,
      fraudStatus: veri.fraudStatus === undefined || veri.fraudStatus === null ? null : Number(veri.fraudStatus),
      items: items.map((i) => ({
        itemId: String(i.itemId),
        paymentTransactionId: String(i.paymentTransactionId),
        priceCents: kurus(i.paidPrice ?? i.price) ?? 0,
        subMerchantKey: i.subMerchantKey ? String(i.subMerchantKey) : null,
        subMerchantPriceCents: i.subMerchantPrice === undefined || i.subMerchantPrice === null ? null : kurus(i.subMerchantPrice)
      })),
      errorMessage: (veri.errorMessage as string) ?? null
    };
  }

  /** Kalem bazında iade (paymentTransactionId + tutar; tutar kalemin ödenenini aşamaz). */
  async refund(r: { providerTransactionId: string; priceCents: number; conversationId: string }): Promise<RefundResult> {
    const veri = await this.post(REFUND_PATH, {
      locale: "tr",
      conversationId: r.conversationId,
      paymentTransactionId: r.providerTransactionId,
      price: tutar(r.priceCents),
      currency: "TRY"
    });
    // Yalnızca açık "failure" kesin rettir; başka her yanıtta para çıkmış olabilir.
    if (veri.status !== "success" && veri.status !== "failure") {
      throw new ConflictError("Ödeme sağlayıcısından belirsiz yanıt geldi.", { reason: "provider_unavailable" });
    }
    if (veri.status === "failure") {
      return { ok: false, reference: null, errorMessage: String(veri.errorMessage ?? "Sağlayıcı iadeyi reddetti.") };
    }
    return {
      ok: true,
      reference: String(veri.refundHostReference ?? veri.hostReference ?? veri.paymentTransactionId ?? ""),
      errorMessage: null
    };
  }

  /**
   * Alt üye işyeri kaydı (iyzico belgesi: POST /onboarding/submerchant).
   * Şahısta ad, soyad ve TCKN; şirkette vergi dairesi, ticari unvan ve
   * (limited/anonimde zorunlu) vergi numarası.
   */
  async createSubMerchant(r: SubMerchantRequest): Promise<{ subMerchantKey: string }> {
    const sahis = r.subMerchantType === "PERSONAL";
    const veri = await this.post(SUBMERCHANT_PATH, {
      locale: "tr",
      conversationId: r.conversationId,
      subMerchantExternalId: r.externalId,
      subMerchantType: r.subMerchantType,
      name: r.name.slice(0, 200),
      email: r.email,
      gsmNumber: r.gsmNumber,
      address: r.address,
      iban: r.iban,
      currency: "TRY",
      ...(sahis
        ? { contactName: r.contactName, contactSurname: r.contactSurname, identityNumber: r.identityNumber }
        : {
            taxOffice: r.taxOffice,
            legalCompanyTitle: r.legalCompanyTitle,
            ...(r.taxNumber ? { taxNumber: r.taxNumber } : {}),
            ...(r.identityNumber ? { identityNumber: r.identityNumber } : {})
          })
    });
    if (veri.status !== "success" || !veri.subMerchantKey) {
      throw new ConflictError(`Ödeme hesabı kaydedilemedi: ${String(veri.errorMessage ?? "sağlayıcı isteği reddetti")}`, {
        reason: "provider_rejected"
      });
    }
    return { subMerchantKey: String(veri.subMerchantKey) };
  }

  /** Pazaryeri kalem onayı (POST /payment/iyzipos/item/approve): mağaza payı havuzdan çıkar. */
  async approveItem(r: { providerTransactionId: string; conversationId: string }): Promise<RefundResult> {
    const veri = await this.post(APPROVE_PATH, {
      locale: "tr",
      conversationId: r.conversationId,
      paymentTransactionId: r.providerTransactionId
    });
    if (veri.status !== "success") {
      return { ok: false, reference: null, errorMessage: String(veri.errorMessage ?? "Sağlayıcı onayı reddetti.") };
    }
    return { ok: true, reference: String(veri.paymentTransactionId ?? r.providerTransactionId), errorMessage: null };
  }

  verifyWebhookSignature(payload: Row, signature: string): boolean {
    if (typeof signature !== "string" || !/^[0-9a-f]{64}$/i.test(signature)) return false;
    const beklenen = Buffer.from(iyzicoWebhookSignature(this.config.secretKey, payload), "hex");
    const gelen = Buffer.from(signature.toLowerCase(), "hex");
    return beklenen.length === gelen.length && crypto.timingSafeEqual(beklenen, gelen);
  }
}

/** Ödeme sağlayıcısı yapılandırılmamışken (benzetim modu): her çağrı reddedilir. */
export class DisabledPaymentGateway implements PaymentGateway {
  readonly provider = "none";

  private kapali(): never {
    throw new ConflictError("Kartla ödeme bu ortamda açık değil.", { reason: "provider_disabled" });
  }

  initializeCheckout(): Promise<CheckoutSession> {
    return this.kapali();
  }

  retrieveCheckout(): Promise<CheckoutResult> {
    return this.kapali();
  }

  refund(): Promise<RefundResult> {
    return this.kapali();
  }

  createSubMerchant(): Promise<{ subMerchantKey: string }> {
    return this.kapali();
  }

  approveItem(): Promise<RefundResult> {
    return this.kapali();
  }

  verifyWebhookSignature(): boolean {
    return false;
  }
}
