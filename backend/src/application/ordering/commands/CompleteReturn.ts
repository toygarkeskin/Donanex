"use strict";

import { Command, type Handler } from "../../shared/cqrs/Message";
import { NotFoundError } from "../../../domain/shared/errors";
import { requireUuid } from "../../../domain/shared/guards";
import {
  ItemCondition,
  ReturnStatus,
  assertReturnTransition,
  refundAmountCents,
  returnReference,
  validateConditions
} from "../../../domain/ordering/ReturnRequest";
import { PackageStatus } from "../../../domain/ordering/OrderStatus";
import { EventTypes, domainEvent } from "../../../domain/shared/DomainEvent";
import { changePackageStatus } from "../services/releaseStock";
import { assertCan, type UseCaseContext } from "../../shared/authorize";
import type { Cache, IdGenerator, Row, UnitOfWork } from "../../shared/contracts";

export class CompleteReturnCommand extends Command {
  readonly storeId: string;
  readonly returnRef: unknown;
  readonly items: unknown;

  constructor(input?: { storeId?: string; returnRef?: unknown; items?: unknown }) {
    super();
    this.storeId = input?.storeId as string;
    this.returnRef = input?.returnRef;
    this.items = input?.items;
  }
}

/**
 * Ürün mağazaya geri geldi: her kalem "yeniden satılabilir" ya da "hasarlı"
 * işaretlenir, yalnızca yeniden satılabilir olanlar stoğa döner. Para iadesi
 * ayrı ve değiştirilemez bir kayıt olarak yazılır (kalemlerin satın alındığı
 * fiyattan). Paketteki her şey iade edildiyse paket "iade edildi" olur.
 *
 * Hepsi tek transaction'da: stok ve para kaydı birlikte yazılır ya da hiç
 * yazılmaz.
 */
export class CompleteReturnHandler implements Handler<CompleteReturnCommand, Row, UseCaseContext> {
  private readonly unitOfWork: UnitOfWork;
  private readonly cache: Cache;
  private readonly ids: IdGenerator;

  constructor({ unitOfWork, cache, ids }: { unitOfWork: UnitOfWork; cache: Cache; ids: IdGenerator }) {
    this.unitOfWork = unitOfWork;
    this.cache = cache;
    this.ids = ids;
  }

  async handle({ storeId, returnRef, items }: CompleteReturnCommand, context: UseCaseContext = {}): Promise<Row> {
    requireUuid(storeId, "Mağaza numarası");
    const ref = returnReference(returnRef);
    assertCan(context, "order:refund", { storeId });

    const sonuc = await this.unitOfWork.run(async (repos) => {
      const talep = await repos.returns.lockForStore(ref, storeId);
      if (!talep) throw new NotFoundError("İade talebi bulunamadı.");
      assertReturnTransition(talep.status, ReturnStatus.COMPLETED);

      // Paket de kilitleniyor: aynı anda gelen elle "iade edildi" işlemiyle yarışmasın.
      const pkg = await repos.orders.lockPackageForStore({ id: talep.packageId, number: null }, storeId);
      if (!pkg) throw new NotFoundError("Paket bulunamadı.");

      const kalemler = await repos.returns.listItems(talep.id);
      const durumlar = validateConditions(
        items,
        kalemler.map((k) => k.productId as string)
      );

      await repos.stockMovements.setContext({
        reason: "return_restock",
        referenceType: "return",
        reference: talep.reference,
        actorId: context.actorId ?? null
      });
      let stogaDonen = 0;
      for (const kalem of kalemler) {
        if (durumlar.get(kalem.productId) === ItemCondition.RESALEABLE) {
          await repos.products.increaseStock(kalem.productId, kalem.quantity);
          stogaDonen += kalem.quantity;
        }
      }

      const tutar = refundAmountCents(kalemler as { unitPriceCents: number; quantity: number }[]);
      // Puan kullanılmış pakette müşteriye dönen nakit, ürün bedelinden puan payı kadar azdır.
      let odenen = tutar;
      if (tutar > 0) {
        odenen = await repos.returns.recordRefund({
          id: this.ids.uuid(),
          orderId: talep.orderId,
          packageId: talep.packageId,
          returnId: talep.id,
          amountCents: tutar,
          kind: "return"
        });
      }
      const guncel = await repos.returns.complete(talep.id, odenen, durumlar);

      let paketDurumu = pkg.status;
      if (pkg.status === PackageStatus.DELIVERED && (await repos.returns.isFullyReturned(pkg.id))) {
        const order = await repos.orders.findById(pkg.orderId);
        if (order) {
          await changePackageStatus(repos, { order, pkg, status: PackageStatus.REFUNDED });
          paketDurumu = PackageStatus.REFUNDED;
        }
      }

      await repos.outbox.add(
        domainEvent(EventTypes.RETURN_COMPLETED, "return", talep.id, {
          reference: talep.reference,
          orderNumber: talep.orderNumber,
          storeId,
          userId: talep.userId,
          email: talep.contactEmail,
          fullName: talep.contactFullName,
          refundCents: odenen
        })
      );
      await repos.audit.record({
        actorId: context.actorId ?? null,
        action: "return.completed",
        resourceType: "return_request",
        resourceId: talep.id,
        context
      });
      return { ...guncel, restocked: stogaDonen, packageStatus: paketDurumu };
    });

    if (sonuc.restocked) await this.cache.deleteByPrefix("catalog:");
    return sonuc;
  }
}
