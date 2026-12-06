"use strict";

import { Query, type Handler } from "../../shared/cqrs/Message";
import { ValidationError } from "../../../domain/shared/errors";
import { isUuid } from "../../../domain/shared/guards";
import { assertCan, type UseCaseContext } from "../../shared/authorize";
import type { FeedbackReadModel, Row } from "../../shared/contracts";

import { paging, type Filters } from "./ListReviewModeration";

export class ListStoreReviewsQuery extends Query {
  readonly storeId: string;
  readonly filters: Filters;
  constructor(input?: { storeId?: string; filters?: Filters }) {
    super();
    this.storeId = input?.storeId as string;
    this.filters = input?.filters ?? {};
  }
}

/** Mağaza paneli: yalnız o mağazanın ürünlerinin yayındaki yorumları (`review:read`, mağaza kapsamı). */
export class ListStoreReviewsHandler implements Handler<ListStoreReviewsQuery, Row, UseCaseContext> {
  private readonly readModel: FeedbackReadModel;
  constructor({ feedbackReadModel }: { feedbackReadModel: FeedbackReadModel }) {
    this.readModel = feedbackReadModel;
  }

  handle({ storeId, filters }: ListStoreReviewsQuery, context: UseCaseContext = {}): Promise<Row> {
    if (!isUuid(storeId)) throw new ValidationError("Mağaza numarası geçersiz.");
    assertCan(context, "review:read", { storeId });
    const replied = filters.replied === "true" ? true : filters.replied === "false" ? false : undefined;
    return this.readModel.listStoreReviews(storeId, { replied }, paging(filters));
  }
}
