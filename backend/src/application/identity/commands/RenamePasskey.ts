"use strict";

import { Command, type Handler } from "../../shared/cqrs/Message";
import { NotFoundError } from "../../../domain/shared/errors";
import { requireUuid } from "../../../domain/shared/guards";
import { passkeyAdi } from "../services/passkey";
import type { UseCaseContext } from "../../shared/authorize";
import type { Row, UnitOfWork } from "../../shared/contracts";

export class RenamePasskeyCommand extends Command {
  readonly userId: string;
  readonly passkeyId: string;
  readonly name: unknown;

  constructor(input?: { userId?: string; passkeyId?: string; name?: unknown }) {
    super();
    this.userId = input?.userId as string;
    this.passkeyId = input?.passkeyId as string;
    this.name = input?.name;
  }
}

/** Kullanıcı yalnızca KENDİ passkey'ini yeniden adlandırabilir (sorgu kullanıcıya bağlı). */
export class RenamePasskeyHandler implements Handler<RenamePasskeyCommand, Row, UseCaseContext> {
  private readonly unitOfWork: UnitOfWork;

  constructor({ unitOfWork }: { unitOfWork: UnitOfWork }) {
    this.unitOfWork = unitOfWork;
  }

  async handle({ userId, passkeyId, name }: RenamePasskeyCommand, context: UseCaseContext = {}): Promise<Row> {
    requireUuid(userId, "Kullanıcı");
    requireUuid(passkeyId, "Passkey");
    const ad = passkeyAdi(name, "");
    if (!ad) throw new NotFoundError("Passkey adı boş olamaz.");
    await this.unitOfWork.run(async (repos) => {
      if (!(await repos.passkeys.rename(passkeyId, userId, ad))) throw new NotFoundError("Passkey bulunamadı.");
      await repos.audit.record({
        actorId: userId,
        action: "user.passkey_renamed",
        resourceType: "user",
        resourceId: userId,
        metadata: { passkeyId, name: ad },
        context
      });
    });
    return { id: passkeyId, name: ad };
  }
}
