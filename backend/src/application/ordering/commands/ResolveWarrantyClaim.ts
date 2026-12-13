"use strict";

import { Command, type Handler } from "../../shared/cqrs/Message";
import { ConflictError, NotFoundError } from "../../../domain/shared/errors";
import { requireUuid } from "../../../domain/shared/guards";
import {
  WarrantyResolution,
  WarrantyStatus,
  assertWarrantyTransition,
  validateResolution,
  warrantyReference
} from "../../../domain/ordering/WarrantyClaim";
import { EventTypes, domainEvent } from "../../../domain/shared/DomainEvent";
import { assertCan, type UseCaseContext } from "../../shared/authorize";
import type { Cache, IdGenerator, Row, UnitOfWork } from "../../shared/contracts";

export class ResolveWarrantyClaimCommand extends Command {
  readonly storeId: string;
  readonly claimRef: unknown;
  readonly data: { resolution?: unknown; note?: unknown };

  constructor(input?: { storeId?: string; claimRef?: unknown; data?: { resolution?: unknown; note?: unknown } }) {
    super();
    this.storeId = input?.storeId as string;
    this.claimRef = input?.claimRef;
    this.data = input?.data ?? {};
  }
}

/**
 * Onaylanan garanti talebini sonuçlandırır:
 *  - onarıldı: stok ve para değişmez (ne yapıldığı not olarak zorunlu);
 *  - değiştirildi: yeni ürün stoktan düşer, stok yetmezse 409;
 *  - para iadesi: satın alma fiyatından değiştirilemez iade kaydı yazılır.
 * Arızalı ürün hiçbir durumda stoğa dönmez.
 */
export class ResolveWarrantyClaimHandler implements Handler<ResolveWarrantyClaimCommand, Row, UseCaseContext> {
  private readonly unitOfWork: UnitOfWork;
  private readonly cache: Cache;
  private readonly ids: IdGenerator;

  constructor({ unitOfWork, cache, ids }: { unitOfWork: UnitOfWork; cache: Cache; ids: IdGenerator }) {
    this.unitOfWork = unitOfWork;
    this.cache = cache;
    this.ids = ids;
  }

  async handle({ storeId, claimRef, data }: ResolveWarrantyClaimCommand, context: UseCaseContext = {}): Promise<Row> {
    requireUuid(storeId, "Mağaza numarası");
    const ref = warrantyReference(claimRef);
    const { resolution, note } = validateResolution(data);
    assertCan(context, "order:refund", { storeId });

    const sonuc = await this.unitOfWork.run(async (repos) => {
      const talep = await repos.warranty.lockForStore(ref, storeId);
      if (!talep) throw new NotFoundError("Garanti talebi bulunamadı.");
      assertWarrantyTransition(talep.status, WarrantyStatus.RESOLVED);

      let iade: number | null = null;
      if (resolution === WarrantyResolution.REPLACED) {
        await repos.stockMovements.setContext({
          reason: "warranty_replacement",
          referenceType: "warranty",
          reference: talep.reference,
          actorId: context.actorId ?? null
        });
        const alindi = await repos.warranty.takeReplacementStock(talep.productId, talep.quantity);
        if (!alindi) {
          throw new ConflictError("Değişim için yeterli stok yok. Stok ekleyin ya da onarım / para iadesi seçin.");
        }
      }
      if (resolution === WarrantyResolution.REFUNDED) {
        iade = Number(talep.unitPriceCents) * talep.quantity;
        // Paket için ödenenden fazlası iade edilemez (ör. paket elle "iade edildi" yapılmışsa).
        const pkg = await repos.orders.lockPackageForStore({ id: talep.packageId, number: null }, storeId);
        if (!pkg) throw new NotFoundError("Paket bulunamadı.");
        const kalan =
          Number(pkg.subtotalCents) - Number(pkg.discountCents ?? 0) - (await repos.returns.refundedCents(pkg.id));
        if (iade > kalan) {
          throw new ConflictError("Bu paketin ödenen tutarı zaten iade edilmiş; yeniden para iadesi yapılamaz.");
        }
        if (iade > 0) {
          iade = await repos.returns.recordRefund({
            id: this.ids.uuid(),
            orderId: talep.orderId,
            packageId: talep.packageId,
            warrantyClaimId: talep.id,
            amountCents: iade,
            kind: "warranty"
          });
        }
      }
      const guncel = await repos.warranty.resolve(talep.id, resolution, note, iade);

      await repos.outbox.add(
        domainEvent(EventTypes.WARRANTY_RESOLVED, "warranty", talep.id, {
          reference: talep.reference,
          orderNumber: talep.orderNumber,
          storeId,
          userId: talep.userId,
          email: talep.contactEmail,
          fullName: talep.contactFullName,
          productName: talep.productName,
          resolution,
          storeNote: note,
          refundCents: iade
        })
      );
      await repos.audit.record({
        actorId: context.actorId ?? null,
        action: `warranty.resolved.${resolution}`,
        resourceType: "warranty_claim",
        resourceId: talep.id,
        context
      });
      return guncel;
    });

    if (resolution === WarrantyResolution.REPLACED) await this.cache.deleteByPrefix("catalog:");
    return sonuc;
  }
}
