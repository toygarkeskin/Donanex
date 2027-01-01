"use strict";

import { Command, type Handler } from "../../shared/cqrs/Message";
import {
  ConflictError,
  NotFoundError,
  TooManyAttemptsError,
  UnauthorizedError,
  ValidationError
} from "../../../domain/shared/errors";
import { requireUuid } from "../../../domain/shared/guards";
import { formatRecoveryCode, normalizeRecoveryCode } from "../../../domain/identity/RecoveryCode";
import { EventTypes, domainEvent } from "../../../domain/shared/DomainEvent";
import { TOTP_SETUP_TTL_MS } from "../authPolicy";
import { replaceRecoveryCodes } from "../services/recoveryCodes";
import { KOD_BEKLEME_SN, acquireCodeAttempt, clearCodeAttempts } from "../services/loginThrottle";
import type { UseCaseContext } from "../../shared/authorize";
import type { Cache, Clock, OpaqueTokens, PasswordHasher, Row, Totp, UnitOfWork } from "../../shared/contracts";

/*
 * Doğrulama uygulaması (TOTP): kurulumu başlat, kodla onayla, kapat.
 *
 * Onaya kadar giriş değişmez: anahtarı uygulamasına ekleyemeyen kullanıcı
 * hesabının dışında kalmaz. Onayda kurtarma kodu yoksa yeni set üretilir;
 * telefon kaybolduğunda tek yedek yol odur.
 */
const ZATEN_ACIK = "Doğrulama uygulaması zaten açık. Başka bir uygulamaya geçmek için önce kapatın.";

const temizKod = (code: unknown): string => (typeof code === "string" ? code.replace(/\s+/g, "") : "");

async function parolayiDogrula(unitOfWork: UnitOfWork, hasher: PasswordHasher, userId: string, parola: unknown): Promise<Row> {
  requireUuid(userId, "Kullanıcı");
  const user = await unitOfWork.run((repos) => repos.users.findById(userId));
  if (!user) throw new NotFoundError("Kullanıcı bulunamadı.");
  const dogru = typeof parola === "string" && parola.length <= 200 && (await hasher.verify(parola, String(user.passwordHash)));
  if (!dogru) throw new UnauthorizedError("Mevcut parola hatalı.");
  return user;
}

export class StartTotpSetupCommand extends Command {
  readonly userId: string;
  readonly currentPassword: unknown;

  constructor(input?: { userId?: string; currentPassword?: unknown }) {
    super();
    this.userId = input?.userId as string;
    this.currentPassword = input?.currentPassword;
  }
}

/** Yeni anahtar üretir. Parola yeniden soruluyor: açık bırakılmış oturumdan kurulamasın. */
export class StartTotpSetupHandler implements Handler<StartTotpSetupCommand, Row, UseCaseContext> {
  private readonly unitOfWork: UnitOfWork;
  private readonly passwordHasher: PasswordHasher;
  private readonly totp: Totp;
  private readonly clock: Clock;

  constructor({ unitOfWork, passwordHasher, totp, clock }: { unitOfWork: UnitOfWork; passwordHasher: PasswordHasher; totp: Totp; clock: Clock }) {
    this.unitOfWork = unitOfWork;
    this.passwordHasher = passwordHasher;
    this.totp = totp;
    this.clock = clock;
  }

  async handle({ userId, currentPassword }: StartTotpSetupCommand): Promise<Row> {
    const user = await parolayiDogrula(this.unitOfWork, this.passwordHasher, userId, currentPassword);
    const secret = this.totp.generateSecret();
    const yazildi = await this.unitOfWork.run((repos) => repos.totp.start(userId, secret, this.clock.now()));
    if (!yazildi) throw new ConflictError(ZATEN_ACIK);
    return { secret, uri: this.totp.keyUri(secret, String(user.email)) };
  }
}

export class ConfirmTotpSetupCommand extends Command {
  readonly userId: string;
  readonly code: unknown;

  constructor(input?: { userId?: string; code?: unknown }) {
    super();
    this.userId = input?.userId as string;
    this.code = input?.code;
  }
}

export class ConfirmTotpSetupHandler implements Handler<ConfirmTotpSetupCommand, Row, UseCaseContext> {
  private readonly unitOfWork: UnitOfWork;
  private readonly opaqueTokens: OpaqueTokens;
  private readonly totp: Totp;
  private readonly clock: Clock;

  constructor({ unitOfWork, opaqueTokens, totp, clock }: { unitOfWork: UnitOfWork; opaqueTokens: OpaqueTokens; totp: Totp; clock: Clock }) {
    this.unitOfWork = unitOfWork;
    this.opaqueTokens = opaqueTokens;
    this.totp = totp;
    this.clock = clock;
  }

  async handle({ userId, code }: ConfirmTotpSetupCommand, context: UseCaseContext = {}): Promise<Row> {
    requireUuid(userId, "Kullanıcı");
    return this.unitOfWork.run(async (repos) => {
      const now = this.clock.now();
      const kayit = await repos.totp.lock(userId);
      if (kayit?.confirmedAt) throw new ConflictError(ZATEN_ACIK);
      if (!kayit || now.getTime() - new Date(kayit.startedAt).getTime() > TOTP_SETUP_TTL_MS) {
        throw new ConflictError("Kurulumun süresi doldu. Lütfen baştan başlayın.");
      }
      const adim = this.totp.matchStep(kayit.secret, temizKod(code), now);
      if (adim === null) {
        throw new ValidationError("Kod hatalı. Uygulamadaki güncel kodu yazın ve telefonunuzun saatinin otomatik olduğundan emin olun.");
      }
      // Onaydaki kod girişte yeniden kullanılamaz.
      await repos.totp.useStep(userId, adim);
      await repos.totp.confirm(userId, now);
      // Daha önce kod sorulmadan giren cihazlar ve bekleyen e-posta kodları yeni kuralı atlamasın.
      await repos.loginChallenges.revokeTrustedDevices(userId);
      await repos.loginChallenges.removeAll(userId);

      const kalan = await repos.recoveryCodes.remaining(userId);
      const yeniKodlar = kalan ? [] : await replaceRecoveryCodes(repos, this.opaqueTokens, userId);

      const user = await repos.users.findById(userId);
      await repos.outbox.add(
        domainEvent(EventTypes.USER_TOTP_ENABLED, "user", userId, { email: user?.email, fullName: user?.fullName })
      );
      await repos.audit.record({
        actorId: userId,
        action: "user.totp_enabled",
        resourceType: "user",
        resourceId: userId,
        metadata: { recoveryCodesCreated: yeniKodlar.length },
        context
      });
      return { enabled: true, recoveryCodes: yeniKodlar.map(formatRecoveryCode), recoveryCodesRemaining: kalan || yeniKodlar.length };
    });
  }
}

export class DisableTotpCommand extends Command {
  readonly userId: string;
  readonly currentPassword: unknown;
  readonly code: unknown;
  /** Telefon elde değilse uygulama kodu yerine. */
  readonly recoveryCode: unknown;

  constructor(input?: { userId?: string; currentPassword?: unknown; code?: unknown; recoveryCode?: unknown }) {
    super();
    this.userId = input?.userId as string;
    this.currentPassword = input?.currentPassword;
    this.code = input?.code;
    this.recoveryCode = input?.recoveryCode;
  }
}

/** Kapatma parola VE ikinci etken ister: çalınan bir oturum korumayı kaldıramasın. */
export class DisableTotpHandler implements Handler<DisableTotpCommand, Row, UseCaseContext> {
  private readonly unitOfWork: UnitOfWork;
  private readonly passwordHasher: PasswordHasher;
  private readonly opaqueTokens: OpaqueTokens;
  private readonly totp: Totp;
  private readonly clock: Clock;
  private readonly cache: Cache;

  constructor({
    unitOfWork,
    passwordHasher,
    opaqueTokens,
    totp,
    clock,
    cache
  }: {
    unitOfWork: UnitOfWork;
    passwordHasher: PasswordHasher;
    opaqueTokens: OpaqueTokens;
    totp: Totp;
    clock: Clock;
    cache: Cache;
  }) {
    this.unitOfWork = unitOfWork;
    this.passwordHasher = passwordHasher;
    this.opaqueTokens = opaqueTokens;
    this.totp = totp;
    this.clock = clock;
    this.cache = cache;
  }

  async handle({ userId, currentPassword, code, recoveryCode }: DisableTotpCommand, context: UseCaseContext = {}): Promise<Row> {
    const user = await parolayiDogrula(this.unitOfWork, this.passwordHasher, userId, currentPassword);
    if (!(await acquireCodeAttempt(this.cache, userId))) {
      throw new TooManyAttemptsError("Bu hesapta çok fazla hatalı kod denendi. Bir saat sonra tekrar deneyin.", {
        retryAfterSeconds: KOD_BEKLEME_SN
      });
    }
    await this.unitOfWork.run(async (repos) => {
      const now = this.clock.now();
      const kayit = await repos.totp.lock(userId);
      if (!kayit?.confirmedAt) throw new ConflictError("Doğrulama uygulaması açık değil.");

      const kurtarma = normalizeRecoveryCode(recoveryCode);
      const adim = kurtarma ? null : this.totp.matchStep(kayit.secret, temizKod(code), now);
      const dogru = kurtarma
        ? await repos.recoveryCodes.consume(userId, this.opaqueTokens.hash(kurtarma), now)
        : adim !== null && (await repos.totp.useStep(userId, adim));
      if (!dogru) throw new ValidationError("Kod hatalı ya da daha önce kullanılmış. Uygulamadaki bir sonraki kodu deneyin.");

      await repos.totp.remove(userId);
      await repos.outbox.add(
        domainEvent(EventTypes.USER_TOTP_DISABLED, "user", userId, { email: user.email, fullName: user.fullName })
      );
      await repos.audit.record({
        actorId: userId,
        action: "user.totp_disabled",
        resourceType: "user",
        resourceId: userId,
        metadata: { yontem: kurtarma ? "kurtarma_kodu" : "totp" },
        context
      });
    });
    await clearCodeAttempts(this.cache, userId);
    return { enabled: false };
  }
}
