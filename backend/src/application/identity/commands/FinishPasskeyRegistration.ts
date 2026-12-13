"use strict";

import { Command, type Handler } from "../../shared/cqrs/Message";
import { ConflictError, NotFoundError, ValidationError } from "../../../domain/shared/errors";
import { requireUuid } from "../../../domain/shared/guards";
import { EventTypes, domainEvent } from "../../../domain/shared/DomainEvent";
import { MAX_PASSKEYS_PER_USER } from "../authPolicy";
import { kayitAnahtari, passkeyAdi, varsayilanAd, type PasskeyTorenDurumu } from "../services/passkey";
import type { UseCaseContext } from "../../shared/authorize";
import type { TransientStore, IdGenerator, PasskeyCeremony, Row, UnitOfWork } from "../../shared/contracts";

export class FinishPasskeyRegistrationCommand extends Command {
  readonly userId: string;
  readonly origin: unknown;
  readonly response: unknown;
  readonly name: unknown;

  constructor(input?: { userId?: string; origin?: unknown; response?: unknown; name?: unknown }) {
    super();
    this.userId = input?.userId as string;
    this.origin = input?.origin;
    this.response = input?.response;
    this.name = input?.name;
  }
}

/**
 * Passkey kaydının ikinci adımı: cihazın ürettiği açık anahtarı doğrular ve
 * saklar. Tören durumu tek kullanımlık; aynı yanıt ikinci kez kaydedilemez.
 * Hesap sahibine e-posta ve bildirim gider ("hesabınıza yeni passkey eklendi").
 */
export class FinishPasskeyRegistrationHandler implements Handler<FinishPasskeyRegistrationCommand, Row, UseCaseContext> {
  private readonly unitOfWork: UnitOfWork;
  private readonly passkeyCeremony: PasskeyCeremony;
  private readonly transientStore: TransientStore;
  private readonly ids: IdGenerator;

  constructor(deps: { unitOfWork: UnitOfWork; passkeyCeremony: PasskeyCeremony; transientStore: TransientStore; ids: IdGenerator }) {
    this.unitOfWork = deps.unitOfWork;
    this.passkeyCeremony = deps.passkeyCeremony;
    this.transientStore = deps.transientStore;
    this.ids = deps.ids;
  }

  async handle({ userId, origin, response, name }: FinishPasskeyRegistrationCommand, context: UseCaseContext = {}): Promise<Row> {
    requireUuid(userId, "Kullanıcı");
    const ad = passkeyAdi(name, varsayilanAd(context.userAgent));
    const durum = await this.transientStore.take<PasskeyTorenDurumu>(kayitAnahtari(userId));
    if (!durum || durum.origin !== origin) {
      throw new ValidationError("Passkey kaydının süresi doldu. Lütfen yeniden deneyin.");
    }

    const dogrulanan = await this.passkeyCeremony.verifyRegistration({
      response,
      expectedChallenge: durum.challenge,
      expectedOrigin: durum.origin,
      expectedRpId: durum.rpId
    });
    if (!dogrulanan) throw new ValidationError("Passkey doğrulanamadı. Lütfen yeniden deneyin.");

    const id = this.ids.uuid();
    await this.unitOfWork.run(async (repos) => {
      const user = await repos.users.findById(userId);
      if (!user) throw new NotFoundError("Hesap bulunamadı.");
      if ((await repos.passkeys.countForUser(userId)) >= MAX_PASSKEYS_PER_USER) {
        throw new ConflictError(`Bir hesaba en fazla ${MAX_PASSKEYS_PER_USER} passkey eklenebilir.`);
      }
      if (await repos.passkeys.findByCredentialId(dogrulanan.credentialId)) {
        throw new ConflictError("Bu passkey zaten kayıtlı.");
      }
      await repos.passkeys.create({
        id,
        userId,
        credentialId: dogrulanan.credentialId,
        publicKey: dogrulanan.publicKey,
        counter: dogrulanan.counter,
        transports: dogrulanan.transports,
        deviceType: dogrulanan.deviceType,
        backedUp: dogrulanan.backedUp,
        name: ad,
        rpId: durum.rpId
      });
      await repos.outbox.add(
        domainEvent(EventTypes.USER_PASSKEY_ADDED, "user", userId, {
          email: user.email,
          fullName: user.fullName,
          passkeyName: ad
        })
      );
      await repos.audit.record({
        actorId: userId,
        action: "user.passkey_added",
        resourceType: "user",
        resourceId: userId,
        metadata: { passkeyId: id, name: ad, rpId: durum.rpId },
        context
      });
    });

    return { id, name: ad, deviceType: dogrulanan.deviceType, backedUp: dogrulanan.backedUp };
  }
}
