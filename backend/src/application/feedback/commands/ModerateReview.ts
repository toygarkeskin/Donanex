"use strict";

import { Command, type Handler } from "../../shared/cqrs/Message";
import { NotFoundError } from "../../../domain/shared/errors";
import { requireUuid } from "../../../domain/shared/guards";
import { EventTypes, domainEvent } from "../../../domain/shared/DomainEvent";
import { MODERATION_REASONS, decideModeration, type ModerationReason } from "../../../domain/feedback/ReviewModeration";
import { assertCan, type UseCaseContext } from "../../shared/authorize";
import type { Row, UnitOfWork } from "../../shared/contracts";

export class ModerateReviewCommand extends Command {
  readonly reviewId: string;
  readonly action: unknown;
  readonly reason: unknown;

  constructor(input?: { reviewId?: string; action?: unknown; reason?: unknown }) {
    super();
    this.reviewId = input?.reviewId as string;
    this.action = input?.action;
    this.reason = input?.reason;
  }
}

/**
 * Yönetici yorumu reddeder, gizler ya da yayına alır (`review:moderate`, global).
 *
 * Geçiş kuralı domain'de tek yerde (geçersiz geçiş 409); reddet/gizle için
 * tanımlı gerekçe zorunlu, "düşük puan" gerekçe değildir. Karar denetim
 * kaydına yazılır ve yorum sahibine bildirim gider.
 */
export class ModerateReviewHandler implements Handler<ModerateReviewCommand, Row, UseCaseContext> {
  private readonly unitOfWork: UnitOfWork;

  constructor({ unitOfWork }: { unitOfWork: UnitOfWork }) {
    this.unitOfWork = unitOfWork;
  }

  async handle({ reviewId, action, reason }: ModerateReviewCommand, context: UseCaseContext = {}): Promise<Row> {
    assertCan(context, "review:moderate");
    requireUuid(reviewId, "Yorum numarası");
    const actorId = (context.actorId as string | null) ?? null;

    return this.unitOfWork.run(async (repos) => {
      const review = await repos.feedback.lockReviewForModeration(reviewId);
      if (!review) throw new NotFoundError("Yorum bulunamadı.");

      const decision = decideModeration(review.status, action, reason);
      await repos.feedback.setReviewStatus({
        reviewId,
        status: decision.to,
        reason: decision.reason,
        moderatedBy: actorId
      });
      await repos.audit.record({
        actorId,
        action: "review.moderated",
        resourceType: "review",
        resourceId: reviewId,
        metadata: { from: review.status, to: decision.to, reason: decision.reason, productId: review.productId },
        context
      });
      if (review.userId) {
        await repos.outbox.add(
          domainEvent(EventTypes.REVIEW_MODERATED, "product", review.productId as string, {
            reviewId,
            userId: review.userId,
            productName: review.productName,
            status: decision.to,
            reasonLabel: decision.reason ? MODERATION_REASONS[decision.reason as ModerationReason] : null
          })
        );
      }
      return { id: reviewId, status: decision.to, reason: decision.reason };
    });
  }
}
