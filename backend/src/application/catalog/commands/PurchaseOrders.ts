"use strict";

import { Command, type Handler } from "../../shared/cqrs/Message";
import { ConflictError, NotFoundError, ValidationError } from "../../../domain/shared/errors";
import { requireUuid } from "../../../domain/shared/guards";
import {
  PURCHASE_ORDER_STATUSES,
  assertPurchaseOrderTransition,
  validatePurchaseOrder,
  type PurchaseOrderStatus
} from "../../../domain/catalog/PurchaseOrder";
import { assertCan, type UseCaseContext } from "../../shared/authorize";
import type { Clock, IdGenerator, Row, UnitOfWork } from "../../shared/contracts";

/*
 * Satın alma siparişi (mağaza, `catalog:product:write`). Taslak serbestçe düzenlenir; "verildi"
 * olunca kalemler kilitlenir (veritabanı da reddeder). Stok yalnız mal kabulle girer; sipariş stoğa dokunmaz.
 */

abstract class SiparisHandler {
  protected readonly unitOfWork: UnitOfWork;
  constructor({ unitOfWork }: { unitOfWork: UnitOfWork }) {
    this.unitOfWork = unitOfWork;
  }
}

/** Tedarikçi bu mağazanın ve etkin olmalı; kalemlerdeki ürünler bu mağazanın ve arşivde olmamalı. */
async function dogrula(repos: Parameters<Parameters<UnitOfWork["run"]>[0]>[0], storeId: string, veri: ReturnType<typeof validatePurchaseOrder>) {
  const tedarikci = await repos.inventory.findSupplier(storeId, veri.supplierId);
  if (!tedarikci) throw new NotFoundError("Tedarikçi bulunamadı.");
  if (!tedarikci.active) throw new ConflictError("Bu tedarikçi pasif; önce etkinleştirin.");
  const urunler = await repos.inventory.lockStoreProducts(storeId, veri.items.map((k) => k.productId));
  if (urunler.length !== veri.items.length) throw new NotFoundError("Siparişteki ürünlerden biri bu mağazada bulunamadı.");
  if (urunler.some((u) => u.status === "archived")) throw new ConflictError("Arşivlenmiş ürün siparişe eklenemez.");
}

export class CreatePurchaseOrderCommand extends Command {
  readonly storeId: string;
  readonly data: Row;
  constructor(input?: { storeId?: string; data?: Row }) {
    super();
    this.storeId = input?.storeId as string;
    this.data = input?.data ?? {};
  }
}

export class CreatePurchaseOrderHandler extends SiparisHandler implements Handler<CreatePurchaseOrderCommand, Row, UseCaseContext> {
  private readonly ids: IdGenerator;
  private readonly clock: Clock;
  constructor(deps: { unitOfWork: UnitOfWork; ids: IdGenerator; clock: Clock }) {
    super(deps);
    this.ids = deps.ids;
    this.clock = deps.clock;
  }

  async handle({ storeId, data }: CreatePurchaseOrderCommand, context: UseCaseContext = {}): Promise<Row> {
    requireUuid(storeId, "Mağaza numarası");
    assertCan(context, "catalog:product:write", { storeId });
    const veri = validatePurchaseOrder(data, this.clock.now());
    return this.unitOfWork.run(async (repos) => {
      await dogrula(repos, storeId, veri);
      const id = this.ids.uuid();
      const reference = await repos.inventory.nextPurchaseOrderReference();
      const kayit = await repos.inventory.createPurchaseOrder({ ...veri, id, storeId, reference, createdBy: context.actorId ?? null });
      await repos.audit.record({
        actorId: context.actorId ?? null,
        action: "purchase_order.created",
        resourceType: "purchase_order",
        resourceId: id,
        metadata: { reference },
        context
      });
      return { ...kayit, totalCostCents: veri.totalCostCents };
    });
  }
}

export class UpdatePurchaseOrderCommand extends Command {
  readonly storeId: string;
  readonly orderId: string;
  readonly data: Row;
  constructor(input?: { storeId?: string; orderId?: string; data?: Row }) {
    super();
    this.storeId = input?.storeId as string;
    this.orderId = input?.orderId as string;
    this.data = input?.data ?? {};
  }
}

export class UpdatePurchaseOrderHandler extends SiparisHandler implements Handler<UpdatePurchaseOrderCommand, Row, UseCaseContext> {
  private readonly clock: Clock;
  constructor(deps: { unitOfWork: UnitOfWork; clock: Clock }) {
    super(deps);
    this.clock = deps.clock;
  }

  async handle({ storeId, orderId, data }: UpdatePurchaseOrderCommand, context: UseCaseContext = {}): Promise<Row> {
    requireUuid(storeId, "Mağaza numarası");
    requireUuid(orderId, "Sipariş numarası");
    assertCan(context, "catalog:product:write", { storeId });
    const veri = validatePurchaseOrder(data, this.clock.now());
    return this.unitOfWork.run(async (repos) => {
      const siparis = await repos.inventory.lockPurchaseOrder(storeId, orderId);
      if (!siparis) throw new NotFoundError("Satın alma siparişi bulunamadı.");
      if (siparis.status !== "draft") throw new ConflictError("Yalnız taslak sipariş düzenlenir; verilmiş sipariş iptal edilip yenisi açılır.");
      await dogrula(repos, storeId, veri);
      await repos.inventory.replacePurchaseOrder(orderId, veri);
      await repos.audit.record({
        actorId: context.actorId ?? null,
        action: "purchase_order.updated",
        resourceType: "purchase_order",
        resourceId: orderId,
        context
      });
      return { id: orderId, reference: siparis.reference, status: siparis.status, totalCostCents: veri.totalCostCents };
    });
  }
}

export class SetPurchaseOrderStatusCommand extends Command {
  readonly storeId: string;
  readonly orderId: string;
  readonly status: unknown;
  constructor(input?: { storeId?: string; orderId?: string; status?: unknown }) {
    super();
    this.storeId = input?.storeId as string;
    this.orderId = input?.orderId as string;
    this.status = input?.status;
  }
}

/** Yalnız "ordered" (siparişi ver) ve "cancelled" istenir; "received" mal kabulle kendiliğinden olur. */
export class SetPurchaseOrderStatusHandler extends SiparisHandler implements Handler<SetPurchaseOrderStatusCommand, Row, UseCaseContext> {
  async handle({ storeId, orderId, status }: SetPurchaseOrderStatusCommand, context: UseCaseContext = {}): Promise<Row> {
    requireUuid(storeId, "Mağaza numarası");
    requireUuid(orderId, "Sipariş numarası");
    assertCan(context, "catalog:product:write", { storeId });
    if (status !== "ordered" && status !== "cancelled") {
      throw new ValidationError(
        PURCHASE_ORDER_STATUSES.includes(status as PurchaseOrderStatus)
          ? "Bu durum elle verilemez; alındı durumu mal kabulle kendiliğinden olur."
          : "Durum geçersiz."
      );
    }
    return this.unitOfWork.run(async (repos) => {
      const siparis = await repos.inventory.lockPurchaseOrder(storeId, orderId);
      if (!siparis) throw new NotFoundError("Satın alma siparişi bulunamadı.");
      assertPurchaseOrderTransition(siparis.status, status);
      if (status === "cancelled") {
        const bakiye = await repos.inventory.purchaseOrderBalance(orderId);
        if (bakiye.some((k) => k.received > 0)) throw new ConflictError("Mal kabul görmüş sipariş iptal edilemez.");
      }
      const sonuc = await repos.inventory.setPurchaseOrderStatus(orderId, status);
      await repos.audit.record({
        actorId: context.actorId ?? null,
        action: `purchase_order.${status}`,
        resourceType: "purchase_order",
        resourceId: orderId,
        metadata: { from: siparis.status, to: status },
        context
      });
      return sonuc;
    });
  }
}
