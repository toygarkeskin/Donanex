"use strict";

import { ValidationError, ConflictError } from "../shared/errors";
import { Money } from "../shared/Money";
import { requireText, requireEmail, isPhone } from "../shared/guards";
import { OrderStatus, PackageStatus, type OrderStatusKind, type PackageStatusKind } from "./OrderStatus";
import type { CartLine } from "./Cart";
import { allocateDiscount } from "./Coupon";
import { POINT_VALUE_CENTS, maxRedeemablePoints } from "./Loyalty";

export interface Contact {
  readonly email: string;
  readonly fullName: string;
  readonly phone: string;
}

export interface ShippingAddress {
  readonly fullName: string;
  readonly phone: string;
  readonly city: string;
  readonly district: string;
  readonly line: string;
  readonly postalCode: string | null;
}

export interface Checkout {
  readonly contact: Contact;
  readonly shippingAddress: ShippingAddress;
  readonly note: string | null;
}

/** Sipariş anında KİLİTLENEREK okunan ürün satırı. */
export interface LockedProduct {
  readonly id: string;
  readonly name: string;
  readonly sku?: string | null;
  /** Varyant açıklaması ("Kapasite: 32 GB"); varyantsız üründe yok. */
  readonly variantLabel?: string | null;
  readonly imageUrl: string;
  readonly priceCents: number;
  readonly stock: number;
  readonly status: string;
  readonly storeId: string;
  readonly storeName: string;
  readonly storeStatus: string;
}

export interface OrderItem {
  readonly productId: string;
  readonly productName: string;
  /** Sipariş anındaki stok kodu (sonradan değişse de geçmiş sipariş bozulmaz). */
  readonly productSku: string | null;
  /** Sipariş anındaki varyant açıklaması. */
  readonly variantLabel: string | null;
  readonly productImageUrl: string;
  readonly unitPrice: Money;
  readonly quantity: number;
  readonly lineTotal: Money;
  /** Satıra düşen kupon indirimi; iade bu satırın ödenen tutarından hesaplanır. */
  readonly discount: Money;
}

export interface OrderPackage {
  readonly storeId: string;
  readonly storeName: string;
  readonly items: readonly OrderItem[];
  /** İndirimsiz ürün toplamı. */
  readonly subtotal: Money;
  /** Mağaza kuponunun bu pakete indirimi (yoksa sıfır). */
  readonly discount: Money;
  readonly couponCode: string | null;
  readonly status: PackageStatusKind;
  /** Pakete düşen, ödemede kullanılan sadakat puanı; indirimi platform karşılar (mağaza hakedişi değişmez). */
  readonly loyaltyPoints?: number;
  readonly loyaltyDiscount?: Money;
}

export interface PlacedOrder {
  readonly userId: string | null;
  readonly contact: Contact;
  readonly shippingAddress: ShippingAddress;
  readonly note: string | null;
  readonly packages: readonly OrderPackage[];
  readonly discount: Money;
  /** Ödenecek tutar: paket ara toplamları eksi indirim. */
  readonly total: Money;
  readonly status: OrderStatusKind;
  /** Ödemede kullanılan toplam puan ve karşılığı indirim (toplam bunu zaten düşmüş). */
  readonly loyaltyPoints?: number;
  readonly loyaltyDiscount?: Money;
}

/**
 * Sipariş oluşturma kuralları. Tutar ve stok kontrolü tamamen sunucuda yapılır;
 * istemciden gelen fiyat hiçbir aşamada kullanılmaz.
 *
 * Kayıtsız (misafir) kullanıcı da sipariş verebilir: userId null olur,
 * iletişim bilgisi siparişin üzerinde taşınır.
 */
export class Order {
  /** Teslimat ve iletişim bilgisini doğrular. */
  static validateCheckout(input?: Record<string, any> | null): Checkout {
    const data = input ?? {};
    const contact = data.contact ?? {};
    const address = data.shippingAddress ?? {};

    if (!isPhone(contact.phone)) throw new ValidationError("Telefon numarası geçersiz.");
    const iletisimTelefon = contact.phone.trim();

    return Object.freeze({
      contact: Object.freeze({
        email: requireEmail(contact.email),
        fullName: requireText(contact.fullName, "Ad Soyad", 150),
        phone: iletisimTelefon
      }),
      shippingAddress: Object.freeze({
        fullName: requireText(address.fullName, "Teslim alacak kişi", 150),
        phone: isPhone(address.phone) ? address.phone.trim() : iletisimTelefon,
        city: requireText(address.city, "İl", 80),
        district: requireText(address.district, "İlçe", 80),
        line: requireText(address.line, "Açık adres", 500),
        postalCode: address.postalCode ? requireText(address.postalCode, "Posta kodu", 20) : null
      }),
      note: data.note ? requireText(data.note, "Sipariş notu", 500) : null
    });
  }

  /** Sepeti mağazalara göre paketlere böler ve tutarları hesaplar. */
  static place({
    userId = null,
    checkout,
    lines,
    products
  }: {
    userId?: string | null;
    checkout: Checkout;
    lines: readonly CartLine[];
    products: ReadonlyMap<string, LockedProduct>;
  }): PlacedOrder {
    if (!lines.length) throw new ValidationError("Sepetiniz boş.");

    const byStore = new Map<string, { storeId: string; storeName: string; items: OrderItem[] }>();

    for (const line of lines) {
      const product = products.get(line.productId);
      if (!product || product.status !== "active") {
        throw new ConflictError("Sepetinizde satışta olmayan bir ürün var.");
      }
      if (product.storeStatus !== "active") {
        throw new ConflictError(`"${product.storeName}" mağazası şu anda satış yapmıyor.`);
      }
      if (product.stock < line.quantity) {
        throw new ConflictError(`"${product.name}" ürününden yeterli stok yok. Kalan: ${product.stock} adet`);
      }

      const unitPrice = Money.fromCents(product.priceCents);
      const item: OrderItem = {
        productId: product.id,
        productName: product.name,
        productSku: product.sku ?? null,
        variantLabel: product.variantLabel ?? null,
        productImageUrl: product.imageUrl,
        unitPrice,
        quantity: line.quantity,
        lineTotal: unitPrice.multiply(line.quantity),
        discount: Money.zero()
      };

      let paket = byStore.get(product.storeId);
      if (!paket) {
        paket = { storeId: product.storeId, storeName: product.storeName, items: [] };
        byStore.set(product.storeId, paket);
      }
      paket.items.push(item);
    }

    const packages: OrderPackage[] = [...byStore.values()].map((pkg) => ({
      ...pkg,
      subtotal: Money.sum(pkg.items.map((item) => item.lineTotal)),
      discount: Money.zero(),
      couponCode: null,
      status: PackageStatus.PENDING
    }));

    const total = Money.sum(packages.map((pkg) => pkg.subtotal));
    if (total.isZero()) throw new ValidationError("Sipariş tutarı sıfır olamaz.");

    return Object.freeze({
      userId,
      contact: checkout.contact,
      shippingAddress: checkout.shippingAddress,
      note: checkout.note,
      packages,
      discount: Money.zero(),
      total,
      status: OrderStatus.PENDING_PAYMENT
    });
  }

  /**
   * Mağaza kuponunu uygular: indirim yalnızca o mağazanın paketine, paketin
   * satırlarına orantılı dağıtılarak yazılır. Kuralları (süre, sınır, en az
   * tutar) çağıran Coupon.assertCouponUsable ile önceden denetler.
   */
  static applyCoupon(draft: PlacedOrder, { storeId, code, discountCents }: { storeId: string; code: string; discountCents: number }): PlacedOrder {
    const hedef = draft.packages.find((pkg) => pkg.storeId === storeId);
    if (!hedef) throw new ConflictError("Kupon sepetinizdeki ürünler için geçerli değil.");
    if (discountCents <= 0) return draft;
    const paylar = allocateDiscount(
      hedef.items.map((item) => item.lineTotal.cents),
      discountCents
    );
    const packages = draft.packages.map((pkg) =>
      pkg !== hedef
        ? pkg
        : {
            ...pkg,
            items: pkg.items.map((item, i) => ({ ...item, discount: Money.fromCents(paylar[i]) })),
            discount: Money.fromCents(discountCents),
            couponCode: code
          }
    );
    const discount = Money.fromCents(discountCents);
    const total = draft.total.subtract(discount);
    if (total.isZero()) throw new ValidationError("Sipariş tutarı sıfır olamaz.");
    return Object.freeze({ ...draft, packages, discount, total });
  }

  /**
   * Sadakat puanını uygular (kupondan SONRA). Puan paketlere net tutarlarıyla
   * orantılı dağıtılır; indirim platformundur, mağazanın hakedişi değişmez.
   * Bakiye denetimi çağıranda (kilitli okuma) ve veritabanı tetikleyicisinde.
   */
  static applyLoyalty(draft: PlacedOrder, points: number): PlacedOrder {
    if (!Number.isInteger(points) || points < 0) throw new ValidationError("Kullanılacak puan geçersiz.");
    if (points === 0) return draft;
    if (!draft.userId) throw new ValidationError("Puan kullanmak için giriş yapmalısınız.");
    const azami = maxRedeemablePoints(draft.total.cents);
    if (points > azami) {
      throw new ValidationError(`Bu siparişte en fazla ${azami} puan kullanabilirsiniz.`);
    }
    const netler = draft.packages.map((pkg) => pkg.subtotal.cents - pkg.discount.cents);
    const paylar = allocateDiscount(netler, points);
    paylar.forEach((pay, i) => {
      if (pay * POINT_VALUE_CENTS > netler[i]) throw new ValidationError("Puan bu siparişin paketlerine dağıtılamadı.");
    });
    const packages = draft.packages.map((pkg, i) => ({
      ...pkg,
      loyaltyPoints: paylar[i],
      loyaltyDiscount: Money.fromCents(paylar[i] * POINT_VALUE_CENTS)
    }));
    const loyaltyDiscount = Money.fromCents(points * POINT_VALUE_CENTS);
    const total = draft.total.subtract(loyaltyDiscount);
    if (total.isZero()) throw new ValidationError("Sipariş tutarı sıfır olamaz.");
    return Object.freeze({ ...draft, packages, total, loyaltyPoints: points, loyaltyDiscount });
  }
}
