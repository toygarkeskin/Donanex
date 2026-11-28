"use strict";

import { Command, type Handler } from "../../shared/cqrs/Message";
import { NotFoundError, ValidationError } from "../../../domain/shared/errors";
import { requireUuid } from "../../../domain/shared/guards";
import { ReturnStatus, assertReturnTransition, returnReference, type ReturnStatusKind } from "../../../domain/ordering/ReturnRequest";
import { EventTypes, domainEvent } from "../../../domain/shared/DomainEvent";
import { assertCan, type UseCaseContext } from "../../shared/authorize";
import type { Row, UnitOfWork } from "../../shared/contracts";

export class DecideReturnCommand extends Command {
  readonly storeId: string;
  readonly returnRef: unknown;
  readonly decision: unknown;
  readonly note: unknown;

  constructor(input?: { storeId?: string; returnRef?: unknown; decision?: unknown; note?: unknown }) {
    super();
    this.storeId = input?.storeId as string;
    this.returnRef = input?.returnRef;
    this.decision = input?.decision;
    this.note = input?.note;
  }
}

/**
 * Mağaza talebi onaylar ya da reddeder. Ret gerekçesi zorunlu: müşteri
 * neden reddedildiğini e-postada görüyor. Onayda not isteğe bağlı (ör. kargo
 * talimatı).
 */
export class DecideReturnHandler implements Handler<DecideReturnCommand, Row, UseCaseContext> {
  private readonly unitOfWork: UnitOfWork;

  constructor({ unitOfWork }: { unitOfWork: UnitOfWork }) {
    this.unitOfWork = unitOfWork;
  }

  async handle({ storeId, returnRef, decision, note }: DecideReturnCommand, context: UseCaseContext = {}): Promise<Row> {
    requireUuid(storeId, "Mağaza numarası");
    const ref = returnReference(returnRef);
    if (decision !== "approve" && decision !== "reject") throw new ValidationError("Karar onay ya da ret olmalı.");
    assertCan(context, "order:refund", { storeId });

    let storeNote: string | null = null;
    if (note !== undefined && note !== null && note !== "") {
      if (typeof note !== "string" || note.trim().length > 500) throw new ValidationError("Not en fazla 500 karakter olabilir.");
      storeNote = note.trim() || null;
    }
    if (decision === "reject" && !storeNote) throw new ValidationError("Reddetme gerekçesini yazın; müşteriye iletilecek.");

    const status: ReturnStatusKind = decision === "approve" ? ReturnStatus.APPROVED : ReturnStatus.REJECTED;

    return this.unitOfWork.run(async (repos) => {
      const talep = await repos.returns.lockForStore(ref, storeId);
      if (!talep) throw new NotFoundError("İade talebi bulunamadı.");
      assertReturnTransition(talep.status, status);
      const guncel = await repos.returns.decide(talep.id, status, storeNote);

      await repos.outbox.add(
        domainEvent(status === ReturnStatus.APPROVED ? EventTypes.RETURN_APPROVED : EventTypes.RETURN_REJECTED, "return", talep.id, {
          reference: talep.reference,
          orderNumber: talep.orderNumber,
          storeId,
          userId: talep.userId,
          email: talep.contactEmail,
          fullName: talep.contactFullName,
          storeNote
        })
      );
      await repos.audit.record({
        actorId: context.actorId ?? null,
        action: `return.${status}`,
        resourceType: "return_request",
        resourceId: talep.id,
        context
      });
      return guncel;
    });
  }
}
