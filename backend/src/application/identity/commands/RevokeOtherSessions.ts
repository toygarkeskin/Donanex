"use strict";

import { Command, type Handler } from "../../shared/cqrs/Message";
import { requireUuid } from "../../../domain/shared/guards";
import { REVOKED_SESSION_MARK_SECONDS, revokedSessionKey } from "../authPolicy";
import type { UseCaseContext } from "../../shared/authorize";
import type { Cache, Clock, Row, UnitOfWork } from "../../shared/contracts";

export class RevokeOtherSessionsCommand extends Command {
  readonly userId: string;
  readonly currentSessionId: string | null;

  constructor(input?: { userId?: string; currentSessionId?: string | null }) {
    super();
    this.userId = input?.userId as string;
    this.currentSessionId = input?.currentSessionId ?? null;
  }
}

/**
 * "Bu cihaz dışındaki bütün oturumları kapat". Kullanıcı bu cihazda oturumda
 * kalıyor (parola değiştirmeden şüpheli bir oturumu temizlemek için). Her
 * kapatılan oturum için RevokeSession'daki üç adım uygulanıyor.
 */
export class RevokeOtherSessionsHandler implements Handler<RevokeOtherSessionsCommand, Row, UseCaseContext> {
  private readonly unitOfWork: UnitOfWork;
  private readonly cache: Cache;
  private readonly clock: Clock;

  constructor({ unitOfWork, cache, clock }: { unitOfWork: UnitOfWork; cache: Cache; clock: Clock }) {
    this.unitOfWork = unitOfWork;
    this.cache = cache;
    this.clock = clock;
  }

  async handle({ userId, currentSessionId }: RevokeOtherSessionsCommand, context: UseCaseContext = {}): Promise<Row> {
    requireUuid(userId, "Kullanıcı");
    const kapatilan = await this.unitOfWork.run(async (repos) => {
      const ids = await repos.authSessions.listActiveIds(userId, this.clock.now(), currentSessionId);
      for (const id of ids) {
        await repos.authSessions.revokeOwned(id, userId);
        await repos.oauth.revokeRefreshTokensForSession(id);
      }
      await repos.audit.record({
        actorId: userId,
        action: "user.other_sessions_revoked",
        resourceType: "user",
        resourceId: userId,
        metadata: { count: ids.length },
        context
      });
      return ids;
    });
    await Promise.all(kapatilan.map((id) => this.cache.set(revokedSessionKey(id), true, REVOKED_SESSION_MARK_SECONDS)));
    return { revoked: kapatilan.length };
  }
}
