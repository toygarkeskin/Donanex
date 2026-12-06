"use strict";

import { Query, type Handler } from "../../shared/cqrs/Message";
import { UnauthorizedError } from "../../../domain/shared/errors";
import type { CatalogReadModel, Row } from "../../shared/contracts";

export class ListFavoritesQuery extends Query {
  readonly userId: string | null;

  constructor(input?: { userId?: string | null }) {
    super();
    this.userId = input?.userId ?? null;
  }
}

/** Oturumdaki kullanıcının favori ürünleri (vitrin kartı biçiminde, en son eklenen önce). Satıştan kalkan ürünler görünmez. */
export class ListFavoritesHandler implements Handler<ListFavoritesQuery, Row> {
  private readonly readModel: CatalogReadModel;

  constructor({ catalogReadModel }: { catalogReadModel: CatalogReadModel }) {
    this.readModel = catalogReadModel;
  }

  async handle({ userId }: ListFavoritesQuery): Promise<Row> {
    if (!userId) throw new UnauthorizedError("Giriş yapmanız gerekiyor.");
    const items = await this.readModel.listFavorites(userId);
    return { items, total: items.length };
  }
}
