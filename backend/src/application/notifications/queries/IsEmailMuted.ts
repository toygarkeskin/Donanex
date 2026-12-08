"use strict";

import { Query, type Handler } from "../../shared/cqrs/Message";
import type { UseCaseContext } from "../../shared/authorize";
import type { NotificationReadModel } from "../../shared/contracts";
import { topicOf } from "../../../domain/notifications/Preferences";

export class IsEmailMutedQuery extends Query {
  readonly email: string;
  readonly kind: string;

  constructor(input?: { email?: string; kind?: string }) {
    super();
    this.email = input?.email ?? "";
    this.kind = input?.kind ?? "";
  }
}

/**
 * Bu adres bu türden e-postayı kapatmış mı?
 *
 * Çağıran worker'daki e-posta tüketicisi; HTTP rotası yok. Üyesi olmayan
 * adres (misafir sipariş) için her zaman "hayır".
 */
export class IsEmailMutedHandler implements Handler<IsEmailMutedQuery, { muted: boolean }, UseCaseContext> {
  private readonly readModel: NotificationReadModel;

  constructor({ notificationReadModel }: { notificationReadModel: NotificationReadModel }) {
    this.readModel = notificationReadModel;
  }

  async handle({ email, kind }: IsEmailMutedQuery): Promise<{ muted: boolean }> {
    const topic = topicOf(kind);
    return { muted: topic ? await this.readModel.emailMuted(email, topic) : false };
  }
}
