"use strict";

import { Command, type Handler } from "../../shared/cqrs/Message";
import { UnauthorizedError, ForbiddenError, TooManyAttemptsError } from "../../../domain/shared/errors";
import { UserStatus } from "../../../domain/identity/User";
import { RoleCodes } from "../../../domain/identity/Role";
import { isUuid } from "../../../domain/shared/guards";
import { finishSignIn, loginCodeHash, type SignedIn } from "../services/loginCode";
import { KOD_BEKLEME_SN, acquireCodeAttempt, clearCodeAttempts } from "../services/loginThrottle";
import {
  LOGIN_CODE_LENGTH,
  LOGIN_CODE_MAX_ATTEMPTS,
  REVOKED_SESSION_MARK_SECONDS,
  TRUSTED_DEVICE_TTL_MS,
  revokedSessionKey
} from "../authPolicy";
import { normalizeRecoveryCode } from "../../../domain/identity/RecoveryCode";
import { EventTypes, domainEvent } from "../../../domain/shared/DomainEvent";
import type { UseCaseContext } from "../../shared/authorize";
import type { Cache, Clock, OpaqueTokens, Repositories, Totp, UnitOfWork } from "../../shared/contracts";

export class VerifySignInCodeCommand extends Command {
  readonly challengeId: unknown;
  readonly code: unknown;
  /** E-postaya erişilemiyorsa e-posta kodu yerine tek kullanımlık kurtarma kodu. */
  readonly recoveryCode: unknown;
  readonly rememberDevice: boolean;
  readonly guestCartId: string | null;

  constructor(input?: {
    challengeId?: unknown;
    code?: unknown;
    recoveryCode?: unknown;
    rememberDevice?: unknown;
    guestCartId?: string | null;
  }) {
    super();
    this.challengeId = input?.challengeId;
    this.code = input?.code;
    this.recoveryCode = input?.recoveryCode;
    this.rememberDevice = input?.rememberDevice === true;
    this.guestCartId = input?.guestCartId ?? null;
  }
}

export interface SignInCodeVerified extends SignedIn {
  /** "Bu cihazı hatırla" seçildiyse tarayıcıya çerezle verilecek jeton. */
  readonly trustedDevice: { token: string; maxAgeSeconds: number } | null;
}

type Sonuc =
  | { durum: "tamam"; sonuc: SignInCodeVerified; kapatilan: string[] }
  | { durum: "yanlis"; kalan: number }
  | { durum: "gecersiz"; mesaj: string }
  | { durum: "sinir" };

const GECERSIZ = "Kodun süresi doldu ya da geçersiz. Lütfen yeniden giriş yapın.";

/**
 * Girişin ikinci adımı: e-postadaki ya da doğrulama uygulamasındaki 6 haneli kod.
 *
 * Yanlış deneme sayacı işlemin İÇİNDE artıyor ama hata işlemin DIŞINDA
 * atılıyor: hata işlemin içinde atılsaydı geri alma sayacı da geri alırdı
 * ve kod sınırsız denenebilirdi.
 */
/*
 * Kurtarma koduyla girildiğinde (e-postaya erişim yok, hesap ele geçirilmiş
 * olabilir) diğer BÜTÜN oturumlar ve hatırlanan cihazlar kapatılıyor; hesap
 * sahibine e-posta ve bildirim gidiyor.
 */
export class VerifySignInCodeHandler implements Handler<VerifySignInCodeCommand, SignInCodeVerified, UseCaseContext> {
  private readonly unitOfWork: UnitOfWork;
  private readonly opaqueTokens: OpaqueTokens;
  private readonly clock: Clock;
  private readonly cache: Cache;
  private readonly totp: Totp;

  constructor({
    unitOfWork,
    opaqueTokens,
    clock,
    cache,
    totp
  }: {
    unitOfWork: UnitOfWork;
    opaqueTokens: OpaqueTokens;
    clock: Clock;
    cache: Cache;
    totp: Totp;
  }) {
    this.totp = totp;
    this.unitOfWork = unitOfWork;
    this.opaqueTokens = opaqueTokens;
    this.clock = clock;
    this.cache = cache;
  }

  /** Uygulama kodu doğruysa adımını tüketir: aynı kod ikinci kez geçmez. */
  private async totpGecerli(repos: Repositories, userId: string, code: string, now: Date): Promise<boolean> {
    const kayit = await repos.totp.find(userId);
    if (!kayit?.confirmedAt) return false;
    const adim = this.totp.matchStep(kayit.secret, code, now);
    return adim !== null && (await repos.totp.useStep(userId, adim));
  }

  async handle(
    { challengeId, code, recoveryCode, rememberDevice, guestCartId }: VerifySignInCodeCommand,
    context: UseCaseContext = {}
  ): Promise<SignInCodeVerified> {
    if (!isUuid(challengeId)) throw new UnauthorizedError(GECERSIZ);
    const kurtarma = recoveryCode !== undefined && recoveryCode !== null && recoveryCode !== "";
    const kurtarmaKodu = kurtarma ? normalizeRecoveryCode(recoveryCode) : null;
    // Boşluklu yapıştırma ("123 456") kabul ediliyor; geri kalan her şey rakam olmalı.
    const temiz = typeof code === "string" ? code.replace(/\s+/g, "") : "";
    const bicimDogru = kurtarma ? kurtarmaKodu !== null : new RegExp(`^\\d{${LOGIN_CODE_LENGTH}}$`).test(temiz);

    const sonuc = await this.unitOfWork.run<Sonuc>(async (repos) => {
      const challenge = await repos.loginChallenges.lock(challengeId);
      const now = this.clock.now();
      if (!challenge) return { durum: "gecersiz", mesaj: GECERSIZ };
      if (new Date(challenge.expiresAt) <= now || challenge.attempts >= LOGIN_CODE_MAX_ATTEMPTS) {
        await repos.loginChallenges.remove(challenge.id);
        return { durum: "gecersiz", mesaj: GECERSIZ };
      }

      if (!kurtarma && !(await acquireCodeAttempt(this.cache, String(challenge.userId)))) return { durum: "sinir" };

      const epostaKodu = !kurtarma && bicimDogru && loginCodeHash(this.opaqueTokens, challenge.id, temiz) === challenge.codeHash;
      const uygulamaKodu =
        !kurtarma && bicimDogru && !epostaKodu && (await this.totpGecerli(repos, String(challenge.userId), temiz, now));
      const dogru = kurtarma
        ? bicimDogru &&
          (await repos.recoveryCodes.consume(challenge.userId, this.opaqueTokens.hash(kurtarmaKodu as string), now))
        : epostaKodu || uygulamaKodu;
      if (!dogru) {
        const deneme = await repos.loginChallenges.recordFailure(challenge.id);
        const kalan = LOGIN_CODE_MAX_ATTEMPTS - deneme;
        if (kalan <= 0) {
          await repos.loginChallenges.remove(challenge.id);
          await repos.audit.record({
            actorId: challenge.userId,
            action: "user.login_code_locked",
            resourceType: "user",
            resourceId: challenge.userId,
            context
          });
          return { durum: "gecersiz", mesaj: "Çok fazla hatalı deneme. Güvenliğiniz için lütfen yeniden giriş yapın." };
        }
        return { durum: "yanlis", kalan, kurtarma } as Sonuc;
      }

      // Doğru kod: tek kullanımlık, hemen siliniyor.
      await repos.loginChallenges.remove(challenge.id);
      await clearCodeAttempts(this.cache, String(challenge.userId));

      const user = await repos.users.findById(challenge.userId);
      if (!user) return { durum: "gecersiz", mesaj: GECERSIZ };
      if (user.status === UserStatus.SUSPENDED) {
        throw new ForbiddenError("Hesabınız askıya alınmış. Destek ekibiyle iletişime geçin.");
      }

      const signedIn = await finishSignIn(repos, {
        user: { id: String(user.id), email: String(user.email), fullName: String(user.fullName) },
        guestCartId,
        opaqueTokens: this.opaqueTokens,
        clock: this.clock,
        context,
        method: kurtarma ? "kurtarma_kodu" : uygulamaKodu ? "totp" : "kod"
      });

      let kapatilan: string[] = [];
      if (kurtarma) {
        kapatilan = await repos.authSessions.listActiveIds(String(user.id), now, signedIn.session.sessionId);
        for (const id of kapatilan) {
          await repos.authSessions.revokeOwned(id, String(user.id));
          await repos.oauth.revokeRefreshTokensForSession(id);
        }
        await repos.loginChallenges.revokeTrustedDevices(String(user.id));
        const kalanKod = await repos.recoveryCodes.remaining(String(user.id));
        await repos.outbox.add(
          domainEvent(EventTypes.USER_RECOVERY_CODE_USED, "user", String(user.id), {
            email: user.email,
            fullName: user.fullName,
            remaining: kalanKod,
            revokedSessions: kapatilan.length,
            ip: typeof context.ip === "string" ? context.ip : null
          })
        );
        await repos.audit.record({
          actorId: String(user.id),
          action: "user.recovery_code_used",
          resourceType: "user",
          resourceId: String(user.id),
          metadata: { remaining: kalanKod, revokedSessions: kapatilan.length },
          context
        });
      }

      let trustedDevice: SignInCodeVerified["trustedDevice"] = null;
      // Kurtarma koduyla girişte cihaz hatırlanmaz: hesap şüpheli durumda. Yöneticide hiç hatırlanmaz.
      if (rememberDevice && !kurtarma && !(await repos.roles.hasRole(String(user.id), RoleCodes.SYSTEM_ADMIN))) {
        const token = this.opaqueTokens.generate();
        await repos.loginChallenges.trustDevice({
          userId: String(user.id),
          tokenHash: this.opaqueTokens.hash(token),
          expiresAt: new Date(now.getTime() + TRUSTED_DEVICE_TTL_MS)
        });
        trustedDevice = { token, maxAgeSeconds: Math.floor(TRUSTED_DEVICE_TTL_MS / 1000) };
      }

      return { durum: "tamam", sonuc: { ...signedIn, trustedDevice }, kapatilan };
    });

    if (sonuc.durum === "yanlis") {
      const ne = kurtarma ? "Kurtarma kodu hatalı ya da daha önce kullanılmış." : "Kod hatalı.";
      throw new UnauthorizedError(`${ne} ${sonuc.kalan} deneme hakkınız kaldı.`);
    }
    if (sonuc.durum === "sinir") {
      throw new TooManyAttemptsError(
        "Bu hesapta çok fazla hatalı kod denendi. Bir saat sonra tekrar deneyin ya da parolanızı sıfırlayın.",
        { retryAfterSeconds: KOD_BEKLEME_SN }
      );
    }
    if (sonuc.durum === "gecersiz") throw new UnauthorizedError(sonuc.mesaj);
    await Promise.all(sonuc.kapatilan.map((id) => this.cache.set(revokedSessionKey(id), true, REVOKED_SESSION_MARK_SECONDS)));
    return sonuc.sonuc;
  }
}
