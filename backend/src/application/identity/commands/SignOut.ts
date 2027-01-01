"use strict";

import { Command, type Handler } from "../../shared/cqrs/Message";
import { isDemoUser } from "../../../domain/identity/DemoAccount";
import { REVOKED_SESSION_MARK_SECONDS, revokedSessionKey } from "../authPolicy";
import type { UseCaseContext } from "../../shared/authorize";
import type { Cache, Clock, OpaqueTokens, UnitOfWork } from "../../shared/contracts";

export class SignOutCommand extends Command {
  readonly ssoToken: string | null;
  readonly everywhere: boolean;

  constructor(input?: { ssoToken?: string | null; everywhere?: unknown }) {
    super();
    this.ssoToken = input?.ssoToken ?? null;
    this.everywhere = input?.everywhere === true;
  }
}

export interface SignOutResult {
  readonly signedOut: boolean;
}

/**
 * Çıkış. Oturum sunucu tarafında iptal edilir ve o oturuma bağlı tüm yenileme
 * jetonları geçersiz kılınır. Eldeki erişim jetonu da "kapatıldı" işaretiyle hemen
 * reddedilir; işaret olmasa ömrü dolana kadar (15 dk) geçerli kalırdı.
 */
export class SignOutHandler implements Handler<SignOutCommand, SignOutResult, UseCaseContext> {
  private readonly unitOfWork: UnitOfWork;
  private readonly opaqueTokens: OpaqueTokens;
  private readonly clock: Clock;
  private readonly cache: Cache;

  constructor({
    unitOfWork,
    opaqueTokens,
    clock,
    cache
  }: {
    unitOfWork: UnitOfWork;
    opaqueTokens: OpaqueTokens;
    clock: Clock;
    cache: Cache;
  }) {
    this.unitOfWork = unitOfWork;
    this.opaqueTokens = opaqueTokens;
    this.clock = clock;
    this.cache = cache;
  }

  async handle({ ssoToken, everywhere: istenen }: SignOutCommand, context: UseCaseContext = {}): Promise<SignOutResult> {
    if (!ssoToken || !this.opaqueTokens.isWellFormed(ssoToken)) return { signedOut: false };

    const kapatilan = await this.unitOfWork.run(async (repos): Promise<string[] | null> => {
      const session = await repos.authSessions.findByTokenHash(this.opaqueTokens.hash(ssoToken));
      if (!session) return null;
      // Demo hesabı ortaktır: bir ziyaretçi diğerlerinin oturumunu kapatamaz.
      const everywhere = istenen && !isDemoUser(session.userId);

      const ids = everywhere
        ? await repos.authSessions.listActiveIds(session.userId, this.clock.now(), null)
        : [session.id as string];

      if (everywhere) {
        await repos.authSessions.revokeAllForUser(session.userId);
        await repos.oauth.revokeRefreshTokensForUser(session.userId);
      } else {
        await repos.authSessions.revoke(session.id);
        await repos.oauth.revokeRefreshTokensForSession(session.id);
      }

      await repos.audit.record({
        actorId: session.userId,
        action: everywhere ? "user.signed_out_everywhere" : "user.signed_out",
        resourceType: "user",
        resourceId: session.userId,
        context
      });
      return ids;
    });
    if (!kapatilan) return { signedOut: false };
    await Promise.all(kapatilan.map((id) => this.cache.set(revokedSessionKey(id), true, REVOKED_SESSION_MARK_SECONDS)));
    return { signedOut: true };
  }
}
