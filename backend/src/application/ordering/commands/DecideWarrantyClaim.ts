"use strict";

import { Command, type Handler } from "../../shared/cqrs/Message";
import { NotFoundError, ValidationError } from "../../../domain/shared/errors";
import { requireUuid } from "../../../domain/shared/guards";
import {
  WarrantyStatus,
  assertWarrantyTransition,
  warrantyReference,
  type WarrantyStatusKind
} from "../../../domain/ordering/WarrantyClaim";
import { EventTypes, domainEvent } from "../../../domain/shared/DomainEvent";
import { assertCan, type UseCaseContext } from "../../shared/authorize";
import type { Row, UnitOfWork } from "../../shared/contracts";

export class DecideWarrantyClaimCommand extends Command {
  readonly storeId: string;
  readonly claimRef: unknown;
  readonly decision: unknown;
  readonly note: unknown;

  constructor(input?: { storeId?: string; claimRef?: unknown; decision?: unknown; note?: unknown }) {
    super();
    this.storeId = input?.storeId as string;
    this.claimRef = input?.claimRef;
    this.decision = input?.decision;
    this.note = input?.note;
  }
}

/**
 * Mağaza garanti talebini kabul eder (müşteri ürünü gönderir) ya da
 * gerekçeyle reddeder (ör. kullanıcı hatası, garanti dışı hasar).
 */
export class DecideWarrantyClaimHandler implements Handler<DecideWarrantyClaimCommand, Row, UseCaseContext> {
  private readonly unitOfWork: UnitOfWork;

  constructor({ unitOfWork }: { unitOfWork: UnitOfWork }) {
    this.unitOfWork = unitOfWork;
  }

  async handle({ storeId, claimRef, decision, note }: DecideWarrantyClaimCommand, context: UseCaseContext = {}): Promise<Row> {
    requireUuid(storeId, "Mağaza numarası");
    const ref = warrantyReference(claimRef);
    if (decision !== "approve" && decision !== "reject") throw new ValidationError("Karar kabul ya da ret olmalı.");
    assertCan(context, "order:refund", { storeId });

    let storeNote: string | null = null;
    if (note !== undefined && note !== null && note !== "") {
      if (typeof note !== "string" || note.trim().length > 1000) throw new ValidationError("Not en fazla 1000 karakter olabilir.");
      storeNote = note.trim() || null;
    }
    if (decision === "reject" && !storeNote) throw new ValidationError("Reddetme gerekçesini yazın; müşteriye iletilecek.");
    const status: WarrantyStatusKind = decision === "approve" ? WarrantyStatus.APPROVED : WarrantyStatus.REJECTED;

    return this.unitOfWork.run(async (repos) => {
      const talep = await repos.warranty.lockForStore(ref, storeId);
      if (!talep) throw new NotFoundError("Garanti talebi bulunamadı.");
      assertWarrantyTransition(talep.status, status);
      const guncel = await repos.warranty.decide(talep.id, status, storeNote);

      await repos.outbox.add(
        domainEvent(
          status === WarrantyStatus.APPROVED ? EventTypes.WARRANTY_APPROVED : EventTypes.WARRANTY_REJECTED,
          "warranty",
          talep.id,
          {
            reference: talep.reference,
            orderNumber: talep.orderNumber,
            storeId,
            userId: talep.userId,
            email: talep.contactEmail,
            fullName: talep.contactFullName,
            productName: talep.productName,
            storeNote
          }
        )
      );
      await repos.audit.record({
        actorId: context.actorId ?? null,
        action: `warranty.${status}`,
        resourceType: "warranty_claim",
        resourceId: talep.id,
        context
      });
      return guncel;
    });
  }
}
