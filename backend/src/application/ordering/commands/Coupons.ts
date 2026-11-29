"use strict";

import { Command, type Handler } from "../../shared/cqrs/Message";
import { ConflictError, NotFoundError, ValidationError } from "../../../domain/shared/errors";
import { requireUuid } from "../../../domain/shared/guards";
import { validateCouponInput } from "../../../domain/ordering/Coupon";
import { assertCan, type UseCaseContext } from "../../shared/authorize";
import type { Clock, IdGenerator, Row, UnitOfWork } from "../../shared/contracts";

/*
 * Mağaza kuponları. İndirimi mağaza karşıladığı için kupon açmak ve kapatmak
 * mağaza ayarları yetkisi ister (`store:write`: mağaza sahibi); çalışan
 * kuponları görebilir ama açamaz. Kupon silinmez: kullanılmış bir kupon
 * geçmiş siparişlerin kaydıdır; kapatılır.
 */

export class CreateCouponCommand extends Command {
  readonly storeId: string;
  readonly data: Row;

  constructor(input?: { storeId?: string; data?: Row }) {
    super();
    this.storeId = input?.storeId as string;
    this.data = input?.data ?? {};
  }
}

export class CreateCouponHandler implements Handler<CreateCouponCommand, Row, UseCaseContext> {
  private readonly unitOfWork: UnitOfWork;
  private readonly ids: IdGenerator;
  private readonly clock: Clock;

  constructor({ unitOfWork, ids, clock }: { unitOfWork: UnitOfWork; ids: IdGenerator; clock: Clock }) {
    this.unitOfWork = unitOfWork;
    this.ids = ids;
    this.clock = clock;
  }

  async handle({ storeId, data }: CreateCouponCommand, context: UseCaseContext = {}): Promise<Row> {
    requireUuid(storeId, "Mağaza numarası");
    assertCan(context, "store:write", { storeId });
    const kupon = validateCouponInput(data, this.clock.now());

    return this.unitOfWork.run(async (repos) => {
      const kayit = await repos.coupons.create({
        ...kupon,
        id: this.ids.uuid(),
        storeId,
        createdBy: context.actorId ?? null
      });
      if (!kayit) throw new ConflictError("Bu kupon kodu kullanılıyor. Başka bir kod seçin.");
      await repos.audit.record({
        actorId: context.actorId ?? null,
        action: "coupon.created",
        resourceType: "coupon",
        resourceId: kayit.id,
        context
      });
      return kayit;
    });
  }
}

export class SetCouponActiveCommand extends Command {
  readonly storeId: string;
  readonly couponId: string;
  readonly active: unknown;

  constructor(input?: { storeId?: string; couponId?: string; active?: unknown }) {
    super();
    this.storeId = input?.storeId as string;
    this.couponId = input?.couponId as string;
    this.active = input?.active;
  }
}

export class SetCouponActiveHandler implements Handler<SetCouponActiveCommand, Row, UseCaseContext> {
  private readonly unitOfWork: UnitOfWork;

  constructor({ unitOfWork }: { unitOfWork: UnitOfWork }) {
    this.unitOfWork = unitOfWork;
  }

  async handle({ storeId, couponId, active }: SetCouponActiveCommand, context: UseCaseContext = {}): Promise<Row> {
    requireUuid(storeId, "Mağaza numarası");
    requireUuid(couponId, "Kupon numarası");
    if (typeof active !== "boolean") throw new ValidationError("Kuponun durumu (active) true ya da false olmalı.");
    assertCan(context, "store:write", { storeId });

    return this.unitOfWork.run(async (repos) => {
      // Mağaza kimliği sorgunun parçası: başka mağazanın kuponu bulunamaz.
      const sonuc = await repos.coupons.setActive(storeId, couponId, active);
      if (!sonuc) throw new NotFoundError("Kupon bulunamadı.");
      await repos.audit.record({
        actorId: context.actorId ?? null,
        action: active ? "coupon.activated" : "coupon.deactivated",
        resourceType: "coupon",
        resourceId: couponId,
        context
      });
      return sonuc;
    });
  }
}
