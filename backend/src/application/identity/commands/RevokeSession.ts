"use strict";

import { Command, type Handler } from "../../shared/cqrs/Message";
import { NotFoundError } from "../../../domain/shared/errors";
import { requireUuid } from "../../../domain/shared/guards";
import { REVOKED_SESSION_MARK_SECONDS, revokedSessionKey } from "../authPolicy";
import type { UseCaseContext } from "../../shared/authorize";
import type { Cache, Row, UnitOfWork } from "../../shared/contracts";

export class RevokeSessionCommand extends Command {
  readonly userId: string;
  readonly sessionId: string;

  constructor(input?: { userId?: string; sessionId?: string }) {
    super();
    this.userId = input?.userId as string;
    this.sessionId = input?.sessionId as string;
  }
}

/**
 * Bir oturumu UZAKTAN kapatır (kaybolan telefon, kapatmayı unutulan bilgisayar).
 *
 * Üç şey birden: oturum kapanıyor (tarayıcı oturumu sessiz girişte
 * kullanılamaz), ona bağlı yenileme jetonları iptal ediliyor (yeni erişim
 * jetonu alınamaz) ve elindeki erişim jetonu da ömrü dolana kadar
 * "kapatıldı" işaretiyle reddediliyor — işaret olmasa 15 dk geçerli kalırdı.
 * Kullanıcı yalnızca KENDİ oturumunu kapatabilir; başkasınınki 404.
 */
export class RevokeSessionHandler implements Handler<RevokeSessionCommand, Row, UseCaseContext> {
  private readonly unitOfWork: UnitOfWork;
  private readonly cache: Cache;

  constructor({ unitOfWork, cache }: { unitOfWork: UnitOfWork; cache: Cache }) {
    this.unitOfWork = unitOfWork;
    this.cache = cache;
  }

  async handle({ userId, sessionId }: RevokeSessionCommand, context: UseCaseContext = {}): Promise<Row> {
    requireUuid(userId, "Kullanıcı");
    requireUuid(sessionId, "Oturum");
    await this.unitOfWork.run(async (repos) => {
      if (!(await repos.authSessions.revokeOwned(sessionId, userId))) throw new NotFoundError("Oturum bulunamadı.");
      await repos.oauth.revokeRefreshTokensForSession(sessionId);
      await repos.audit.record({
        actorId: userId,
        action: "user.session_revoked",
        resourceType: "user",
        resourceId: userId,
        metadata: { sessionId },
        context
      });
    });
    await this.cache.set(revokedSessionKey(sessionId), true, REVOKED_SESSION_MARK_SECONDS);
    return { revoked: true };
  }
}
