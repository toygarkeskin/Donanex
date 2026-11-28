"use strict";

import { Command, type Handler } from "../../shared/cqrs/Message";
import { ConflictError, NotFoundError } from "../../../domain/shared/errors";
import { requireUuid } from "../../../domain/shared/guards";
import { PackageStatus } from "../../../domain/ordering/OrderStatus";
import { assertWithinReturnWindow, validateReturnRequest } from "../../../domain/ordering/ReturnRequest";
import { EventTypes, domainEvent } from "../../../domain/shared/DomainEvent";
import type { UseCaseContext } from "../../shared/authorize";
import type { Clock, IdGenerator, Row, UnitOfWork } from "../../shared/contracts";

export class RequestReturnCommand extends Command {
  readonly userId: string;
  readonly packageId: string;
  readonly data: { reason?: unknown; note?: unknown; items?: unknown };

  constructor(input?: { userId?: string; packageId?: unknown; data?: { reason?: unknown; note?: unknown; items?: unknown } }) {
    super();
    this.userId = input?.userId as string;
    this.packageId = input?.packageId as string;
    this.data = input?.data ?? {};
  }
}

/**
 * Müşteri teslim aldığı paketten iade ister.
 *
 * Paket satırı kilitleniyor: aynı paket için aynı anda iki talep açılıp
 * aynı ürünün iki kez iade istenmesi engelleniyor (ayrıca veritabanında
 * paket başına tek açık talep kuralı var).
 */
export class RequestReturnHandler implements Handler<RequestReturnCommand, Row, UseCaseContext> {
  private readonly unitOfWork: UnitOfWork;
  private readonly clock: Clock;
  private readonly ids: IdGenerator;

  constructor({ unitOfWork, clock, ids }: { unitOfWork: UnitOfWork; clock: Clock; ids: IdGenerator }) {
    this.unitOfWork = unitOfWork;
    this.clock = clock;
    this.ids = ids;
  }

  async handle({ userId, packageId, data }: RequestReturnCommand, context: UseCaseContext = {}): Promise<Row> {
    requireUuid(userId, "Kullanıcı");
    requireUuid(packageId, "Paket numarası");

    return this.unitOfWork.run(async (repos) => {
      const pkg = await repos.returns.lockPackageForUser(packageId, userId);
      if (!pkg) throw new NotFoundError("Paket bulunamadı.");
      if (pkg.status !== PackageStatus.DELIVERED) {
        throw new ConflictError("İade talebi yalnızca teslim edilmiş paket için açılabilir.");
      }
      assertWithinReturnWindow(pkg.deliveredAt ? new Date(pkg.deliveredAt) : null, this.clock.now());
      if (await repos.returns.hasOpen(pkg.id)) {
        throw new ConflictError("Bu paket için açık bir iade talebiniz var; sonuçlanmasını bekleyin.");
      }

      const kalemler = await repos.returns.listReturnableItems(pkg.id);
      const kalan = new Map(kalemler.map((k) => [k.productId as string, Math.max(0, k.purchased - k.claimed)]));
      const talep = validateReturnRequest(data, kalan);
      const fiyat = new Map(kalemler.map((k) => [k.productId as string, k]));

      const id = this.ids.uuid();
      const reference = await repos.returns.nextReference();
      const items = talep.lines.map((line) => ({
        productId: line.productId,
        productName: fiyat.get(line.productId)!.productName,
        unitPriceCents: fiyat.get(line.productId)!.unitPriceCents,
        quantity: line.quantity
      }));
      await repos.returns.create({
        id,
        reference,
        orderId: pkg.orderId,
        packageId: pkg.id,
        storeId: pkg.storeId,
        userId,
        reason: talep.reason,
        note: talep.note,
        items
      });

      await repos.outbox.add(
        domainEvent(EventTypes.RETURN_REQUESTED, "return", id, {
          reference,
          orderNumber: pkg.orderNumber,
          storeId: pkg.storeId,
          userId,
          email: pkg.contactEmail,
          fullName: pkg.contactFullName,
          reason: talep.reason,
          items: items.map((i) => ({ name: i.productName, quantity: i.quantity }))
        })
      );
      await repos.audit.record({
        actorId: userId,
        action: "return.requested",
        resourceType: "return_request",
        resourceId: id,
        context
      });
      return { id, reference, status: "requested" };
    });
  }
}
