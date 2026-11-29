"use strict";

import { Query, type Handler } from "../../shared/cqrs/Message";
import { NotFoundError, ValidationError } from "../../../domain/shared/errors";
import { requireUuid } from "../../../domain/shared/guards";
import { Money } from "../../../domain/shared/Money";
import { assertCouponUsable, couponDiscountCents, normalizeCouponCode } from "../../../domain/ordering/Coupon";
import { assertCan, type UseCaseContext } from "../../shared/authorize";
import type { CartReadModel, Clock, CouponReadModel, OpaqueTokens, Row } from "../../shared/contracts";

export class ListStoreCouponsQuery extends Query {
  readonly storeId: string;
  readonly filters: { page?: unknown; pageSize?: unknown };

  constructor(input?: { storeId?: string; filters?: { page?: unknown; pageSize?: unknown } }) {
    super();
    this.storeId = input?.storeId as string;
    this.filters = input?.filters ?? {};
  }
}

/** Mağazanın kuponları; kullanım sayısı ve verilen toplam indirimle. */
export class ListStoreCouponsHandler implements Handler<ListStoreCouponsQuery, Row, UseCaseContext> {
  private readonly readModel: CouponReadModel;

  constructor({ couponReadModel }: { couponReadModel: CouponReadModel }) {
    this.readModel = couponReadModel;
  }

  handle({ storeId, filters }: ListStoreCouponsQuery, context: UseCaseContext = {}): Promise<Row> {
    requireUuid(storeId, "Mağaza numarası");
    assertCan(context, "store:read", { storeId });
    const page = Math.max(1, Number(filters.page) || 1);
    const pageSize = Math.min(100, Math.max(1, Number(filters.pageSize) || 20));
    return this.readModel.listForStore(storeId, { limit: pageSize, offset: (page - 1) * pageSize, page, pageSize });
  }
}

export class PreviewCouponQuery extends Query {
  readonly userId: string | null;
  readonly guestCartId: string | null;
  readonly code: unknown;

  constructor(input?: { userId?: string | null; guestCartId?: string | null; code?: unknown }) {
    super();
    this.userId = input?.userId ?? null;
    this.guestCartId = input?.guestCartId ?? null;
    this.code = input?.code;
  }
}

/**
 * Ödeme adımında "Uygula": kupon bu sepette geçerli mi, ne kadar indirim?
 * Bağlayıcı DEĞİL: sipariş anında kurallar kupon kilitlenerek yeniden
 * denetlenir. Misafirin kişi başı hakkı e-postası bilinmediği için burada
 * sayılmaz, siparişte sayılır.
 */
export class PreviewCouponHandler implements Handler<PreviewCouponQuery, Row, UseCaseContext> {
  private readonly cartReadModel: CartReadModel;
  private readonly couponReadModel: CouponReadModel;
  private readonly opaqueTokens: OpaqueTokens;
  private readonly clock: Clock;

  constructor({
    cartReadModel,
    couponReadModel,
    opaqueTokens,
    clock
  }: {
    cartReadModel: CartReadModel;
    couponReadModel: CouponReadModel;
    opaqueTokens: OpaqueTokens;
    clock: Clock;
  }) {
    this.cartReadModel = cartReadModel;
    this.couponReadModel = couponReadModel;
    this.opaqueTokens = opaqueTokens;
    this.clock = clock;
  }

  async handle({ userId, guestCartId, code }: PreviewCouponQuery): Promise<Row> {
    const kod = normalizeCouponCode(code);
    const kupon = await this.couponReadModel.findByCode(kod);
    if (!kupon) throw new NotFoundError("Bu kupon kodu bulunamadı.");

    const cartId = await this.cartReadModel.findCartId({ userId, guestCartId });
    if (!cartId) throw new ValidationError("Sepetiniz boş.");
    const { lines, products } = await this.cartReadModel.getLines(cartId);
    const fiyat = new Map(products.map((p) => [p.id, p]));
    let araToplam: number | null = null;
    for (const line of lines) {
      const urun = fiyat.get(line.productId);
      if (!urun || urun.storeId !== kupon.storeId) continue;
      araToplam = (araToplam ?? 0) + Number(urun.priceCents) * line.quantity;
    }

    const alici = userId ? this.opaqueTokens.hash(`kullanici:${userId}`) : null;
    const kullanim = await this.couponReadModel.usage(kupon.id, alici);
    assertCouponUsable(kupon, {
      now: this.clock.now(),
      storeSubtotalCents: araToplam,
      totalUsed: kullanim.total,
      buyerUsed: alici ? kullanim.buyer : 0
    });

    const indirim = couponDiscountCents(kupon, araToplam as number);
    return {
      code: kupon.code,
      storeId: kupon.storeId,
      storeName: kupon.storeName,
      kind: kupon.kind,
      value: kupon.value,
      storeSubtotal: Money.fromCents(araToplam as number).toJSON(),
      discount: Money.fromCents(indirim).toJSON()
    };
  }
}
