"use strict";

import { Query, type Handler } from "../../shared/cqrs/Message";
import { requireUuid } from "../../../domain/shared/guards";
import type { Row, UserReadModel } from "../../shared/contracts";

export class ListPasskeysQuery extends Query {
  readonly userId: string;

  constructor(input?: { userId?: string }) {
    super();
    this.userId = input?.userId as string;
  }
}

/** Kullanıcının kendi passkey'leri: ad, tür, eşitleniyor mu, son kullanım. Açık anahtar verilmez. */
export class ListPasskeysHandler implements Handler<ListPasskeysQuery, Row[]> {
  private readonly userReadModel: UserReadModel;

  constructor({ userReadModel }: { userReadModel: UserReadModel }) {
    this.userReadModel = userReadModel;
  }

  async handle({ userId }: ListPasskeysQuery): Promise<Row[]> {
    requireUuid(userId, "Kullanıcı");
    return this.userReadModel.listPasskeys(userId);
  }
}
