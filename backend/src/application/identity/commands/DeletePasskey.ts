"use strict";

import { Command, type Handler } from "../../shared/cqrs/Message";
import { NotFoundError } from "../../../domain/shared/errors";
import { requireUuid } from "../../../domain/shared/guards";
import { EventTypes, domainEvent } from "../../../domain/shared/DomainEvent";
import type { UseCaseContext } from "../../shared/authorize";
import type { Row, UnitOfWork } from "../../shared/contracts";

export class DeletePasskeyCommand extends Command {
  readonly userId: string;
  readonly passkeyId: string;

  constructor(input?: { userId?: string; passkeyId?: string }) {
    super();
    this.userId = input?.userId as string;
    this.passkeyId = input?.passkeyId as string;
  }
}

/**
 * Passkey silme. Kullanıcı yalnızca KENDİ passkey'ini silebilir; başkasının
 * kimliği 404 döner (var olup olmadığı da söylenmez). Parolayla giriş her
 * zaman açık kaldığı için son passkey de silinebilir. Hesap sahibine e-posta
 * ve bildirim gider.
 */
export class DeletePasskeyHandler implements Handler<DeletePasskeyCommand, Row, UseCaseContext> {
  private readonly unitOfWork: UnitOfWork;

  constructor({ unitOfWork }: { unitOfWork: UnitOfWork }) {
    this.unitOfWork = unitOfWork;
  }

  async handle({ userId, passkeyId }: DeletePasskeyCommand, context: UseCaseContext = {}): Promise<Row> {
    requireUuid(userId, "Kullanıcı");
    requireUuid(passkeyId, "Passkey");
    await this.unitOfWork.run(async (repos) => {
      const silinen = await repos.passkeys.remove(passkeyId, userId);
      if (!silinen) throw new NotFoundError("Passkey bulunamadı.");
      const user = await repos.users.findById(userId);
      await repos.outbox.add(
        domainEvent(EventTypes.USER_PASSKEY_REMOVED, "user", userId, {
          email: user?.email,
          fullName: user?.fullName,
          passkeyName: silinen.name
        })
      );
      await repos.audit.record({
        actorId: userId,
        action: "user.passkey_removed",
        resourceType: "user",
        resourceId: userId,
        metadata: { passkeyId, name: silinen.name },
        context
      });
    });
    return { deleted: true };
  }
}
