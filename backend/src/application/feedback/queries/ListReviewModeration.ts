"use strict";

import { Query, type Handler } from "../../shared/cqrs/Message";
import { ValidationError } from "../../../domain/shared/errors";
import { isUuid } from "../../../domain/shared/guards";
import { isReviewStatus } from "../../../domain/feedback/ReviewModeration";
import { assertCan, type UseCaseContext } from "../../shared/authorize";
import type { FeedbackReadModel, Row } from "../../shared/contracts";

export type Filters = { page?: unknown; pageSize?: unknown; status?: unknown; productId?: unknown; replied?: unknown };

export const paging = (f: Filters) => {
  const page = Math.max(1, Number(f.page) || 1);
  const pageSize = Math.min(50, Math.max(1, Number(f.pageSize) || 20));
  return { limit: pageSize, offset: (page - 1) * pageSize, page, pageSize };
};

export class ListReviewModerationQuery extends Query {
  readonly filters: Filters;
  constructor(input?: { filters?: Filters }) {
    super();
    this.filters = input?.filters ?? {};
  }
}

/** Yönetici moderasyon listesi (`review:moderate`): durum ve ürün süzgeci. */
export class ListReviewModerationHandler implements Handler<ListReviewModerationQuery, Row, UseCaseContext> {
  private readonly readModel: FeedbackReadModel;
  constructor({ feedbackReadModel }: { feedbackReadModel: FeedbackReadModel }) {
    this.readModel = feedbackReadModel;
  }

  handle({ filters }: ListReviewModerationQuery, context: UseCaseContext = {}): Promise<Row> {
    assertCan(context, "review:moderate");
    const status = typeof filters.status === "string" && filters.status ? filters.status : undefined;
    if (status && !isReviewStatus(status)) throw new ValidationError("Durum geçersiz.");
    const productId = typeof filters.productId === "string" && filters.productId ? filters.productId : undefined;
    if (productId && !isUuid(productId)) throw new ValidationError("Ürün numarası geçersiz.");
    return this.readModel.listReviewsForModeration({ status, productId }, paging(filters));
  }
}
