"use strict";

import { Command, type Handler } from "../../shared/cqrs/Message";
import { UnauthorizedError, ForbiddenError, TooManyAttemptsError } from "../../../domain/shared/errors";
import { UserStatus } from "../../../domain/identity/User";
import { RoleCodes } from "../../../domain/identity/Role";
import { requireEmail } from "../../../domain/shared/guards";
import { finishSignIn, maskEmail, openTotpChallenge, sendLoginCode, type SignedIn } from "../services/loginCode";
import { acquireSignInAttempt, clearSignInAttempts } from "../services/loginThrottle";
import type { UseCaseContext } from "../../shared/authorize";
import type { Cache, Clock, IdGenerator, LoginCodeMethod, OpaqueTokens, PasswordHasher, UnitOfWork } from "../../shared/contracts";

export class SignInCommand extends Command {
  readonly email: unknown;
  readonly password: unknown;
  readonly guestCartId: string | null;
  /** Tarayıcının "bu cihazı hatırla" çerezi; yoksa null. */
  readonly trustedDeviceToken: string | null;

  constructor(input?: {
    email?: unknown;
    password?: unknown;
    guestCartId?: string | null;
    trustedDeviceToken?: string | null;
  }) {
    super();
    this.email = input?.email;
    this.password = input?.password;
    this.guestCartId = input?.guestCartId ?? null;
    this.trustedDeviceToken = input?.trustedDeviceToken ?? null;
  }
}

export type { SignedIn };

/** Parola doğru; oturum e-postadaki ya da doğrulama uygulamasındaki kod girilince açılacak. */
export interface SignInCodeRequired {
  readonly verificationRequired: true;
  readonly challengeId: string;
  readonly maskedEmail: string;
  readonly method: LoginCodeMethod;
}

/**
 * Parolayı doğrular; oturumu açmadan önce ikinci adımı ister: doğrulama uygulaması
 * (TOTP) açıksa onun kodunu, değilse e-postaya gönderilen kodu.
 *
 * Güvenlik notları:
 *  - Kullanıcı bulunamasa bile aynı süre harcanır (verifyDummy); yanıt süresinden
 *    hangi e-postaların kayıtlı olduğu anlaşılamaz.
 *  - Hatalı e-posta ve hatalı parola AYNI mesajı döndürür.
 *  - Parola eski bir biçimde saklanıyorsa sessizce güncel biçime yükseltilir.
 *  - Kod adımı ancak parola DOĞRUYSA başlar: kod e-postası, parolayı bilmeyen
 *    birinin başkasının kutusunu doldurmasına yaramaz.
 *  - "Bu cihazı hatırla" çerezi yalnızca AYNI kullanıcı için geçer; sistem
 *    yöneticisinden kod her girişte istenir.
 *  - Aynı e-postaya art arda hatalı denemede bekleme girer (bkz. loginThrottle);
 *    güvenilen cihazdaki sahibi bundan etkilenmez.
 */
export class SignInHandler implements Handler<SignInCommand, SignedIn | SignInCodeRequired, UseCaseContext> {
  private readonly unitOfWork: UnitOfWork;
  private readonly passwordHasher: PasswordHasher;
  private readonly opaqueTokens: OpaqueTokens;
  private readonly clock: Clock;
  private readonly ids: IdGenerator;
  private readonly cache: Cache;

  constructor({
    unitOfWork,
    passwordHasher,
    opaqueTokens,
    clock,
    ids,
    cache
  }: {
    unitOfWork: UnitOfWork;
    passwordHasher: PasswordHasher;
    opaqueTokens: OpaqueTokens;
    clock: Clock;
    ids: IdGenerator;
    cache: Cache;
  }) {
    this.unitOfWork = unitOfWork;
    this.passwordHasher = passwordHasher;
    this.opaqueTokens = opaqueTokens;
    this.clock = clock;
    this.ids = ids;
    this.cache = cache;
  }

  async handle(
    { email, password, guestCartId, trustedDeviceToken }: SignInCommand,
    context: UseCaseContext = {}
  ): Promise<SignedIn | SignInCodeRequired> {
    const invalid = () => new UnauthorizedError("E-posta veya parola hatalı.");

    /*
     * Başarısız ve engellenen denemeler denetim kaydına AYRI transaction'da
     * yazılıyor: istek hatayla bittiği için iş transaction'ı geri alınıyor,
     * kayıt onunla birlikte kaybolmasın. Yönetici güvenlik panosu ve
     * kullanıcının kendi güvenlik geçmişi bu kayıtlardan besleniyor.
     *
     * Kayıtlı olmayan adreste e-posta MASKELİ tutuluyor: saldırganın denediği
     * adresler kişisel veri olabilir; desen görmek için maskesi yetiyor.
     */
    const denemeKaydet = (action: string, userId: string | null, metadata: Record<string, unknown>) =>
      this.unitOfWork
        .run(({ audit }) =>
          audit.record({ actorId: null, action, resourceType: "user", resourceId: userId, metadata, context: { ...context, actorId: null } })
        )
        .catch(() => undefined);

    let normalizedEmail: string;
    try {
      normalizedEmail = requireEmail(email);
    } catch {
      await this.passwordHasher.verifyDummy(String(password ?? ""));
      throw invalid();
    }
    if (typeof password !== "string" || password.length > 200) {
      await this.passwordHasher.verifyDummy("");
      throw invalid();
    }

    const user = await this.unitOfWork.run(({ users }) => users.findCredentialsByEmail(normalizedEmail));

    const guvenilir =
      user !== null &&
      this.opaqueTokens.isWellFormed(trustedDeviceToken) &&
      (await this.unitOfWork.run(({ loginChallenges }) =>
        loginChallenges.isTrustedDevice(user.id, this.opaqueTokens.hash(trustedDeviceToken), this.clock.now())
      ));

    // Anahtar e-postanın özeti: önbellekte açık adres tutulmaz.
    const sinirAnahtari = this.opaqueTokens.hash(normalizedEmail);
    if (!guvenilir) {
      const saniye = await acquireSignInAttempt(this.cache, this.clock, sinirAnahtari);
      if (saniye > 0) {
        await denemeKaydet("user.signin_throttled", user?.id ?? null, { email: maskEmail(normalizedEmail), knownAccount: Boolean(user) });
        throw new TooManyAttemptsError(
          `Çok fazla hatalı giriş denemesi. ${saniye} saniye sonra tekrar deneyin ya da parolanızı sıfırlayın.`,
          { retryAfterSeconds: saniye }
        );
      }
    }

    const ok = user ? await this.passwordHasher.verify(password, user.passwordHash) : await this.passwordHasher.verifyDummy(password);
    if (!user || !ok) {
      await denemeKaydet("user.signin_failed", user?.id ?? null, { email: maskEmail(normalizedEmail), knownAccount: Boolean(user) });
      throw invalid();
    }
    await clearSignInAttempts(this.cache, sinirAnahtari);

    if (user.status === UserStatus.SUSPENDED) {
      await denemeKaydet("user.signin_blocked", user.id, { email: maskEmail(normalizedEmail) });
      throw new ForbiddenError("Hesabınız askıya alınmış. Destek ekibiyle iletişime geçin.");
    }

    const kimlik = { id: user.id, email: user.email, fullName: user.fullName };

    return this.unitOfWork.run(async (repos) => {
      if (this.passwordHasher.needsRehash(user.passwordHash)) {
        await repos.users.updatePasswordHash(user.id, await this.passwordHasher.hash(password));
      }

      if (guvenilir && !(await repos.roles.hasRole(user.id, RoleCodes.SYSTEM_ADMIN))) {
        return finishSignIn(repos, {
          user: kimlik,
          guestCartId,
          opaqueTokens: this.opaqueTokens,
          clock: this.clock,
          context,
          method: "guvenilen_cihaz"
        });
      }

      const challengeId = this.ids.uuid();
      if (await repos.totp.isEnabled(user.id)) {
        await openTotpChallenge(repos, { challengeId, userId: user.id, opaqueTokens: this.opaqueTokens, clock: this.clock });
        return { verificationRequired: true as const, challengeId, maskedEmail: maskEmail(user.email), method: "totp" as const };
      }
      await sendLoginCode(repos, { challengeId, user: kimlik, opaqueTokens: this.opaqueTokens, clock: this.clock });
      await repos.audit.record({
        actorId: user.id,
        action: "user.login_code_sent",
        resourceType: "user",
        resourceId: user.id,
        context
      });

      return { verificationRequired: true as const, challengeId, maskedEmail: maskEmail(user.email), method: "email" as const };
    });
  }
}
