"use strict";

import { Command, type Handler } from "../../shared/cqrs/Message";
import { NotFoundError } from "../../../domain/shared/errors";
import { orderReference } from "../../../domain/ordering/orderReference";
import { validateRiskReview } from "../../../domain/ordering/RiskScore";
import { assertCan, type UseCaseContext } from "../../shared/authorize";
import type { IdGenerator, Row, UnitOfWork } from "../../shared/contracts";

export class ReviewOrderRiskCommand extends Command {
  readonly orderRef: unknown;
  readonly data: Row;

  constructor(input?: { orderRef?: unknown; data?: Row }) {
    super();
    this.orderRef = input?.orderRef;
    this.data = input?.data ?? {};
  }
}

/**
 * Yönetici incelemesi: "meşru" (yanlış pozitif) ya da "şüpheli" (gerekçeyle).
 * Karar YALNIZCA kayıttır; siparişi iptal etmez, ödemeyi durdurmaz, hesabı
 * kapatmaz. Sonraki adım (müşteriyle iletişim, iptal) yine insanın işi.
 */
export class ReviewOrderRiskHandler implements Handler<ReviewOrderRiskCommand, Row, UseCaseContext> {
  private readonly unitOfWork: UnitOfWork;
  private readonly ids: IdGenerator;

  constructor({ unitOfWork, ids }: { unitOfWork: UnitOfWork; ids: IdGenerator }) {
    this.unitOfWork = unitOfWork;
    this.ids = ids;
  }

  async handle({ orderRef, data }: ReviewOrderRiskCommand, context: UseCaseContext = {}): Promise<Row> {
    const ref = orderReference(orderRef);
    const karar = validateRiskReview(data);
    assertCan(context, "order:refund");

    return this.unitOfWork.run(async (repos) => {
      const siparis = await repos.riskReviews.findOrder(ref);
      if (!siparis) throw new NotFoundError("Sipariş bulunamadı.");
      const kayit = await repos.riskReviews.record({
        id: this.ids.uuid(),
        orderId: siparis.id,
        reviewerId: context.actorId ?? null,
        ...karar
      });
      await repos.audit.record({
        actorId: context.actorId ?? null,
        action: `order.risk_reviewed.${karar.decision}`,
        resourceType: "order",
        resourceId: siparis.id,
        context
      });
      return { ...kayit, orderNumber: siparis.orderNumber };
    });
  }
}
