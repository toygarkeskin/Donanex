"use strict";

import { Command, type Handler } from "../../shared/cqrs/Message";
import { ConflictError, NotFoundError, UnauthorizedError, ValidationError } from "../../../domain/shared/errors";
import { requireUuid } from "../../../domain/shared/guards";
import { ReviewStatus, decideReport, parseReason } from "../../../domain/feedback/ReviewModeration";
import type { UseCaseContext } from "../../shared/authorize";
import type { IdGenerator, Row, UnitOfWork } from "../../shared/contracts";

export class ReportReviewCommand extends Command {
  readonly productId: string;
  readonly reviewId: string;
  readonly userId: string;
  readonly reason: unknown;

  constructor(input?: { productId?: string; reviewId?: string; userId?: string; reason?: unknown }) {
    super();
    this.productId = input?.productId as string;
    this.reviewId = input?.reviewId as string;
    this.userId = input?.userId as string;
    this.reason = input?.reason;
  }
}

/**
 * Giriş yapmış müşteri bir yorumu raporlar. Kişi başına yorum başına TEK rapor
 * (ikincisi 409); kendi yorumunu raporlayamaz. Yayındaki yorum `reported`
 * olur ve moderasyon kuyruğuna düşer; zaten `reported` ise yalnız rapor eklenir.
 * Hız sınırı rota katmanında.
 */
export class ReportReviewHandler implements Handler<ReportReviewCommand, Row, UseCaseContext> {
  private readonly unitOfWork: UnitOfWork;
  private readonly ids: IdGenerator;

  constructor({ unitOfWork, ids }: { unitOfWork: UnitOfWork; ids: IdGenerator }) {
    this.unitOfWork = unitOfWork;
    this.ids = ids;
  }

  async handle({ productId, reviewId, userId, reason }: ReportReviewCommand, context: UseCaseContext = {}): Promise<Row> {
    if (!userId) throw new UnauthorizedError("Raporlamak için giriş yapmalısınız.");
    requireUuid(productId, "Ürün numarası");
    requireUuid(reviewId, "Yorum numarası");
    const gerekce = parseReason(reason);

    return this.unitOfWork.run(async (repos) => {
      const review = await repos.feedback.lockReviewForModeration(reviewId);
      if (!review || review.productId !== productId) throw new NotFoundError("Yorum bulunamadı.");
      if (review.userId === userId) throw new ValidationError("Kendi yorumunuzu raporlayamazsınız.");

      const already = review.status === ReviewStatus.REPORTED;
      // Yayında değilse (gizli, reddedilmiş, bekleyen) raporlanacak bir şey yok: kullanıcıya görünmez.
      if (!already && review.status !== ReviewStatus.PUBLISHED) throw new NotFoundError("Yorum bulunamadı.");
      const decision = already ? null : decideReport(review.status, gerekce);

      const added = await repos.feedback.addReviewReport({ id: this.ids.uuid(), reviewId, reporterId: userId, reason: gerekce });
      if (!added) throw new ConflictError("Bu yorumu zaten raporladınız.");
      if (decision) {
        await repos.feedback.setReviewStatus({ reviewId, status: decision.to, reason: null, moderatedBy: null });
      }
      await repos.audit.record({
        actorId: userId,
        action: "review.reported",
        resourceType: "review",
        resourceId: reviewId,
        metadata: { reason: gerekce, productId },
        context
      });
      return { id: reviewId, reported: true };
    });
  }
}
