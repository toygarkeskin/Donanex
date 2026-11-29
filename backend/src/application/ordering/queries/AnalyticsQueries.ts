"use strict";

import { Query, type Handler } from "../../shared/cqrs/Message";
import { requireUuid } from "../../../domain/shared/guards";
import { ValidationError } from "../../../domain/shared/errors";
import { assertCan, type UseCaseContext } from "../../shared/authorize";
import type { AnalyticsReadModel, Row } from "../../shared/contracts";

/** Dönem: 7, 30 ya da 90 gün (varsayılan 30). */
export function analyticsDays(value: unknown): number {
  if (value === undefined || value === null || value === "") return 30;
  const n = Number(value);
  if (![7, 30, 90].includes(n)) throw new ValidationError("Dönem 7, 30 ya da 90 gün olmalı.");
  return n;
}

export class GetStoreAnalyticsQuery extends Query {
  readonly storeId: string;
  readonly days: unknown;

  constructor(input?: { storeId?: string; days?: unknown }) {
    super();
    this.storeId = input?.storeId as string;
    this.days = input?.days;
  }
}

/** Mağaza analitiği: sipariş görebilen (çalışan dahil) görür; müşteri kişisel verisi yok. */
export class GetStoreAnalyticsHandler implements Handler<GetStoreAnalyticsQuery, Row, UseCaseContext> {
  private readonly readModel: AnalyticsReadModel;

  constructor({ analyticsReadModel }: { analyticsReadModel: AnalyticsReadModel }) {
    this.readModel = analyticsReadModel;
  }

  handle({ storeId, days }: GetStoreAnalyticsQuery, context: UseCaseContext = {}): Promise<Row> {
    requireUuid(storeId, "Mağaza numarası");
    assertCan(context, "order:read", { storeId });
    return this.readModel.storeAnalytics(storeId, analyticsDays(days));
  }
}

export class GetPlatformAnalyticsQuery extends Query {
  readonly days: unknown;

  constructor(input?: { days?: unknown }) {
    super();
    this.days = input?.days;
  }
}

export class GetPlatformAnalyticsHandler implements Handler<GetPlatformAnalyticsQuery, Row, UseCaseContext> {
  private readonly readModel: AnalyticsReadModel;

  constructor({ analyticsReadModel }: { analyticsReadModel: AnalyticsReadModel }) {
    this.readModel = analyticsReadModel;
  }

  handle({ days }: GetPlatformAnalyticsQuery, context: UseCaseContext = {}): Promise<Row> {
    assertCan(context, "order:read");
    return this.readModel.platformAnalytics(analyticsDays(days));
  }
}
