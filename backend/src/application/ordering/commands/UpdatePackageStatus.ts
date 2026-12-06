"use strict";

import { Command, type Handler } from "../../shared/cqrs/Message";
import { NotFoundError, ConflictError } from "../../../domain/shared/errors";
import { requireUuid, requireEnum } from "../../../domain/shared/guards";
import { PackageStatus, OrderStatus, type PackageStatusKind } from "../../../domain/ordering/OrderStatus";
import { EventTypes, domainEvent } from "../../../domain/shared/DomainEvent";
import { changePackageStatus } from "../services/releaseStock";
import { orderReference } from "../../../domain/ordering/orderReference";
import { assertCan, type UseCaseContext } from "../../shared/authorize";
import type { Cache, IdGenerator, Row, UnitOfWork } from "../../shared/contracts";

export class UpdatePackageStatusCommand extends Command {
  readonly storeId: string;
  readonly packageId: string;
  readonly status: PackageStatusKind;

  constructor(input?: { storeId?: string; packageId?: string; status?: unknown }) {
    super();
    this.storeId = input?.storeId as string;
    this.packageId = input?.packageId as string;
    this.status = input?.status as PackageStatusKind;
  }
}

/**
 * Mağazanın kendi paketinin durumunu ilerletmesi. Mağaza yalnızca KENDİ
 * paketine dokunabilir; paket kimliği mağaza kimliğiyle birlikte sorgulanır.
 */
export class UpdatePackageStatusHandler implements Handler<UpdatePackageStatusCommand, Row, UseCaseContext> {
  private readonly unitOfWork: UnitOfWork;
  private readonly cache: Cache;
  private readonly ids: IdGenerator;

  constructor({ unitOfWork, cache, ids }: { unitOfWork: UnitOfWork; cache: Cache; ids: IdGenerator }) {
    this.unitOfWork = unitOfWork;
    this.cache = cache;
    this.ids = ids;
  }

  async handle(
    { storeId, packageId, status }: UpdatePackageStatusCommand,
    context: UseCaseContext = {}
  ): Promise<Row> {
    requireUuid(storeId, "Mağaza numarası");
    // Paket kimliği ya da sipariş numarası ("PZ-2026-001007"): panel adresi
    // okunur numarayı kullanıyor. Önceden burada yalnızca UUID kabul ediliyor,
    // panelin "Hazırlanıyor"/"İptal" düğmeleri "Paket numarası geçersiz" alıyordu.
    const ref = orderReference(packageId, "Paket numarası");
    requireEnum(status, Object.values(PackageStatus) as PackageStatusKind[], "Paket durumu");
    assertCan(context, "order:fulfil", { storeId });
    if (status === PackageStatus.REFUNDED) assertCan(context, "order:refund", { storeId });

    const result = await this.unitOfWork.run(async (repos) => {
      const pkg = await repos.orders.lockPackageForStore(ref, storeId);
      if (!pkg) throw new NotFoundError("Paket bulunamadı.");

      const order = await repos.orders.findById(pkg.orderId);
      if (!order) throw new NotFoundError("Sipariş bulunamadı.");
      // Ödemesi gelmemiş siparişe mağaza dokunamaz (iptal dahil): ödeme sonradan
      // gelirse müşteriden tahsil edilmiş ama paketi iptal olmuş sipariş kalırdı.
      // Ödenmeyen sipariş süresi dolunca ya da müşteri iptal edince kapanır.
      if (order.status === OrderStatus.PENDING_PAYMENT) {
        throw new ConflictError("Ödeme tamamlanmadan paket işlenemez.");
      }

      /*
       * Elle "iade edildi": paketin kalan tutarı için para iadesi kaydı yazılır,
       * stok GERİ VERİLMEZ (ürün geri gelmemiş ya da hasarlı olabilir; geri
       * gelen ürün iade talebiyle kalem kalem stoğa alınır). Açık talep varken
       * yapılamaz: aynı kalem iki kez iade edilirdi.
       */
      if (status === PackageStatus.REFUNDED && pkg.status !== PackageStatus.REFUNDED) {
        if (await repos.returns.hasOpen(pkg.id)) {
          throw new ConflictError("Bu pakette açık bir iade talebi var; önce talebi sonuçlandırın.");
        }
        // Ödenen tutar: kupon indirimi düşülmüş ara toplam.
        const kalan =
          Number(pkg.subtotalCents) - Number(pkg.discountCents ?? 0) - (await repos.returns.refundedCents(pkg.id));
        if (kalan > 0 && pkg.status === PackageStatus.DELIVERED) {
          await repos.returns.recordRefund({
            id: this.ids.uuid(),
            orderId: order.id,
            packageId: pkg.id,
            returnId: null,
            amountCents: kalan,
            kind: "manual"
          });
        }
      }

      const updated = await changePackageStatus(repos, { order, pkg, status });

      await repos.outbox.add(
        domainEvent(EventTypes.PACKAGE_STATUS_CHANGED, "order", order.id, {
          orderNumber: order.orderNumber,
          packageId: pkg.id,
          storeId,
          status,
          userId: order.userId,
          email: order.contactEmail,
          fullName: order.contactFullName
        })
      );
      await repos.audit.record({
        actorId: context.actorId ?? null,
        action: `package.${status}`,
        resourceType: "order_package",
        resourceId: pkg.id,
        context
      });
      return updated;
    });

    // İptal stoğu geri verir.
    await this.cache.deleteByPrefix("catalog:");
    return result;
  }
}
