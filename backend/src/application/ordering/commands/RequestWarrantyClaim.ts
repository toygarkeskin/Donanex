"use strict";

import { Command, type Handler } from "../../shared/cqrs/Message";
import { ConflictError, NotFoundError } from "../../../domain/shared/errors";
import { requireUuid } from "../../../domain/shared/guards";
import { PackageStatus } from "../../../domain/ordering/OrderStatus";
import { assertWithinWarranty, validateWarrantyClaim } from "../../../domain/ordering/WarrantyClaim";
import { EventTypes, domainEvent } from "../../../domain/shared/DomainEvent";
import type { UseCaseContext } from "../../shared/authorize";
import type { Clock, IdGenerator, Row, UnitOfWork } from "../../shared/contracts";

export class RequestWarrantyClaimCommand extends Command {
  readonly userId: string;
  readonly packageId: string;
  readonly data: { productId?: unknown; quantity?: unknown; description?: unknown };

  constructor(input?: {
    userId?: string;
    packageId?: unknown;
    data?: { productId?: unknown; quantity?: unknown; description?: unknown };
  }) {
    super();
    this.userId = input?.userId as string;
    this.packageId = input?.packageId as string;
    this.data = input?.data ?? {};
  }
}

/**
 * Müşteri teslim aldığı üründe arıza için garanti talebi açar. Paket satırı
 * kilitleniyor: aynı ürün için aynı anda iki talep açılmasın (ayrıca
 * veritabanında ürün başına tek açık talep kuralı var).
 */
export class RequestWarrantyClaimHandler implements Handler<RequestWarrantyClaimCommand, Row, UseCaseContext> {
  private readonly unitOfWork: UnitOfWork;
  private readonly clock: Clock;
  private readonly ids: IdGenerator;

  constructor({ unitOfWork, clock, ids }: { unitOfWork: UnitOfWork; clock: Clock; ids: IdGenerator }) {
    this.unitOfWork = unitOfWork;
    this.clock = clock;
    this.ids = ids;
  }

  async handle({ userId, packageId, data }: RequestWarrantyClaimCommand, context: UseCaseContext = {}): Promise<Row> {
    requireUuid(userId, "Kullanıcı");
    requireUuid(packageId, "Paket numarası");

    return this.unitOfWork.run(async (repos) => {
      const pkg = await repos.returns.lockPackageForUser(packageId, userId);
      if (!pkg) throw new NotFoundError("Paket bulunamadı.");
      if (pkg.status !== PackageStatus.DELIVERED) {
        throw new ConflictError("Garanti talebi yalnızca teslim edilmiş paketteki ürün için açılabilir.");
      }
      assertWithinWarranty(pkg.deliveredAt ? new Date(pkg.deliveredAt) : null, this.clock.now());

      const kalemler = await repos.warranty.listClaimableItems(pkg.id);
      const kalan = new Map(
        kalemler.map((k) => [k.productId as string, Math.max(0, k.purchased - k.returned - k.openClaims)])
      );
      const talep = validateWarrantyClaim(data, kalan);
      const urun = kalemler.find((k) => k.productId === talep.productId)!;

      const id = this.ids.uuid();
      const reference = await repos.warranty.nextReference();
      await repos.warranty.create({
        id,
        reference,
        orderId: pkg.orderId,
        packageId: pkg.id,
        storeId: pkg.storeId,
        userId,
        productId: talep.productId,
        productName: urun.productName,
        unitPriceCents: urun.unitPriceCents,
        quantity: talep.quantity,
        description: talep.description
      });

      await repos.outbox.add(
        domainEvent(EventTypes.WARRANTY_REQUESTED, "warranty", id, {
          reference,
          orderNumber: pkg.orderNumber,
          storeId: pkg.storeId,
          userId,
          email: pkg.contactEmail,
          fullName: pkg.contactFullName,
          productName: urun.productName,
          quantity: talep.quantity
        })
      );
      await repos.audit.record({
        actorId: userId,
        action: "warranty.requested",
        resourceType: "warranty_claim",
        resourceId: id,
        context
      });
      return { id, reference, status: "requested" };
    });
  }
}
