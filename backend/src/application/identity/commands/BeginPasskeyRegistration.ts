"use strict";

import { Command, type Handler } from "../../shared/cqrs/Message";
import { ConflictError, NotFoundError } from "../../../domain/shared/errors";
import { requireUuid } from "../../../domain/shared/guards";
import { MAX_PASSKEYS_PER_USER, PASSKEY_CHALLENGE_TTL_SECONDS } from "../authPolicy";
import { kayitAnahtari, torenAdresi, type PasskeyTorenDurumu } from "../services/passkey";
import type { UseCaseContext } from "../../shared/authorize";
import type { TransientStore, PasskeyCeremony, Row, UnitOfWork } from "../../shared/contracts";

export class BeginPasskeyRegistrationCommand extends Command {
  readonly userId: string;
  readonly origin: unknown;

  constructor(input?: { userId?: string; origin?: unknown }) {
    super();
    this.userId = input?.userId as string;
    this.origin = input?.origin;
  }
}

/**
 * Yeni passkey kaydının ilk adımı: tarayıcıya verilecek seçenekleri üretir.
 * Yalnızca GİRİŞ YAPMIŞ kullanıcı kendi hesabına passkey ekleyebilir; kullanıcı
 * kimliği oturumdan geliyor, istemciden değil.
 */
export class BeginPasskeyRegistrationHandler implements Handler<BeginPasskeyRegistrationCommand, Row, UseCaseContext> {
  private readonly unitOfWork: UnitOfWork;
  private readonly passkeyCeremony: PasskeyCeremony;
  private readonly transientStore: TransientStore;
  private readonly passkeyOrigins: readonly string[];

  constructor(deps: { unitOfWork: UnitOfWork; passkeyCeremony: PasskeyCeremony; transientStore: TransientStore; passkeyOrigins: readonly string[] }) {
    this.unitOfWork = deps.unitOfWork;
    this.passkeyCeremony = deps.passkeyCeremony;
    this.transientStore = deps.transientStore;
    this.passkeyOrigins = deps.passkeyOrigins;
  }

  async handle({ userId, origin }: BeginPasskeyRegistrationCommand): Promise<Row> {
    requireUuid(userId, "Kullanıcı");
    const adres = torenAdresi(origin, this.passkeyOrigins);

    const { user, mevcut } = await this.unitOfWork.run(async (repos) => ({
      user: await repos.users.findById(userId),
      mevcut: await repos.passkeys.listForUser(userId)
    }));
    if (!user) throw new NotFoundError("Hesap bulunamadı.");
    if (mevcut.length >= MAX_PASSKEYS_PER_USER) {
      throw new ConflictError(`Bir hesaba en fazla ${MAX_PASSKEYS_PER_USER} passkey eklenebilir. Kullanmadığınızı silin.`);
    }

    const { options, challenge } = await this.passkeyCeremony.registrationOptions({
      rpId: adres.rpId,
      rpName: "Donanex",
      userId,
      userName: String(user.email),
      userDisplayName: String(user.fullName),
      exclude: mevcut.map((p) => ({ credentialId: p.credentialId, transports: p.transports }))
    });

    const durum: PasskeyTorenDurumu = { challenge, ...adres };
    await this.transientStore.set(kayitAnahtari(userId), durum, PASSKEY_CHALLENGE_TTL_SECONDS);
    return options;
  }
}
