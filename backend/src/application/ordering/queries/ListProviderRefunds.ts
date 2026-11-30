"use strict";

import { Query, type Handler } from "../../shared/cqrs/Message";
import { optionalEnum } from "../../../domain/shared/guards";
import { assertCan, type UseCaseContext } from "../../shared/authorize";
import type { ProviderRefundReadModel, Row } from "../../shared/contracts";

export class ListProviderRefundsQuery extends Query {
  readonly filters: { status?: unknown; page?: unknown };

  constructor(input?: { filters?: { status?: unknown; page?: unknown } }) {
    super();
    this.filters = input?.filters ?? {};
  }
}

/**
 * Sağlayıcıya iletilen iadeler (yönetim); incelemede ve başarısız olanlar önce.
 */
export class ListProviderRefundsHandler implements Handler<ListProviderRefundsQuery, Row, UseCaseContext> {
  private readonly readModel: ProviderRefundReadModel;

  constructor({ providerRefundReadModel }: { providerRefundReadModel: ProviderRefundReadModel }) {
    this.readModel = providerRefundReadModel;
  }

  async handle({ filters }: ListProviderRefundsQuery, context: UseCaseContext = {}): Promise<Row> {
    assertCan(context, "order:refund");
    const status = optionalEnum(filters.status, ["pending", "processing", "succeeded", "failed", "needs_review"] as const, "Durum");
    const page = Math.max(1, Number(filters.page) || 1);
    const pageSize = 50;
    const { items, total } = await this.readModel.list({ status, limit: pageSize, offset: (page - 1) * pageSize });
    return { items, total, page, pages: Math.max(1, Math.ceil(total / pageSize)) };
  }
}
