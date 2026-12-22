"use strict";

import { Query, type Handler } from "../../shared/cqrs/Message";
import { requireUuid } from "../../../domain/shared/guards";
import { evaluateReviewEligibility, REVIEW_MESSAGES } from "../../../domain/feedback/ReviewEligibility";
import type { FeedbackReadModel, Row } from "../../shared/contracts";

export class GetReviewEligibilityQuery extends Query {
  readonly productId: string;
  readonly userId: string | null;

  constructor(input?: { productId?: string; userId?: string | null }) {
    super();
    this.productId = input?.productId as string;
    this.userId = input?.userId ?? null;
  }
}

/**
 * "Bu ürüne yorum yazabilir miyim?" Yazma işlemiyle AYNI kural
 * (ReviewEligibility) kullanılır; arayüz yalnızca bu yanıtı gösterir.
 * Zaten yorumu olan kişi düzenleyebilir (hasReview); kendi puanı ve metni
 * (review) yalnızca kendisine döner, düzenleme formu bununla dolar.
 */
export class GetReviewEligibilityHandler implements Handler<GetReviewEligibilityQuery, Row> {
  private readonly readModel: FeedbackReadModel;

  constructor({ feedbackReadModel }: { feedbackReadModel: FeedbackReadModel }) {
    this.readModel = feedbackReadModel;
  }

  async handle({ productId, userId }: GetReviewEligibilityQuery): Promise<Row> {
    requireUuid(productId, "Ürün numarası");
    if (!userId) return { canReview: false, hasReview: false, reason: "no_purchase", message: REVIEW_MESSAGES.no_purchase };
    const { candidates, ownReview } = await this.readModel.reviewEligibility(userId, productId);
    if (ownReview)
      return {
        canReview: true,
        hasReview: true,
        reason: "ok",
        message: "Yorumunuzu düzenleyebilirsiniz.",
        review: { rating: ownReview.rating, body: ownReview.body }
      };
    const hak = evaluateReviewEligibility(candidates);
    return { canReview: hak.eligible, hasReview: false, reason: hak.reason, message: hak.message };
  }
}
