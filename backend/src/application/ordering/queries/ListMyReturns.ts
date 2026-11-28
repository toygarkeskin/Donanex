"use strict";

import { Query, type Handler } from "../../shared/cqrs/Message";
import { requireUuid } from "../../../domain/shared/guards";
import type { ReturnReadModel, Row } from "../../shared/contracts";

export class ListMyReturnsQuery extends Query {
  readonly userId: string;
  readonly filters: { page?: unknown; pageSize?: unknown };

  constructor(input?: { userId?: string; filters?: { page?: unknown; pageSize?: unknown } }) {
    super();
    this.userId = input?.userId as string;
    this.filters = input?.filters ?? {};
  }
}

/** Müşterinin bütün iade talepleri (en yenisi önce). */
export class ListMyReturnsHandler implements Handler<ListMyReturnsQuery, Row> {
  private readonly readModel: ReturnReadModel;

  constructor({ returnReadModel }: { returnReadModel: ReturnReadModel }) {
    this.readModel = returnReadModel;
  }

  handle({ userId, filters }: ListMyReturnsQuery): Promise<Row> {
    requireUuid(userId, "Kullanıcı");
    const page = Math.max(1, Number(filters.page) || 1);
    const pageSize = Math.min(50, Math.max(1, Number(filters.pageSize) || 20));
    return this.readModel.listForUser(userId, { limit: pageSize, offset: (page - 1) * pageSize, page, pageSize });
  }
}
