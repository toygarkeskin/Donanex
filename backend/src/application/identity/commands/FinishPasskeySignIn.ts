"use strict";

import { Command, type Handler } from "../../shared/cqrs/Message";
import { ForbiddenError, UnauthorizedError } from "../../../domain/shared/errors";
import { isUuid } from "../../../domain/shared/guards";
import { UserStatus } from "../../../domain/identity/User";
import { finishSignIn, type SignedIn } from "../services/loginCode";
import { girisAnahtari, type PasskeyTorenDurumu } from "../services/passkey";
import type { UseCaseContext } from "../../shared/authorize";
import type { TransientStore, Clock, OpaqueTokens, PasskeyCeremony, UnitOfWork } from "../../shared/contracts";

export class FinishPasskeySignInCommand extends Command {
  readonly ceremonyId: unknown;
  readonly origin: unknown;
  readonly response: unknown;
  readonly guestCartId: string | null;

  constructor(input?: { ceremonyId?: unknown; origin?: unknown; response?: unknown; guestCartId?: string | null }) {
    super();
    this.ceremonyId = input?.ceremonyId;
    this.origin = input?.origin;
    this.response = input?.response;
    this.guestCartId = input?.guestCartId ?? null;
  }
}

const GECERSIZ = "Passkey ile giriş yapılamadı. Lütfen yeniden deneyin ya da parolanızla giriş yapın.";
const KAYITSIZ =
  "Seçtiğiniz passkey bu sitede kayıtlı değil (silinmiş ya da başka bir Donanex kurulumunda oluşturulmuş olabilir). " +
  "Başka bir passkey seçin ya da parolanızla girip Hesap bilgilerim sayfasından yeni passkey ekleyin.";

/**
 * Passkey ile girişin ikinci adımı.
 *
 * Passkey kendi başına iki etkenli: cihaz (sahip olunan) + parmak izi/yüz/PIN
 * (userVerification "required"). Bu yüzden e-posta kodu SORULMUYOR.
 *
 * Tek ayrım: sitede kayıtlı olmayan passkey ayrı mesaj veriyor (karar 92).
 * Kimlik bilgisi rastgele ve hiçbir hesaba bağlı değil; mesaj kullanıcı ya da
 * e-posta söylemiyor, yalnızca cihazdaki eski bir passkey'in seçildiğini anlatıyor.
 * Diğer bütün başarısızlıklar (imza, sayaç, tören) aynı genel mesajı veriyor. Tören durumu tek kullanımlık
 * (atomik alınıp siliniyor): aynı yanıt ikinci kez kullanılamaz. İmza sayacı
 * geri giderse anahtar kopyalanmış olabilir, giriş reddediliyor.
 */
export class FinishPasskeySignInHandler implements Handler<FinishPasskeySignInCommand, SignedIn, UseCaseContext> {
  private readonly unitOfWork: UnitOfWork;
  private readonly passkeyCeremony: PasskeyCeremony;
  private readonly transientStore: TransientStore;
  private readonly opaqueTokens: OpaqueTokens;
  private readonly clock: Clock;

  constructor(deps: {
    unitOfWork: UnitOfWork;
    passkeyCeremony: PasskeyCeremony;
    transientStore: TransientStore;
    opaqueTokens: OpaqueTokens;
    clock: Clock;
  }) {
    this.unitOfWork = deps.unitOfWork;
    this.passkeyCeremony = deps.passkeyCeremony;
    this.transientStore = deps.transientStore;
    this.opaqueTokens = deps.opaqueTokens;
    this.clock = deps.clock;
  }

  async handle({ ceremonyId, origin, response, guestCartId }: FinishPasskeySignInCommand, context: UseCaseContext = {}): Promise<SignedIn> {
    if (!isUuid(ceremonyId)) throw new UnauthorizedError(GECERSIZ);
    const durum = await this.transientStore.take<PasskeyTorenDurumu>(girisAnahtari(ceremonyId));
    if (!durum || durum.origin !== origin) throw new UnauthorizedError(GECERSIZ);

    const credentialId = this.passkeyCeremony.credentialIdOf(response);
    if (!credentialId) throw new UnauthorizedError(GECERSIZ);

    const kayit = await this.unitOfWork.run((repos) => repos.passkeys.findByCredentialId(credentialId));
    if (!kayit || kayit.rpId !== durum.rpId) throw new UnauthorizedError(KAYITSIZ);

    const dogrulanan = await this.passkeyCeremony.verifyAuthentication({
      response,
      expectedChallenge: durum.challenge,
      expectedOrigin: durum.origin,
      expectedRpId: durum.rpId,
      credential: { credentialId: kayit.credentialId, publicKey: kayit.publicKey, counter: kayit.counter, transports: kayit.transports }
    });
    if (!dogrulanan) {
      await this.unitOfWork.run((repos) =>
        repos.audit.record({
          actorId: kayit.userId,
          action: "user.passkey_failed",
          resourceType: "user",
          resourceId: kayit.userId,
          metadata: { passkeyId: kayit.id },
          context
        })
      );
      throw new UnauthorizedError(GECERSIZ);
    }

    return this.unitOfWork.run(async (repos) => {
      // Sayaç yalnızca ileri gider; eşzamanlı ikinci kullanım ya da kopya anahtar burada durur.
      if (!(await repos.passkeys.recordUse(kayit.id, dogrulanan.newCounter, this.clock.now()))) {
        throw new UnauthorizedError(GECERSIZ);
      }
      const user = await repos.users.findById(kayit.userId);
      if (!user) throw new UnauthorizedError(GECERSIZ);
      if (user.status === UserStatus.SUSPENDED) {
        throw new ForbiddenError("Hesabınız askıya alınmış. Destek ekibiyle iletişime geçin.");
      }
      return finishSignIn(repos, {
        user: { id: String(user.id), email: String(user.email), fullName: String(user.fullName) },
        guestCartId,
        opaqueTokens: this.opaqueTokens,
        clock: this.clock,
        context,
        method: "passkey"
      });
    });
  }
}
