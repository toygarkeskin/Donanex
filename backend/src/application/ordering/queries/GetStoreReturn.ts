"use strict";

import { Query, type Handler } from "../../shared/cqrs/Message";
import { NotFoundError } from "../../../domain/shared/errors";
import { requireUuid } from "../../../domain/shared/guards";
import { returnReference } from "../../../domain/ordering/ReturnRequest";
import { assertCan, type UseCaseContext } from "../../shared/authorize";
import type { ReturnReadModel, Row } from "../../shared/contracts";

export class GetStoreReturnQuery extends Query {
  readonly storeId: string;
  readonly returnRef: unknown;

  constructor(input?: { storeId?: string; returnRef?: unknown }) {
    super();
    this.storeId = input?.storeId as string;
    this.returnRef = input?.returnRef;
  }
}

/** Mağaza yalnızca KENDİ iade taleplerini görür: mağaza kimliği sorgunun parçası. */
export class GetStoreReturnHandler implements Handler<GetStoreReturnQuery, Row, UseCaseContext> {
  private readonly readModel: ReturnReadModel;

  constructor({ returnReadModel }: { returnReadModel: ReturnReadModel }) {
    this.readModel = returnReadModel;
  }

  async handle({ storeId, returnRef }: GetStoreReturnQuery, context: UseCaseContext = {}): Promise<Row> {
    requireUuid(storeId, "Mağaza numarası");
    const ref = returnReference(returnRef);
    assertCan(context, "order:read", { storeId });
    const talep = await this.readModel.getForStore(ref, storeId);
    if (!talep) throw new NotFoundError("İade talebi bulunamadı.");
    return talep;
  }
}
