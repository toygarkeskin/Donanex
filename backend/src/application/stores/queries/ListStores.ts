"use strict";

import { Query, type Handler } from "../../shared/cqrs/Message";
import type { Row, StoreReadModel } from "../../shared/contracts";

export interface StoreFilters {
  q?: unknown;
  page?: unknown;
  pageSize?: unknown;
}

export class ListStoresQuery extends Query {
  readonly filters: StoreFilters;

  constructor(filters: StoreFilters = {}) {
    super();
    this.filters = filters;
  }
}

/** Vitrindeki mağaza listesi, sayfa sayfa — yalnızca onaylı ve aktif mağazalar. */
export class ListStoresHandler implements Handler<ListStoresQuery, Row> {
  private readonly readModel: StoreReadModel;

  constructor({ storeReadModel }: { storeReadModel: StoreReadModel }) {
    this.readModel = storeReadModel;
  }

  handle({ filters }: ListStoresQuery): Promise<Row> {
    // Üst sınırlar: aşırı büyük sayı veritabanına taşma hatası olarak dönmesin.
    const page = Math.min(100_000, Math.max(1, Math.floor(Number(filters.page) || 1)));
    const pageSize = Math.min(100, Math.max(1, Math.floor(Number(filters.pageSize) || 50)));
    return this.readModel.listPublic({
      search: typeof filters.q === "string" ? filters.q.trim().slice(0, 100) : "",
      limit: pageSize,
      offset: (page - 1) * pageSize,
      page,
      pageSize
    });
  }
}
