"use strict";

import { Command, type Handler } from "../../shared/cqrs/Message";
import { ConflictError, NotFoundError, UnauthorizedError, ValidationError } from "../../../domain/shared/errors";
import { requireUuid } from "../../../domain/shared/guards";
import { EventTypes, domainEvent } from "../../../domain/shared/DomainEvent";
import type { UseCaseContext } from "../../shared/authorize";
import type { Clock, IdGenerator, PasswordHasher, Row, Totp, UnitOfWork } from "../../shared/contracts";

/*
 * Doğrulama uygulamasıyla (TOTP) ikinci adım: kurulumu başlat, kodla onayla,
 * kapat. Başlatma ve kapatma mevcut parolayı yeniden sorar: açık bırakılmış
 * bir oturum hesabın ikinci adımını değiştirememeli.
 */
interface Deps {
  unitOfWork: UnitOfWork;
  passwordHasher: PasswordHasher;
  totp: Totp;
  clock: Clock;
  ids: IdGenerator;
}

async function parolaDogrula({ unitOfWork, passwordHasher }: Deps, userId: string, parola: unknown): Promise<Row> {
  requireUuid(userId, "Kullanıcı");
  const user = await unitOfWork.run((repos) => repos.users.findById(userId));
  if (!user) throw new NotFoundError("Kullanıcı bulunamadı.");
  const dogru =
    typeof parola === "string" && parola.length <= 200 && (await passwordHasher.verify(parola, String(user.passwordHash)));
  if (!dogru) throw new UnauthorizedError("Mevcut parola hatalı.");
  return user;
}

export class BeginTotpSetupCommand extends Command {
  readonly userId: string;
  readonly currentPassword: unknown;

  constructor(input?: { userId?: string; currentPassword?: unknown }) {
    super();
    this.userId = input?.userId as string;
    this.currentPassword = input?.currentPassword;
  }
}

/** Sırrın açık hâli yalnızca bu yanıtta döner; kod girilene kadar girişte sorulmaz. */
export class BeginTotpSetupHandler implements Handler<BeginTotpSetupCommand, Row, UseCaseContext> {
  private readonly deps: Deps;

  constructor(deps: Deps) {
    this.deps = deps;
  }

  async handle({ userId, currentPassword }: BeginTotpSetupCommand): Promise<Row> {
    const user = await parolaDogrula(this.deps, userId, currentPassword);
    const secret = this.deps.totp.generateSecret();
    const yazildi = await this.deps.unitOfWork.run((repos) => repos.totp.savePending({ id: this.deps.ids.uuid(), userId, secret }));
    if (!yazildi) throw new ConflictError("Doğrulama uygulaması zaten açık. Değiştirmek için önce kapatın.");
    return { secret, uri: this.deps.totp.uri(secret, String(user.email)) };
  }
}

export class EnableTotpCommand extends Command {
  readonly userId: string;
  readonly code: unknown;

  constructor(input?: { userId?: string; code?: unknown }) {
    super();
    this.userId = input?.userId as string;
    this.code = input?.code;
  }
}

export class EnableTotpHandler implements Handler<EnableTotpCommand, Row, UseCaseContext> {
  private readonly deps: Deps;

  constructor(deps: Deps) {
    this.deps = deps;
  }

  async handle({ userId, code }: EnableTotpCommand, context: UseCaseContext = {}): Promise<Row> {
    requireUuid(userId, "Kullanıcı");
    const temiz = typeof code === "string" ? code.replace(/\s+/g, "") : "";
    return this.deps.unitOfWork.run(async (repos) => {
      const kayit = await repos.totp.find(userId);
      if (!kayit) throw new NotFoundError("Önce kurulumu başlatın.");
      if (kayit.confirmedAt) throw new ConflictError("Doğrulama uygulaması zaten açık.");
      const now = this.deps.clock.now();
      const adim = this.deps.totp.matchStep(kayit.secret, temiz, now);
      if (adim === null) throw new ValidationError("Kod hatalı. Telefonunuzun saatinin doğru olduğundan emin olup yeni kodu girin.");
      if (!(await repos.totp.confirm(userId, adim, now))) throw new ConflictError("Doğrulama uygulaması zaten açık.");

      const user = await repos.users.findById(userId);
      await repos.outbox.add(
        domainEvent(EventTypes.USER_TOTP_ENABLED, "user", userId, { email: user?.email, fullName: user?.fullName })
      );
      await repos.audit.record({ actorId: userId, action: "user.totp_enabled", resourceType: "user", resourceId: userId, context });
      return { enabled: true };
    });
  }
}

export class DisableTotpCommand extends Command {
  readonly userId: string;
  readonly currentPassword: unknown;

  constructor(input?: { userId?: string; currentPassword?: unknown }) {
    super();
    this.userId = input?.userId as string;
    this.currentPassword = input?.currentPassword;
  }
}

export class DisableTotpHandler implements Handler<DisableTotpCommand, Row, UseCaseContext> {
  private readonly deps: Deps;

  constructor(deps: Deps) {
    this.deps = deps;
  }

  async handle({ userId, currentPassword }: DisableTotpCommand, context: UseCaseContext = {}): Promise<Row> {
    const user = await parolaDogrula(this.deps, userId, currentPassword);
    await this.deps.unitOfWork.run(async (repos) => {
      // Yarım kalmış kurulum da silinir; bildirim yalnızca etkin olan kapanınca gider.
      if (!(await repos.totp.remove(userId))) return;
      await repos.outbox.add(
        domainEvent(EventTypes.USER_TOTP_DISABLED, "user", userId, { email: user.email, fullName: user.fullName })
      );
      await repos.audit.record({ actorId: userId, action: "user.totp_disabled", resourceType: "user", resourceId: userId, context });
    });
    return { enabled: false };
  }
}
