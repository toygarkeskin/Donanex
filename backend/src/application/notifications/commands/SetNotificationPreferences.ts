"use strict";

import { Command, type Handler } from "../../shared/cqrs/Message";
import type { UseCaseContext } from "../../shared/authorize";
import type { UnitOfWork } from "../../shared/contracts";
import { toMutes, toPreferences, type TopicPreference } from "../../../domain/notifications/Preferences";

export class SetNotificationPreferencesCommand extends Command {
  readonly userId: string;
  readonly topics: unknown;

  constructor(input?: { userId?: string; topics?: unknown }) {
    super();
    this.userId = input?.userId ?? "";
    this.topics = input?.topics;
  }
}

/** Kişi yalnız KENDİ tercihini yazar; userId rotada oturumdan gelir. */
export class SetNotificationPreferencesHandler
  implements Handler<SetNotificationPreferencesCommand, { topics: TopicPreference[] }, UseCaseContext>
{
  private readonly unitOfWork: UnitOfWork;

  constructor({ unitOfWork }: { unitOfWork: UnitOfWork }) {
    this.unitOfWork = unitOfWork;
  }

  async handle({ userId, topics }: SetNotificationPreferencesCommand): Promise<{ topics: TopicPreference[] }> {
    const mutes = toMutes(topics);
    await this.unitOfWork.run((repos) => repos.notifications.replaceMutes(userId, mutes));
    return { topics: toPreferences(mutes) };
  }
}
