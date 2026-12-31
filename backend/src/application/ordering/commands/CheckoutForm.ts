"use strict";

import { Command, type Handler } from "../../shared/cqrs/Message";
import { ConflictError, NotFoundError, ValidationError } from "../../../domain/shared/errors";
import { requireUuid } from "../../../domain/shared/guards";
import { OrderStatus } from "../../../domain/ordering/OrderStatus";
import { markOrderPaid } from "../services/settlePayment";
import { subMerchantShareCents } from "../../../domain/stores/SubMerchant";
import type { UseCaseContext } from "../../shared/authorize";
import type { Cache, Clock, IdGenerator, OpaqueTokens, PaymentGateway, Row, UnitOfWork } from "../../shared/contracts";
import type { Logger } from "../../shared/cqrs/logging";

/*
 * Gerçek ödeme: sağlayıcının ödeme formu (iyzico Checkout Form).
 *
 *  1. Başlat: sipariş sahibi (hesap ya da takip kodu) ödeme sayfasını ister;
 *     tutar ve kalemler SUNUCUDA siparişten kurulur, deneme kaydı açılır,
 *     müşteri sağlayıcının sayfasına gider. Kart bilgisi bize hiç gelmez.
 *  2. Tamamla: sağlayıcı geri dönüşü (ve webhook) yalnızca bir token taşır.
 *     Token bizim açtığımız bir denemeye ait değilse reddedilir; sonuç token
 *     ile sağlayıcıya SORULUR ve sepet, deneme ve tutar eşleşmesi denetlenir.
 *     İşlem tekrarlanabilir: ikinci geri dönüş ya da webhook hiçbir şeyi iki
 *     kez yazmaz.
 */

const KIMLIK_VARSAYILAN = "11111111111";

/** "0555 123 45 67" → "+905551234567" (iyzico GSM biçimi). */
export function gsm(phone: unknown): string {
  const rakam = String(phone ?? "").replace(/\D/g, "");
  if (rakam.startsWith("90") && rakam.length === 12) return `+${rakam}`;
  if (rakam.startsWith("0") && rakam.length === 11) return `+90${rakam.slice(1)}`;
  if (rakam.length === 10) return `+90${rakam}`;
  return `+${rakam}`;
}

/** "Ayşe Nur Yılmaz" → { name: "Ayşe Nur", surname: "Yılmaz" } */
export function adSoyad(full: unknown): { name: string; surname: string } {
  const parca = String(full ?? "").trim().split(/\s+/).filter(Boolean);
  if (parca.length < 2) return { name: parca[0] || "Müşteri", surname: parca[0] || "Müşteri" };
  return { name: parca.slice(0, -1).join(" "), surname: parca[parca.length - 1] };
}

/* ------------------------------------------------------------------ başlat */

export class StartCheckoutFormCommand extends Command {
  readonly orderId: string;
  readonly trackingCode: string | null;
  readonly userId: string | null;

  constructor(input?: { orderId?: string; trackingCode?: string | null; userId?: string | null }) {
    super();
    this.orderId = input?.orderId as string;
    this.trackingCode = input?.trackingCode ?? null;
    this.userId = input?.userId ?? null;
  }
}

export class StartCheckoutFormHandler implements Handler<StartCheckoutFormCommand, Row, UseCaseContext> {
  private readonly unitOfWork: UnitOfWork;
  private readonly paymentGateway: PaymentGateway;
  private readonly opaqueTokens: OpaqueTokens;
  private readonly ids: IdGenerator;
  private readonly publicUrl: string;
  private readonly paymentsMode: string;
  private readonly buyerIdentityNumber: string;
  private readonly marketplace: boolean;

  constructor(s: {
    unitOfWork: UnitOfWork;
    paymentGateway: PaymentGateway;
    opaqueTokens: OpaqueTokens;
    ids: IdGenerator;
    publicUrl: string;
    paymentsMode: string;
    paymentBuyerIdentityNumber?: string;
    paymentMarketplace?: boolean;
  }) {
    this.unitOfWork = s.unitOfWork;
    this.paymentGateway = s.paymentGateway;
    this.opaqueTokens = s.opaqueTokens;
    this.ids = s.ids;
    this.publicUrl = s.publicUrl;
    this.paymentsMode = s.paymentsMode;
    this.buyerIdentityNumber = s.paymentBuyerIdentityNumber || KIMLIK_VARSAYILAN;
    this.marketplace = s.paymentMarketplace === true;
  }

  async handle({ orderId, trackingCode, userId }: StartCheckoutFormCommand, context: UseCaseContext = {}): Promise<Row> {
    if (this.paymentsMode !== "iyzico") throw new ConflictError("Kartla ödeme bu ortamda açık değil.", { reason: "provider_disabled" });
    requireUuid(orderId, "Sipariş numarası");

    // 1) Okuma: sahiplik, durum, tutar ve kalemler (kilit kısa tutulur; ağ çağrısı dışarıda).
    const hazirlik = await this.unitOfWork.run(async (repos) => {
      const order = await repos.orders.lockForPayment({
        orderId,
        userId,
        trackingCodeHash: trackingCode ? this.opaqueTokens.hash(trackingCode) : null
      });
      if (!order) throw new NotFoundError("Sipariş bulunamadı.");
      if (order.status !== OrderStatus.PENDING_PAYMENT) throw new ConflictError("Bu siparişin ödemesi daha önce işlenmiş.");
      const lines = await repos.payments.checkoutLines(order.id as string);
      const contact = await repos.payments.checkoutContact(order.id as string);
      return { order, lines, contact: contact as Row };
    });
    const { order, lines, contact } = hazirlik;
    const toplam = lines.reduce((t, l) => t + Number(l.priceCents), 0);
    // Sepet toplamı siparişin ödenecek tutarına eşit olmalı (sağlayıcının kuralı: kalemler = price).
    if (toplam !== Number(order.totalCents) || !lines.length) {
      throw new ConflictError("Sipariş tutarı kalemlerle uyuşmuyor; ödeme başlatılamadı. Destek ekibine bildirin.");
    }
    // Pazaryeri: her kalemin mağaza payı (tutar − komisyon) mağazanın alt üye
    // işyeri hesabına bölünür. Hesabı olmayan mağazanın kalemi tahsil edilmez.
    if (this.marketplace && lines.some((l) => !l.subMerchantKey)) {
      throw new ConflictError("Bu mağaza henüz ödeme almaya hazır değil. Siparişi daha sonra yeniden deneyin ya da destek ekibine bildirin.", {
        reason: "store_not_payout_ready"
      });
    }

    const adres = (contact.address ?? {}) as Row;
    const kisi = adSoyad(contact.fullName);
    const adresSatiri = {
      contactName: String(adres.fullName ?? contact.fullName),
      city: String(adres.city ?? ""),
      country: "Turkey",
      address: [adres.line, adres.district, adres.city].filter(Boolean).join(", "),
      zipCode: (adres.postalCode as string) ?? null
    };
    const denemeId = this.ids.uuid();
    const oturum = await this.paymentGateway.initializeCheckout({
      conversationId: denemeId,
      basketId: order.id as string,
      priceCents: toplam,
      paidPriceCents: Number(order.totalCents),
      callbackUrl: `${this.publicUrl}/api/payments/iyzico/callback`,
      buyer: {
        id: (contact.userId as string) ?? `misafir-${order.id}`,
        ...kisi,
        identityNumber: this.buyerIdentityNumber,
        email: String(contact.email),
        gsmNumber: gsm(contact.phone),
        registrationAddress: adresSatiri.address,
        city: adresSatiri.city,
        country: "Turkey",
        ip: (context.ip as string) ?? null
      },
      shippingAddress: adresSatiri,
      billingAddress: adresSatiri,
      lines: lines.map((l) => ({
        id: l.id as string,
        name: l.name as string,
        category: l.category as string,
        priceCents: Number(l.priceCents),
        ...(this.marketplace
          ? {
              subMerchantKey: l.subMerchantKey as string,
              subMerchantPriceCents: subMerchantShareCents(Number(l.priceCents), Number(l.commissionBps ?? 0))
            }
          : {})
      }))
    });

    // 2) Deneme kaydı: token'ın yalnızca özeti.
    await this.unitOfWork.run(async (repos) => {
      await repos.payments.createAttempt({
        id: denemeId,
        orderId: order.id as string,
        provider: this.paymentGateway.provider,
        tokenHash: this.opaqueTokens.hash(oturum.token)
      });
    });
    return { paymentPageUrl: oturum.paymentPageUrl, provider: this.paymentGateway.provider };
  }
}

/* ---------------------------------------------------------------- tamamla */

export class CompleteCheckoutFormCommand extends Command {
  readonly token: unknown;
  readonly source: "callback" | "webhook";

  constructor(input?: { token?: unknown; source?: "callback" | "webhook" }) {
    super();
    this.token = input?.token;
    this.source = input?.source ?? "callback";
  }
}

export type CheckoutOutcome = "paid" | "review" | "pending" | "failed" | "refunding" | "error";

export class CompleteCheckoutFormHandler implements Handler<CompleteCheckoutFormCommand, Row, UseCaseContext> {
  private readonly unitOfWork: UnitOfWork;
  private readonly paymentGateway: PaymentGateway;
  private readonly opaqueTokens: OpaqueTokens;
  private readonly ids: IdGenerator;
  private readonly clock: Clock;
  private readonly cache: Cache;
  private readonly logger: Logger;

  constructor(s: {
    unitOfWork: UnitOfWork;
    paymentGateway: PaymentGateway;
    opaqueTokens: OpaqueTokens;
    ids: IdGenerator;
    clock: Clock;
    cache: Cache;
    logger: Logger;
  }) {
    this.unitOfWork = s.unitOfWork;
    this.paymentGateway = s.paymentGateway;
    this.opaqueTokens = s.opaqueTokens;
    this.ids = s.ids;
    this.clock = s.clock;
    this.cache = s.cache;
    this.logger = s.logger;
  }

  async handle({ token, source }: CompleteCheckoutFormCommand, context: UseCaseContext = {}): Promise<Row> {
    if (typeof token !== "string" || !/^[A-Za-z0-9_-]{8,200}$/.test(token)) throw new ValidationError("Ödeme belirteci geçersiz.");
    const tokenHash = this.opaqueTokens.hash(token);

    // Token bizim açtığımız bir denemeye ait mi? (sağlayıcıya sormadan önce)
    const deneme = await this.unitOfWork.run((repos) => repos.payments.lockAttemptByToken(tokenHash));
    if (!deneme) throw new NotFoundError("Ödeme denemesi bulunamadı.");

    // Sonuç sağlayıcıya sorulur; gelen isteğin içeriğine güvenilmez.
    const sonuc = await this.paymentGateway.retrieveCheckout(token);

    const cikti = await this.unitOfWork.run(async (repos) => {
      const d = await repos.payments.lockAttemptByToken(tokenHash);
      if (!d) throw new NotFoundError("Ödeme denemesi bulunamadı.");
      // Sahiplik burada token ile kanıtlandı (deneme bizim, sağlayıcı onayladı): kimlikle kilit.
      const order = await repos.orders.lockById(d.orderId as string);
      if (!order) throw new NotFoundError("Sipariş bulunamadı.");
      const yanit = (outcome: CheckoutOutcome) => ({ orderId: order.id, orderNumber: order.orderNumber, outcome });

      // Zaten sonuçlanmış deneme: tekrar eden geri dönüş / webhook hiçbir şey yazmaz.
      // "failed" burada YOK: sağlayıcı aynı token için sonradan "ödendi" diyebilir
      // (ara adımda gelen bildirim, formda ikinci kart). Para alındıysa yok sayılamaz.
      if (d.status === "succeeded") return yanit("paid");
      if (d.status === "orphan") return yanit("refunding");
      if (d.status === "mismatch") return yanit("error");

      const basarili = sonuc.ok && sonuc.paymentStatus === "SUCCESS";
      if (!basarili) {
        if (d.status === "failed") return yanit("failed");
        // Ara durum (ör. 3D Secure sürüyor): kesin ret değil, hiçbir şey yazılmaz; sonraki bildirim karar verir.
        if (sonuc.ok && sonuc.paymentStatus !== "FAILURE") return yanit("pending");
        await repos.payments.finishAttempt(d.id as string, { status: "failed", errorMessage: sonuc.errorMessage });
        await repos.orders.recordPayment({
          id: this.ids.uuid(),
          orderId: order.id,
          provider: this.paymentGateway.provider,
          status: "failed",
          amountCents: order.totalCents,
          reference: `${this.paymentGateway.provider}-red-${d.id}`.slice(0, 80),
          createdAt: this.clock.now()
        });
        // Sipariş açık kalır: müşteri başka bir kartla yeniden deneyebilir.
        return yanit("failed");
      }

      // Eşleşme: sepet bu sipariş, konuşma bu deneme, tahsil edilen tutar sipariş toplamı.
      if (sonuc.basketId !== order.id || sonuc.conversationId !== d.id || sonuc.paidPriceCents !== Number(order.totalCents)) {
        await repos.payments.finishAttempt(d.id as string, {
          status: "mismatch",
          providerPaymentId: sonuc.paymentId,
          errorMessage: `Eşleşmedi: sepet=${sonuc.basketId} tutar=${sonuc.paidPriceCents}`
        });
        await repos.audit.record({ actorId: null, action: "payment.mismatch", resourceType: "order", resourceId: order.id, context });
        this.logger.error("Ödeme sonucu siparişle eşleşmedi", { orderId: order.id, attemptId: d.id });
        return yanit("error");
      }

      if (sonuc.fraudStatus === 0) {
        // Sağlayıcı incelemesinde: sonuç webhook ile gelecek; sipariş açık kalır (süre dolumu atlar).
        await repos.payments.finishAttempt(d.id as string, { status: "review", providerPaymentId: sonuc.paymentId });
        return yanit("review");
      }
      if (sonuc.fraudStatus === -1) {
        await repos.payments.finishAttempt(d.id as string, { status: "failed", providerPaymentId: sonuc.paymentId, errorMessage: "Sağlayıcı dolandırıcılık denetimi reddetti." });
        return yanit("failed");
      }

      const odemeId = this.ids.uuid();
      await repos.orders.recordPayment({
        id: odemeId,
        orderId: order.id,
        provider: this.paymentGateway.provider,
        status: "succeeded",
        amountCents: sonuc.paidPriceCents,
        reference: String(sonuc.paymentId),
        createdAt: this.clock.now()
      });
      await repos.payments.recordItems(
        odemeId,
        sonuc.items.map((i) => ({
          orderItemId: i.itemId,
          providerTransactionId: i.paymentTransactionId,
          priceCents: i.priceCents,
          subMerchantKey: i.subMerchantKey ?? null,
          subMerchantPriceCents: i.subMerchantPriceCents ?? null
        }))
      );

      if (order.status !== OrderStatus.PENDING_PAYMENT) {
        // Para alındı ama sipariş artık ödeme beklemiyor (başka denemeyle ödendi ya da iptal
        // edildi): bu ödemenin tamamı iade kuyruğuna girer. Deneme kilitli ve "orphan" olduğu
        // için tekrar gelen bildirim ikinci iade açmaz.
        await repos.payments.finishAttempt(d.id as string, { status: "orphan", providerPaymentId: sonuc.paymentId });
        await repos.providerRefunds.openForPayment({ id: this.ids.uuid(), paymentId: odemeId, provider: this.paymentGateway.provider });
        await repos.audit.record({ actorId: null, action: "payment.orphaned", resourceType: "order", resourceId: order.id, context });
        return yanit("refunding");
      }

      await repos.payments.finishAttempt(d.id as string, { status: "succeeded", providerPaymentId: sonuc.paymentId });
      await markOrderPaid(repos, order);
      await repos.audit.record({
        actorId: (order.userId as string) ?? null,
        action: "order.paid",
        resourceType: "order",
        resourceId: order.id,
        metadata: { provider: this.paymentGateway.provider, source },
        context
      });
      return yanit("paid");
    });

    if (cikti.outcome === "paid") await this.cache.deleteByPrefix("catalog:");
    return cikti;
  }
}

/* ---------------------------------------------------------------- webhook */

export class HandlePaymentWebhookCommand extends Command {
  readonly payload: Row;
  readonly signature: unknown;

  constructor(input?: { payload?: Row; signature?: unknown }) {
    super();
    this.payload = input?.payload ?? {};
    this.signature = input?.signature;
  }
}

/** Olay zamanı bu kadar eskiyse reddedilir (sağlayıcı 3 deneme × 15 dk yeniden gönderir). */
const WEBHOOK_TOLERANS_MS = 2 * 60 * 60 * 1000;

/**
 * Sağlayıcı bildirimi: imza doğrulanır, eski ve tekrar eden olaylar atlanır,
 * sonuç yine token ile sağlayıcıya sorulup aynı tamamlamadan geçirilir.
 * Sıra dışı gelen olay zarar vermez: ödendi olan sipariş geri alınmaz.
 */
export class HandlePaymentWebhookHandler implements Handler<HandlePaymentWebhookCommand, Row, UseCaseContext> {
  private readonly unitOfWork: UnitOfWork;
  private readonly paymentGateway: PaymentGateway;
  private readonly clock: Clock;
  private readonly complete: CompleteCheckoutFormHandler;

  constructor(s: ConstructorParameters<typeof CompleteCheckoutFormHandler>[0]) {
    this.unitOfWork = s.unitOfWork;
    this.paymentGateway = s.paymentGateway;
    this.clock = s.clock;
    this.complete = new CompleteCheckoutFormHandler(s);
  }

  async handle({ payload, signature }: HandlePaymentWebhookCommand, context: UseCaseContext = {}): Promise<Row> {
    if (!this.paymentGateway.verifyWebhookSignature(payload, String(signature ?? ""))) {
      throw new ValidationError("Bildirim imzası geçersiz.", { reason: "bad_signature" });
    }
    const zaman = Number(payload.iyziEventTime);
    if (Number.isFinite(zaman) && zaman > 0) {
      const ms = zaman < 1e12 ? zaman * 1000 : zaman;
      if (Math.abs(this.clock.now().getTime() - ms) > WEBHOOK_TOLERANS_MS) {
        throw new ValidationError("Bildirim çok eski.", { reason: "stale_event" });
      }
    }
    const anahtar = [payload.iyziEventType, payload.iyziPaymentId, payload.token, payload.paymentConversationId, payload.status].join(":");
    const saglayici = this.paymentGateway.provider;
    if (await this.unitOfWork.run((repos) => repos.payments.seenWebhookEvent(saglayici, anahtar))) {
      return { duplicate: true };
    }
    // Olay ANCAK işlendikten sonra "görüldü" yazılır: sağlayıcıya ulaşılamazsa ya da sonuç
    // henüz kesin değilse (inceleme, ara adım, sonradan başarıya dönebilen ret) tekrar gelen
    // bildirim yeniden işlenmeli, yutulmamalı. Aynı anda
    // gelen iki bildirim zararsız: tamamlama kilitli ve tekrarlanabilir.
    const sonuc: Row =
      typeof payload.token === "string"
        ? await this.complete.handle(new CompleteCheckoutFormCommand({ token: payload.token, source: "webhook" }), context)
        : { ignored: true };
    if (!["review", "pending", "failed"].includes(String(sonuc.outcome))) {
      await this.unitOfWork.run((repos) => repos.payments.rememberWebhookEvent(saglayici, anahtar));
    }
    return sonuc;
  }
}
