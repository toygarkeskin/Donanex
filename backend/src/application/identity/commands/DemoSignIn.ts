"use strict";

import { Command, type Handler } from "../../shared/cqrs/Message";
import { NotFoundError, ValidationError } from "../../../domain/shared/errors";
import { demoUserId } from "../../../domain/identity/DemoAccount";
import { DEMO_SESSION_TTL_MS } from "../authPolicy";
import { issueSsoSession } from "../services/issueSession";
import type { SignedIn } from "../services/loginCode";
import type { Clock, OpaqueTokens, UnitOfWork } from "../../shared/contracts";

export class DemoSignInCommand extends Command {
  /** "customer" ya da "store". */
  readonly account: unknown;

  constructor(input?: { account?: unknown }) {
    super();
    this.account = input?.account;
  }
}

/**
 * Parolasız tanıtım girişi. Yalnızca DEMO_LOGIN=true iken ve yalnızca örnek
 * verili iki hesaba açılır; yönetici hesabına bu yolla girilemez.
 *
 * Ziyaretçinin IP adresi ve tarayıcı bilgisi oturuma YAZILMAZ. Misafir sepeti
 * de taşınmaz: taşınsaydı bir ziyaretçinin sepeti ortak hesapta herkese görünürdü.
 */
export class DemoSignInHandler implements Handler<DemoSignInCommand, SignedIn> {
  private readonly unitOfWork: UnitOfWork;
  private readonly opaqueTokens: OpaqueTokens;
  private readonly clock: Clock;
  private readonly demoLogin: boolean;

  constructor({
    unitOfWork,
    opaqueTokens,
    clock,
    demoLogin
  }: {
    unitOfWork: UnitOfWork;
    opaqueTokens: OpaqueTokens;
    clock: Clock;
    demoLogin: boolean;
  }) {
    this.unitOfWork = unitOfWork;
    this.opaqueTokens = opaqueTokens;
    this.clock = clock;
    this.demoLogin = demoLogin === true;
  }

  async handle({ account }: DemoSignInCommand): Promise<SignedIn> {
    if (!this.demoLogin) throw new NotFoundError("Demo girişi kapalı.");
    const userId = demoUserId(account);
    if (!userId) throw new ValidationError("Demo hesabı tanınmıyor.");

    return this.unitOfWork.run(async (repos) => {
      const user = await repos.users.findById(userId);
      if (!user) throw new NotFoundError("Demo hesabı hazır değil.");
      const session = await issueSsoSession(repos, {
        userId,
        opaqueTokens: this.opaqueTokens,
        clock: this.clock,
        ttlMs: DEMO_SESSION_TTL_MS
      });
      return { user: { id: user.id, email: user.email, fullName: user.fullName }, session, mergedCartItems: 0 };
    });
  }
}