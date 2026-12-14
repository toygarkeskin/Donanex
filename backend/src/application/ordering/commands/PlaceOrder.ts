"use strict";

import { Command, type Handler } from "../../shared/cqrs/Message";
import { ConflictError, ValidationError } from "../../../domain/shared/errors";
import { Order, type LockedProduct } from "../../../domain/ordering/Order";
import type { CartLine } from "../../../domain/ordering/Cart";
import { Money, type MoneyView } from "../../../domain/shared/Money";
import type { OrderStatusKind } from "../../../domain/ordering/OrderStatus";
import { EventTypes, domainEvent } from "../../../domain/shared/DomainEvent";
import { resolveCart } from "../services/resolveCart";
import { assertCouponUsable, couponDiscountCents, normalizeCouponCode } from "../../../domain/ordering/Coupon";
import type { UseCaseContext } from "../../shared/authorize";
import type { Cache, Clock, IdGenerator, OpaqueTokens, Row, Services, UnitOfWork } from "../../shared/contracts";

export class PlaceOrderCommand extends Command {
  readonly userId: string | null;
  readonly guestCartId: string | null;
  readonly checkout: Row | undefined;
  /** İstemcinin bu sipariş denemesi için ürettiği anahtar (Idempotency-Key başlığı). */
  readonly idempotencyKey: string | null;

  constructor(input?: { userId?: string | null; guestCartId?: string | null; checkout?: Row; idempotencyKey?: unknown }) {
    super();
    this.userId = input?.userId ?? null;
    this.guestCartId = input?.guestCartId ?? null;
    this.checkout = input?.checkout;
    this.idempotencyKey = typeof input?.idempotencyKey === "string" ? input.idempotencyKey : null;
  }
}

export interface PlacedOrderView {
  readonly orderId: string;
  readonly orderNumber: string;
  readonly total: MoneyView;
  /** Kupon indirimi (yoksa sıfır). */
  readonly discount: MoneyView;
  readonly couponCode: string | null;
  /** Ödemede kullanılan sadakat puanı ve karşılığı indirim (toplam bunu zaten düşmüş). */
  readonly loyaltyPointsUsed: number;
  readonly loyaltyDiscount: MoneyView;
  readonly status: OrderStatusKind;
  /** Takip kodu YALNIZCA bu yanıtta açık olarak döner; veritabanında özeti durur. */
  readonly trackingCode: string;
  readonly packages: ReadonlyArray<{ storeName: string; subtotal: MoneyView; itemCount: number }>;
}

/**
 * Siparişi oluşturur ve stoğu ayırır.
 *
 * KAYIT GEREKTİRMEZ: misafir de sipariş verebilir. Misafire, siparişini daha
 * sonra takip edebilmesi ve isterse hesabına bağlayabilmesi için tek
 * kullanımlık bir takip kodu verilir; veritabanında yalnızca kodun özeti durur.
 *
 * Tutar tamamen sunucuda hesaplanır. Ürün satırları SELECT ... FOR UPDATE ile
 * kilitlenir; aynı anda gelen iki sipariş aynı son ürünü satamaz.
 *
 * ÇİFT SİPARİŞ OLMAZ (iki katman):
 *  1. Sepet satırı işlemin başında kilitleniyor. Önceden satırlar kilitsiz
 *     okunuyordu: çift tıklamada ikinci istek, birincinin sepeti
 *     "dönüştürüldü" diye işaretlemesinden sonra elindeki eski satırlarla
 *     İKİNCİ bir sipariş açabiliyordu. Artık ikinci istek kilidi bekliyor,
 *     sepeti dönüştürülmüş buluyor ve hiçbir şey yapmıyor.
 *  2. İstemci aynı denemeyi Idempotency-Key ile tekrarlarsa (ağ koptu, yanıt
 *     gelmedi) ilk siparişin yanıtı aynen döner; yeni sipariş açılmaz. Anahtar
 *     alıcıya bağlı: giriş yapmışsa kullanıcıya, misafirse siparişin iletişim
 *     e-postasına. (Misafir sepet çerezine bağlanamıyor: ilk yanıt çerezi
 *     siliyor, tekrar istek çerezsiz geliyor.) Başkasının anahtarı başkasının
 *     siparişini döndürmez.
 */
const IDEMPOTENCY_TTL_SECONDS = 15 * 60;
const IDEMPOTENCY_KEY = /^[A-Za-z0-9_-]{16,100}$/;
export class PlaceOrderHandler implements Handler<PlaceOrderCommand, PlacedOrderView, UseCaseContext> {
  private readonly unitOfWork: UnitOfWork;
  private readonly opaqueTokens: OpaqueTokens;
  private readonly ids: IdGenerator;
  private readonly clock: Clock;
  private readonly cache: Cache;
  private readonly transientStore: Services["transientStore"];
  private readonly secretBox: Services["secretBox"];
  private readonly platformCommissionBps: number;
  private readonly paymentsMode: string;

  constructor({
    unitOfWork,
    opaqueTokens,
    ids,
    clock,
    cache,
    transientStore,
    secretBox,
    platformCommissionBps,
    paymentsMode
  }: {
    unitOfWork: UnitOfWork;
    opaqueTokens: OpaqueTokens;
    ids: IdGenerator;
    clock: Clock;
    cache: Cache;
    transientStore: Services["transientStore"];
    secretBox: Services["secretBox"];
    platformCommissionBps?: number;
    paymentsMode?: string;
  }) {
    this.platformCommissionBps = platformCommissionBps ?? 0;
    this.paymentsMode = paymentsMode ?? "simulated";
    this.unitOfWork = unitOfWork;
    this.opaqueTokens = opaqueTokens;
    this.ids = ids;
    this.clock = clock;
    this.cache = cache;
    this.transientStore = transientStore;
    this.secretBox = secretBox;
  }

  private async oncekiYanit(anahtar: string): Promise<PlacedOrderView | null> {
    const kayit = await this.transientStore.get<PlacedOrderView>(anahtar);
    return kayit ? { ...kayit, trackingCode: this.secretBox.open(kayit.trackingCode) } : null;
  }

  async handle(
    { userId, guestCartId, checkout, idempotencyKey }: PlaceOrderCommand,
    context: UseCaseContext = {}
  ): Promise<PlacedOrderView> {
    if (idempotencyKey !== null && !IDEMPOTENCY_KEY.test(idempotencyKey)) {
      throw new ValidationError("Idempotency-Key geçersiz (16-100 karakter; harf, rakam, - ve _).");
    }
    // Anahtar alıcıya bağlanıyor ve özetleniyor (önbellekte ham anahtar durmuyor).
    const misafirEposta = String((checkout as Row | undefined)?.contact?.email ?? "").trim().toLowerCase();
    const alici = userId ? `kullanici:${userId}` : `misafir:${misafirEposta}`;
    // Kupon kişi başı sınırı için alıcının özeti (açık e-posta saklanmaz).
    const aliciOzeti = this.opaqueTokens.hash(alici);
    const tekrarAnahtari = idempotencyKey ? `idem:order:${this.opaqueTokens.hash(`${alici}|${idempotencyKey}`)}` : null;
    if (tekrarAnahtari) {
      const onceki = await this.oncekiYanit(tekrarAnahtari);
      if (onceki) return onceki;
    }

    const validated = Order.validateCheckout(checkout);
    const trackingCode = this.opaqueTokens.generate();

    let result: PlacedOrderView;
    try {
      result = await this.unitOfWork.run(async (repos) => {
      const bulunan = await resolveCart(repos, { userId, guestCartId, create: false });
      if (!bulunan) throw new ValidationError("Sepetiniz boş.");
      const cart = await repos.carts.lockActive(bulunan.id as string);
      if (!cart) throw new ConflictError("Bu sepetten sipariş zaten oluşturuldu. Siparişlerinizi kontrol edin.");

      const lines = (await repos.carts.listLines(cart.id)) as CartLine[];
      if (!lines.length) throw new ValidationError("Sepetiniz boş.");

      // Satırlar kilitlenir; stok kontrolü ve düşümü bu kilit altında yapılır.
      // Satır şekli infrastructure göçünde daralacak; şimdilik köprü dönüşüm.
      const products = (await repos.products.lockForOrder(
        lines.map((line) => line.productId)
      )) as unknown as ReadonlyMap<string, LockedProduct>;
      let draft = Order.place({ userId, checkout: validated, lines, products });

      /*
       * Mağaza kuponu (checkout.couponCode, isteğe bağlı). Kupon satırı
       * kilitlenir; kurallar ve kullanım sınırları bu kilit altında sayılır,
       * aynı kuponla eşzamanlı siparişler sınırı birlikte aşamaz. Geçersizse
       * sipariş AÇILMAZ (409, reason: coupon_invalid): müşteri kuponsuz
       * toplamı görmeden ödemeye geçmez.
       */
      const kuponGirdisi = (checkout as Row | undefined)?.couponCode;
      let kullanilan: { couponId: string; storeId: string; discountCents: number } | null = null;
      if (kuponGirdisi !== undefined && kuponGirdisi !== null && kuponGirdisi !== "") {
        const kod = normalizeCouponCode(kuponGirdisi);
        const kupon = await repos.coupons.lockByCode(kod);
        if (!kupon) throw new ConflictError("Bu kupon kodu bulunamadı.", { reason: "coupon_invalid", code: kod });
        const paket = draft.packages.find((pkg) => pkg.storeId === kupon.storeId);
        const kullanim = await repos.coupons.usage(kupon.id, aliciOzeti);
        assertCouponUsable(kupon, {
          now: this.clock.now(),
          storeSubtotalCents: paket ? paket.subtotal.cents : null,
          totalUsed: kullanim.total,
          buyerUsed: kullanim.buyer
        });
        const indirim = couponDiscountCents(kupon, paket!.subtotal.cents);
        draft = Order.applyCoupon(draft, { storeId: kupon.storeId, code: kupon.code, discountCents: indirim });
        if (indirim > 0) kullanilan = { couponId: kupon.id, storeId: kupon.storeId, discountCents: indirim };
      }

      /*
       * Sadakat puanı (checkout.loyaltyPoints, isteğe bağlı tam sayı). Kupondan
       * sonra uygulanır; indirimi platform karşılar. Kullanıcı satırı kilitli
       * okunur: aynı puan iki siparişte harcanamaz (tetikleyici de denetler).
       * Kartlı ödeme (iyzico) açıkken kapalı: sağlayıcıya bölünmüş tutar
       * doğrulanmadan puan indirimi gönderilmez.
       */
      const puanGirdisi = (checkout as Row | undefined)?.loyaltyPoints;
      if (puanGirdisi !== undefined && puanGirdisi !== null && puanGirdisi !== 0) {
        if (typeof puanGirdisi !== "number") throw new ValidationError("Kullanılacak puan geçersiz.");
        if (this.paymentsMode === "iyzico") {
          throw new ConflictError("Kartlı ödeme açıkken puan kullanılamıyor.", { reason: "loyalty_unavailable" });
        }
        if (!userId) throw new ValidationError("Puan kullanmak için giriş yapmalısınız.");
        const bakiye = await repos.orders.lockLoyaltyBalance(userId);
        if (puanGirdisi > bakiye) {
          throw new ValidationError(`Yeterli puanınız yok. Bakiyeniz: ${bakiye}.`);
        }
        draft = Order.applyLoyalty(draft, puanGirdisi);
      }

      /*
       * Fiyat değişikliği onayı. İstemci ekranda gösterdiği toplamı
       * (expectedTotalCents) gönderirse ve sunucunun o an hesapladığı toplam
       * farklıysa (ödeme sayfası açıkken satıcı fiyatı değiştirdi) sipariş
       * AÇILMIYOR: yeni toplam dönüyor, kullanıcı görüp yeniden onaylıyor.
       * Alan isteğe bağlı; göndermeyen eski istemciler eskisi gibi çalışıyor.
       */
      const beklenen = (checkout as Row | undefined)?.expectedTotalCents;
      if (beklenen !== undefined && beklenen !== null) {
        if (!Number.isSafeInteger(beklenen) || (beklenen as number) < 0) {
          throw new ValidationError("Beklenen toplam geçersiz.");
        }
        if (beklenen !== draft.total.cents) {
          throw new ConflictError("Sepetinizdeki fiyatlar değişti. Yeni toplamı kontrol edip siparişi yeniden onaylayın.", {
            reason: "price_changed",
            expectedTotalCents: beklenen,
            totalCents: draft.total.cents
          });
        }
      }

      const order = await repos.orders.create({
        id: this.ids.uuid(),
        orderNumber: await repos.orders.nextOrderNumber(),
        trackingCodeHash: this.opaqueTokens.hash(trackingCode),
        trackingCode,
        placedAt: this.clock.now(),
        // Sipariş anının komisyon oranı (sonradan değişse de bu siparişin hakedişi değişmez).
        commissionBps: this.platformCommissionBps,
        ...draft
      });

      if (kullanilan) {
        const paketKaydi = (order.packages as { id: string; storeId: string }[]).find(
          (pkg) => pkg.storeId === kullanilan!.storeId
        );
        await repos.coupons.recordRedemption({
          id: this.ids.uuid(),
          couponId: kullanilan.couponId,
          orderId: order.id,
          packageId: paketKaydi!.id,
          buyerKey: aliciOzeti,
          discountCents: kullanilan.discountCents
        });
      }

      await repos.stockMovements.setContext({
        reason: "order_placed",
        referenceType: "order",
        reference: order.orderNumber,
        actorId: context.actorId ?? null
      });
      for (const pkg of draft.packages) {
        for (const item of pkg.items) {
          await repos.products.decreaseStock(item.productId, item.quantity);
        }
      }

      // Sepet siparişe dönüştü; aynı sepetten ikinci kez sipariş çıkmaz.
      await repos.carts.markConverted(cart.id, order.id);

      await repos.outbox.add(
        domainEvent(EventTypes.ORDER_PLACED, "order", order.id, {
          orderNumber: order.orderNumber,
          // Bildirim hangi hesabın kutusuna düşeceğini buradan öğrenir;
          // e-posta adresinden kullanıcıyı ARAMAK zorunda kalmaz. Misafir
          // siparişinde null — gösterilecek bir hesap kutusu yok.
          userId,
          email: validated.contact.email,
          fullName: validated.contact.fullName,
          total: draft.total.toDecimalString(),
          trackingCode,
          isGuest: !userId,
          packages: draft.packages.map((pkg) => ({ storeId: pkg.storeId, storeName: pkg.storeName }))
        })
      );
      await repos.audit.record({
        actorId: userId,
        action: "order.placed",
        resourceType: "order",
        resourceId: order.id,
        context
      });

      return {
        orderId: order.id,
        orderNumber: order.orderNumber,
        total: draft.total.toJSON(),
        discount: draft.discount.toJSON(),
        couponCode: draft.packages.find((pkg) => pkg.couponCode)?.couponCode ?? null,
        loyaltyPointsUsed: draft.loyaltyPoints ?? 0,
        loyaltyDiscount: (draft.loyaltyDiscount ?? Money.zero()).toJSON(),
        status: draft.status,
        trackingCode,
        packages: draft.packages.map((pkg) => ({
          storeName: pkg.storeName,
          subtotal: pkg.subtotal.toJSON(),
          itemCount: pkg.items.length
        }))
      };
      });
    } catch (hata) {
      // Aynı anahtarla eşzamanlı gelen ikinci istek: ilki bitmiş olabilir, yanıtını ver.
      if (tekrarAnahtari && hata instanceof ConflictError) {
        const onceki = await this.oncekiYanit(tekrarAnahtari);
        if (onceki) return onceki;
      }
      throw hata;
    }

    if (tekrarAnahtari) {
      // Redis'te değil: kesintide ya da yeniden başlatmada tekrar isteği aynı yanıtı almalı.
      const kayit = { ...result, trackingCode: this.secretBox.seal(result.trackingCode) };
      await this.transientStore.set(tekrarAnahtari, kayit, IDEMPOTENCY_TTL_SECONDS);
    }
    // Stok değişti: vitrin listesi bayatlamasın.
    await this.cache.deleteByPrefix("catalog:");
    return result;
  }
}
