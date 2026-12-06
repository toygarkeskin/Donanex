"use strict";

import { Command, type Handler } from "../../shared/cqrs/Message";
import { ConflictError, NotFoundError, ValidationError } from "../../../domain/shared/errors";
import { requireUuid } from "../../../domain/shared/guards";
import { validateReceipt, validateSupplier } from "../../../domain/catalog/GoodsReceipt";
import { assertCan, type UseCaseContext } from "../../shared/authorize";
import type { Cache, Clock, IdGenerator, Row, UnitOfWork } from "../../shared/contracts";

/*
 * Tedarik: tedarikçi kaydı ve mal kabul. Ürün ekleyip düzenleyebilen
 * (`catalog:product:write`) mağaza çalışanı da mal kabul yapabilir; depo işi.
 * Kabul değiştirilemez; hatalı kabul stok elle düzeltilerek giderilir.
 */

export class CreateSupplierCommand extends Command {
  readonly storeId: string;
  readonly data: Row;

  constructor(input?: { storeId?: string; data?: Row }) {
    super();
    this.storeId = input?.storeId as string;
    this.data = input?.data ?? {};
  }
}

export class CreateSupplierHandler implements Handler<CreateSupplierCommand, Row, UseCaseContext> {
  private readonly unitOfWork: UnitOfWork;
  private readonly ids: IdGenerator;

  constructor({ unitOfWork, ids }: { unitOfWork: UnitOfWork; ids: IdGenerator }) {
    this.unitOfWork = unitOfWork;
    this.ids = ids;
  }

  async handle({ storeId, data }: CreateSupplierCommand, context: UseCaseContext = {}): Promise<Row> {
    requireUuid(storeId, "Mağaza numarası");
    assertCan(context, "catalog:product:write", { storeId });
    const tedarikci = validateSupplier(data);
    return this.unitOfWork.run(async (repos) => {
      const kayit = await repos.inventory.createSupplier({ ...tedarikci, id: this.ids.uuid(), storeId });
      if (!kayit) throw new ConflictError("Bu adla bir tedarikçi zaten var.");
      await repos.audit.record({
        actorId: context.actorId ?? null,
        action: "supplier.created",
        resourceType: "supplier",
        resourceId: kayit.id,
        context
      });
      return kayit;
    });
  }
}

export class SetSupplierActiveCommand extends Command {
  readonly storeId: string;
  readonly supplierId: string;
  readonly active: unknown;

  constructor(input?: { storeId?: string; supplierId?: string; active?: unknown }) {
    super();
    this.storeId = input?.storeId as string;
    this.supplierId = input?.supplierId as string;
    this.active = input?.active;
  }
}

/** Tedarikçi silinmez (kabullerde geçer); pasife alınır, yeni kabulde seçilemez. */
export class SetSupplierActiveHandler implements Handler<SetSupplierActiveCommand, Row, UseCaseContext> {
  private readonly unitOfWork: UnitOfWork;

  constructor({ unitOfWork }: { unitOfWork: UnitOfWork }) {
    this.unitOfWork = unitOfWork;
  }

  async handle({ storeId, supplierId, active }: SetSupplierActiveCommand, context: UseCaseContext = {}): Promise<Row> {
    requireUuid(storeId, "Mağaza numarası");
    requireUuid(supplierId, "Tedarikçi");
    if (typeof active !== "boolean") throw new ValidationError("Tedarikçinin durumu (active) true ya da false olmalı.");
    assertCan(context, "catalog:product:write", { storeId });
    return this.unitOfWork.run(async (repos) => {
      const sonuc = await repos.inventory.setSupplierActive(storeId, supplierId, active);
      if (!sonuc) throw new NotFoundError("Tedarikçi bulunamadı.");
      return sonuc;
    });
  }
}

export class RecordGoodsReceiptCommand extends Command {
  readonly storeId: string;
  readonly data: Row;

  constructor(input?: { storeId?: string; data?: Row }) {
    super();
    this.storeId = input?.storeId as string;
    this.data = input?.data ?? {};
  }
}

/**
 * Mal kabul: her satırın adedi stoğa eklenir (stok defterine "mal kabul"
 * nedeniyle ve kabul numarasıyla yazılır), alış fiyatı kabul kalemine
 * kaydedilir. Hepsi tek transaction: stok ve kayıt birlikte yazılır ya da
 * hiç yazılmaz.
 */
export class RecordGoodsReceiptHandler implements Handler<RecordGoodsReceiptCommand, Row, UseCaseContext> {
  private readonly unitOfWork: UnitOfWork;
  private readonly ids: IdGenerator;
  private readonly clock: Clock;
  private readonly cache: Cache;

  constructor({ unitOfWork, ids, clock, cache }: { unitOfWork: UnitOfWork; ids: IdGenerator; clock: Clock; cache: Cache }) {
    this.unitOfWork = unitOfWork;
    this.ids = ids;
    this.clock = clock;
    this.cache = cache;
  }

  async handle({ storeId, data }: RecordGoodsReceiptCommand, context: UseCaseContext = {}): Promise<Row> {
    requireUuid(storeId, "Mağaza numarası");
    assertCan(context, "catalog:product:write", { storeId });
    const kabul = validateReceipt(data, this.clock.now());

    const sonuc = await this.unitOfWork.run(async (repos) => {
      const tedarikci = await repos.inventory.findSupplier(storeId, kabul.supplierId);
      if (!tedarikci) throw new NotFoundError("Tedarikçi bulunamadı.");
      if (!tedarikci.active) throw new ConflictError("Bu tedarikçi pasif; önce etkinleştirin.");

      const urunler = await repos.inventory.lockStoreProducts(
        storeId,
        kabul.items.map((k) => k.productId)
      );
      if (urunler.length !== kabul.items.length) {
        // Başka mağazanın ürünü ya da olmayan ürün: hangisi olduğunu söylemeden reddedilir.
        throw new NotFoundError("Kabuldeki ürünlerden biri bu mağazada bulunamadı.");
      }
      if (urunler.some((u) => u.status === "archived")) {
        throw new ConflictError("Arşivlenmiş ürüne mal kabul yapılamaz; önce ürünü yeniden yayına alın.");
      }

      // İsteğe bağlı sipariş bağı: yalnız "verildi" sipariş, aynı tedarikçi, sipariş kalemleri ve kalan adet içinde.
      const siparisId = data.purchaseOrderId === undefined || data.purchaseOrderId === null || data.purchaseOrderId === ""
        ? null
        : requireUuid(data.purchaseOrderId, "Satın alma siparişi");
      if (siparisId) {
        const siparis = await repos.inventory.lockPurchaseOrder(storeId, siparisId);
        if (!siparis) throw new NotFoundError("Satın alma siparişi bulunamadı.");
        if (siparis.status !== "ordered") throw new ConflictError("Mal kabul yalnız \"verildi\" durumundaki siparişe bağlanır.");
        if (siparis.supplierId !== kabul.supplierId) throw new ConflictError("Kabulün tedarikçisi siparişin tedarikçisiyle aynı olmalı.");
        const bakiye = await repos.inventory.purchaseOrderBalance(siparisId);
        for (const kalem of kabul.items) {
          const b = bakiye.find((x) => x.productId === kalem.productId);
          if (!b) throw new ValidationError("Kabuldeki ürünlerden biri siparişte yok.");
          if (kalem.quantity > b.ordered - b.received) throw new ConflictError("Kabul adedi siparişin kalan adedini aşıyor.");
        }
      }

      const id = this.ids.uuid();
      const reference = await repos.inventory.nextReceiptReference();
      await repos.stockMovements.setContext({
        reason: "goods_receipt",
        referenceType: "goods_receipt",
        reference,
        actorId: context.actorId ?? null
      });
      for (const kalem of kabul.items) {
        await repos.products.increaseStock(kalem.productId, kalem.quantity);
      }
      const kayit = await repos.inventory.createReceipt({ ...kabul, id, storeId, reference, createdBy: context.actorId ?? null, purchaseOrderId: siparisId });
      if (siparisId) {
        const kalan = await repos.inventory.purchaseOrderBalance(siparisId);
        if (kalan.every((k) => k.received >= k.ordered)) await repos.inventory.setPurchaseOrderStatus(siparisId, "received");
      }
      await repos.audit.record({
        actorId: context.actorId ?? null,
        action: "goods_receipt.recorded",
        resourceType: "goods_receipt",
        resourceId: id,
        context
      });
      return {
        ...kayit,
        totalCostCents: kabul.totalCostCents,
        unitCount: kabul.items.reduce((t, k) => t + k.quantity, 0)
      };
    });

    // Stok değişti: vitrin "tükendi" göstermesin.
    await this.cache.deleteByPrefix("catalog:");
    return sonuc;
  }
}
