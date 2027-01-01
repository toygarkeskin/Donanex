"use strict";

import { Command, type Handler } from "../../shared/cqrs/Message";
import { ConflictError, UnauthorizedError } from "../../../domain/shared/errors";
import { requirePushSubscription } from "../../../domain/notifications/PushEndpoint";
import type { UseCaseContext } from "../../shared/authorize";
import type { Clock, IdGenerator, Logger, PushSender, Row, UnitOfWork } from "../../shared/contracts";

interface Deps {
  unitOfWork: UnitOfWork;
  ids: IdGenerator;
  clock: Clock;
  pushSender: PushSender;
  logger: Logger;
}

export class SavePushSubscriptionCommand extends Command {
  readonly userId: string;
  readonly sessionId: string | null;
  readonly subscription: unknown;

  constructor(input?: { userId?: string; sessionId?: string | null; subscription?: unknown }) {
    super();
    this.userId = input?.userId ?? "";
    this.sessionId = input?.sessionId ?? null;
    this.subscription = input?.subscription;
  }
}

export class SavePushSubscriptionHandler implements Handler<SavePushSubscriptionCommand, { subscribed: true }, UseCaseContext> {
  private readonly deps: Deps;

  constructor(deps: Deps) {
    this.deps = deps;
  }

  async handle({ userId, sessionId, subscription }: SavePushSubscriptionCommand): Promise<{ subscribed: true }> {
    if (!this.deps.pushSender.publicKey) throw new ConflictError("Tarayıcı bildirimleri bu sitede açık değil.");
    if (!sessionId) throw new UnauthorizedError("Oturum bulunamadı.");
    const anahtarlar = requirePushSubscription(subscription);
    await this.deps.unitOfWork.run((repos) =>
      repos.pushSubscriptions.save({ id: this.deps.ids.uuid(), userId, sessionId, ...anahtarlar })
    );
    return { subscribed: true };
  }
}

export class RemovePushSubscriptionCommand extends Command {
  readonly userId: string;
  readonly endpoint: unknown;

  constructor(input?: { userId?: string; endpoint?: unknown }) {
    super();
    this.userId = input?.userId ?? "";
    this.endpoint = input?.endpoint;
  }
}

export class RemovePushSubscriptionHandler implements Handler<RemovePushSubscriptionCommand, { subscribed: false }, UseCaseContext> {
  private readonly deps: Deps;

  constructor(deps: Deps) {
    this.deps = deps;
  }

  async handle({ userId, endpoint }: RemovePushSubscriptionCommand): Promise<{ subscribed: false }> {
    if (typeof endpoint === "string") {
      await this.deps.unitOfWork.run((repos) => repos.pushSubscriptions.removeOwned(userId, endpoint));
    }
    return { subscribed: false };
  }
}

export class SendPushCommand extends Command {
  /** RecordNotifications'ın yazdığı satırlar. */
  readonly items: readonly Row[];

  constructor(input?: { items?: readonly Row[] }) {
    super();
    this.items = input?.items ?? [];
  }
}

/**
 * Yazılan KİŞİSEL bildirimleri tarayıcılara iletir (mağaza ve yönetim kutuları
 * hariç). Çağıran worker'dır; hata bildirimi geri almaz: satır site içinde
 * zaten duruyor, tarayıcı iletimi ek bir kanaldır.
 */
export class SendPushHandler implements Handler<SendPushCommand, { sent: number }, UseCaseContext> {
  private readonly deps: Deps;

  constructor(deps: Deps) {
    this.deps = deps;
  }

  async handle({ items }: SendPushCommand): Promise<{ sent: number }> {
    const { unitOfWork, pushSender, clock, logger } = this.deps;
    if (!pushSender.publicKey) return { sent: 0 };
    let sent = 0;
    for (const item of items) {
      if (item.scope !== "user" || !item.scopeId) continue;
      const aboneler = await unitOfWork.run((repos) => repos.pushSubscriptions.listActive(String(item.scopeId), clock.now()));
      const payload = JSON.stringify({ id: item.id, title: item.title, body: item.body ?? "", url: item.url ?? "/" });
      await Promise.all(
        aboneler.map(async (abone) => {
          try {
            if ((await pushSender.send(abone, payload)) === "sent") sent += 1;
            else await unitOfWork.run((repos) => repos.pushSubscriptions.removeEndpoint(abone.endpoint));
          } catch (e) {
            logger.warn("Tarayıcı bildirimi iletilemedi: {Reason}", { Reason: e instanceof Error ? e.message : String(e) });
          }
        })
      );
    }
    return { sent };
  }
}
