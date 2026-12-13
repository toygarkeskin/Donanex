"use strict";

import { Command, type Handler } from "../../shared/cqrs/Message";
import { PASSKEY_CHALLENGE_TTL_SECONDS } from "../authPolicy";
import { girisAnahtari, torenAdresi, type PasskeyTorenDurumu } from "../services/passkey";
import type { TransientStore, IdGenerator, PasskeyCeremony, Row } from "../../shared/contracts";

export class BeginPasskeySignInCommand extends Command {
  readonly origin: unknown;

  constructor(input?: { origin?: unknown }) {
    super();
    this.origin = input?.origin;
  }
}

/**
 * Passkey ile girişin ilk adımı. Kullanıcı adı SORULMUYOR: tarayıcı bu siteye
 * ait passkey'leri kendisi gösteriyor (keşfedilebilir kimlik). Böylece bu uç
 * hangi e-postanın kayıtlı olduğunu da ele vermiyor.
 */
export class BeginPasskeySignInHandler implements Handler<BeginPasskeySignInCommand, Row> {
  private readonly passkeyCeremony: PasskeyCeremony;
  private readonly transientStore: TransientStore;
  private readonly ids: IdGenerator;
  private readonly passkeyOrigins: readonly string[];

  constructor(deps: { passkeyCeremony: PasskeyCeremony; transientStore: TransientStore; ids: IdGenerator; passkeyOrigins: readonly string[] }) {
    this.passkeyCeremony = deps.passkeyCeremony;
    this.transientStore = deps.transientStore;
    this.ids = deps.ids;
    this.passkeyOrigins = deps.passkeyOrigins;
  }

  async handle({ origin }: BeginPasskeySignInCommand): Promise<Row> {
    const adres = torenAdresi(origin, this.passkeyOrigins);
    const { options, challenge } = await this.passkeyCeremony.authenticationOptions({ rpId: adres.rpId });
    const torenId = this.ids.uuid();
    const durum: PasskeyTorenDurumu = { challenge, ...adres };
    await this.transientStore.set(girisAnahtari(torenId), durum, PASSKEY_CHALLENGE_TTL_SECONDS);
    return { ceremonyId: torenId, options };
  }
}
