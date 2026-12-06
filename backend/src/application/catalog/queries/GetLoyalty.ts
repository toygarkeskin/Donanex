"use strict";

import { Query, type Handler } from "../../shared/cqrs/Message";
import { UnauthorizedError } from "../../../domain/shared/errors";
import type { CatalogReadModel, Row } from "../../shared/contracts";

export class GetLoyaltyQuery extends Query {
  readonly userId: string | null;

  constructor(input?: { userId?: string | null }) {
    super();
    this.userId = input?.userId ?? null;
  }
}

/** Oturumdaki kullanıcının sadakat puanı: yalnız kendi bakiyesi ve hareketleri. */
export class GetLoyaltyHandler implements Handler<GetLoyaltyQuery, Row> {
  private readonly readModel: CatalogReadModel;

  constructor({ catalogReadModel }: { catalogReadModel: CatalogReadModel }) {
    this.readModel = catalogReadModel;
  }

  async handle({ userId }: GetLoyaltyQuery): Promise<Row> {
    if (!userId) throw new UnauthorizedError("Giriş yapmanız gerekiyor.");
    return this.readModel.loyaltySummary(userId);
  }
}
