"use strict";

import { Command, type Handler } from "../../shared/cqrs/Message";
import { ConflictError, NotFoundError } from "../../../domain/shared/errors";
import { requireUuid } from "../../../domain/shared/guards";
import { REVOKED_SESSION_MARK_SECONDS, revokedSessionKey } from "../authPolicy";
import { assertCan, type UseCaseContext } from "../../shared/authorize";
import type { Cache, Clock, Row, UnitOfWork } from "../../shared/contracts";

export class RevokeUserSessionsCommand extends Command {
  readonly userId: string;

  constructor(input?: { userId?: string }) {
    super();
    this.userId = input?.userId as string;
  }
}

/**
 * Yönetici, ele geçirildiğinden şüphelenilen bir hesabın BÜTÜN oturumlarını
 * kapatır: erişim jetonları hemen düşer, yenileme jetonları ve hatırlanan
 * cihazlar iptal olur. Hesap askıya ALINMAZ; kullanıcı parola + e-posta
 * koduyla yeniden girebilir (askıya almak ayrı işlem).
 */
export class RevokeUserSessionsHandler implements Handler<RevokeUserSessionsCommand, Row, UseCaseContext> {
  private readonly unitOfWork: UnitOfWork;
  private readonly cache: Cache;
  private readonly clock: Clock;

  constructor({ unitOfWork, cache, clock }: { unitOfWork: UnitOfWork; cache: Cache; clock: Clock }) {
    this.unitOfWork = unitOfWork;
    this.cache = cache;
    this.clock = clock;
  }

  async handle({ userId }: RevokeUserSessionsCommand, context: UseCaseContext = {}): Promise<Row> {
    requireUuid(userId, "Kullanıcı numarası");
    assertCan(context, "user:write");
    if (userId === context.actorId) {
      throw new ConflictError("Kendi oturumlarınızı Ayarlar › Güvenlik sayfasından kapatın.");
    }

    const kapatilan = await this.unitOfWork.run(async (repos) => {
      const user = await repos.users.findById(userId);
      if (!user) throw new NotFoundError("Kullanıcı bulunamadı.");
      const ids = await repos.authSessions.listActiveIds(userId, this.clock.now(), null);
      for (const id of ids) {
        await repos.authSessions.revokeOwned(id, userId);
        await repos.oauth.revokeRefreshTokensForSession(id);
      }
      await repos.oauth.revokeRefreshTokensForUser(userId);
      await repos.loginChallenges.revokeTrustedDevices(userId);
      await repos.audit.record({
        actorId: context.actorId ?? null,
        action: "user.sessions_revoked_by_admin",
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
