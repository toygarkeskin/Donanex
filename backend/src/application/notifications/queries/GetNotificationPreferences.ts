"use strict";

import { Query, type Handler } from "../../shared/cqrs/Message";
import type { UseCaseContext } from "../../shared/authorize";
import type { NotificationReadModel } from "../../shared/contracts";
import { toPreferences, type TopicPreference } from "../../../domain/notifications/Preferences";

export class GetNotificationPreferencesQuery extends Query {
  readonly userId: string;

  constructor(input?: { userId?: string }) {
    super();
    this.userId = input?.userId ?? "";
  }
}

export class GetNotificationPreferencesHandler
  implements Handler<GetNotificationPreferencesQuery, { topics: TopicPreference[] }, UseCaseContext>
{
  private readonly readModel: NotificationReadModel;

  constructor({ notificationReadModel }: { notificationReadModel: NotificationReadModel }) {
    this.readModel = notificationReadModel;
  }

  async handle({ userId }: GetNotificationPreferencesQuery): Promise<{ topics: TopicPreference[] }> {
    return { topics: toPreferences(await this.readModel.mutes(userId)) };
  }
}
