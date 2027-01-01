"use strict";

import { Command, type Handler } from "../../shared/cqrs/Message";
import { ValidationError } from "../../../domain/shared/errors";
import { assertPasswordStrength } from "../../../domain/identity/User";
import { clearCodeAttempts, clearSignInAttempts } from "../services/loginThrottle";
import type { UseCaseContext } from "../../shared/authorize";
import type { Cache, Clock, OpaqueTokens, PasswordHasher, UnitOfWork } from "../../shared/contracts";

const INVALID = "Sıfırlama bağlantısı geçersiz veya süresi dolmuş.";

export class ResetPasswordCommand extends Command {
  readonly token: unknown;
  readonly newPassword: unknown;

  constructor(input?: { token?: unknown; newPassword?: unknown }) {
    super();
    this.token = input?.token;
    this.newPassword = input?.newPassword;
  }
}

export interface ResetDone {
  readonly reset: true;
  /** Silinen passkey sayısı: sıfırlama hesabın ele geçirildiği varsayımıyla yapılır. */
  readonly passkeysRemoved: number;
}

/**
 * Jeton tek kullanımlıktır; başarıda kullanıcının tüm oturumları sonlanır ve passkey'leri silinir:
 * hesabı ele geçiren biri kendi passkey'ini eklemiş olabilir, parola değişse de girmeye devam ederdi.
 * (Parolayı kendi isteğiyle değiştirenin passkey'leri kalır; bkz. ChangePassword.)
 */
export class ResetPasswordHandler implements Handler<ResetPasswordCommand, ResetDone, UseCaseContext> {
  private readonly unitOfWork: UnitOfWork;
  private readonly passwordHasher: PasswordHasher;
  private readonly opaqueTokens: OpaqueTokens;
  private readonly cache: Cache;
  private readonly clock: Clock;

  constructor({
    unitOfWork,
    passwordHasher,
    opaqueTokens,
    cache,
    clock
  }: {
    unitOfWork: UnitOfWork;
    passwordHasher: PasswordHasher;
    opaqueTokens: OpaqueTokens;
    cache: Cache;
    clock: Clock;
  }) {
    this.unitOfWork = unitOfWork;
    this.passwordHasher = passwordHasher;
    this.opaqueTokens = opaqueTokens;
    this.cache = cache;
    this.clock = clock;
  }

  async handle({ token, newPassword }: ResetPasswordCommand, context: UseCaseContext = {}): Promise<ResetDone> {
    if (!this.opaqueTokens.isWellFormed(token)) throw new ValidationError(INVALID);
    assertPasswordStrength(newPassword);
    const passwordHash = await this.passwordHasher.hash(newPassword as string);

    const { userId, email, passkeysRemoved } = await this.unitOfWork.run(async (repos) => {
      const claimed = await repos.verificationTokens.consume(
        "password_reset",
        this.opaqueTokens.hash(token as string),
        this.clock.now()
      );
      if (!claimed) throw new ValidationError(INVALID);

      await repos.users.changePassword(claimed.userId, passwordHash);
      await repos.authSessions.revokeAllForUser(claimed.userId);
      await repos.oauth.revokeRefreshTokensForUser(claimed.userId);
      await repos.loginChallenges.revokeTrustedDevices(claimed.userId);
      const passkeysRemoved = await repos.passkeys.removeAllForUser(claimed.userId);
      // Aynı gerekçe: ele geçiren kişi kendi doğrulama uygulamasını bağlamış olabilir.
      const totpRemoved = await repos.totp.remove(claimed.userId);
      await repos.audit.record({
        actorId: claimed.userId,
        action: "user.password_reset",
        resourceType: "user",
        resourceId: claimed.userId,
        metadata: { passkeysRemoved, totpRemoved },
        context
      });
      const user = await repos.users.findById(claimed.userId);
      return { userId: claimed.userId as string, email: user?.email as string | undefined, passkeysRemoved };
    });

    await this.cache.delete(`policy:${userId}`);
    await clearCodeAttempts(this.cache, userId);
    // Parolasını sıfırlayan sahibi, başkasının tetiklediği beklemeye takılmasın.
    if (email) await clearSignInAttempts(this.cache, this.opaqueTokens.hash(email.toLowerCase()));
    return { reset: true, passkeysRemoved };
  }
}
