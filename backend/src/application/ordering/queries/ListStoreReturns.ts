"use strict";

import { Query, type Handler } from "../../shared/cqrs/Message";
import { requireUuid } from "../../../domain/shared/guards";
import { ReturnStatus } from "../../../domain/ordering/ReturnRequest";
import { assertCan, type UseCaseContext } from "../../shared/authorize";
import type { ReturnReadModel, Row } from "../../shared/contracts";

export class ListStoreReturnsQuery extends Query {
  readonly storeId: string;
  readonly filters: { status?: unknown; page?: unknown; pageSize?: unknown };

  constructor(input?: { storeId?: string; filters?: { status?: unknown; page?: unknown; pageSize?: unknown } }) {
    super();
    this.storeId = input?.storeId as string;
    this.filters = input?.filters ?? {};
  }
}

/** Mağazanın iade talepleri; açık olanlar (bekleyen, onaylanan) önce. */
export class ListStoreReturnsHandler implements Handler<ListStoreReturnsQuery, Row, UseCaseContext> {
  private readonly readModel: ReturnReadModel;

  constructor({ returnReadModel }: { returnReadModel: ReturnReadModel }) {
    this.readModel = returnReadModel;
  }

  handle({ storeId, filters }: ListStoreReturnsQuery, context: UseCaseContext = {}): Promise<Row> {
    requireUuid(storeId, "Mağaza numarası");
    assertCan(context, "order:read", { storeId });
    const page = Math.max(1, Number(filters.page) || 1);
    const pageSize = Math.min(100, Math.max(1, Number(filters.pageSize) || 20));
    const status = (Object.values(ReturnStatus) as unknown[]).includes(filters.status) ? filters.status : null;
    return this.readModel.listForStore(storeId, { status, limit: pageSize, offset: (page - 1) * pageSize, page, pageSize });
  }
}
