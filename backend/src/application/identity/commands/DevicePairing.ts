"use strict";

import { Command, type Handler } from "../../shared/cqrs/Message";
import { ConflictError, ForbiddenError, NotFoundError, UnauthorizedError } from "../../../domain/shared/errors";
import { isUuid, requireUuid } from "../../../domain/shared/guards";
import { UserStatus } from "../../../domain/identity/User";
import {
  PAIRING_MAX_ATTEMPTS,
  PAIRING_TTL_MS,
  PairingStatus,
  isPairingExpired,
  normalizePairingCode
} from "../../../domain/identity/DevicePairing";
import { finishSignIn, type SignedIn } from "../services/loginCode";
import { varsayilanAd } from "../services/passkey";
import type { UseCaseContext } from "../../shared/authorize";
import type { Clock, IdGenerator, OpaqueTokens, Row, UnitOfWork } from "../../shared/contracts";

type Bagimlilik = { unitOfWork: UnitOfWork; opaqueTokens: OpaqueTokens; clock: Clock; ids: IdGenerator };

const GECERSIZ = "Bu QR kodunun süresi doldu ya da kullanıldı. Yeni cihazda yeni bir QR açın.";

/* ======================================================= 1) başlat (yeni cihaz) */

export class StartDevicePairingCommand extends Command {}

export interface DevicePairingStarted {
  readonly pairingId: string;
  /** Yeni cihazda kalır; durumu sormak için. QR'a girmez. */
  readonly pollToken: string;
  /** QR'ın içeriği; girişli cihaz okutur. */
  readonly scanToken: string;
  readonly code: string;
  readonly expiresAt: string;
}

/** Yeni cihaz (girişsiz) bir eşleştirme isteği açar. */
export class StartDevicePairingHandler implements Handler<StartDevicePairingCommand, DevicePairingStarted, UseCaseContext> {
  private readonly d: Bagimlilik;

  constructor(d: Bagimlilik) {
    this.d = d;
  }

  async handle(_c: StartDevicePairingCommand, context: UseCaseContext = {}): Promise<DevicePairingStarted> {
    const id = this.d.ids.uuid();
    const pollToken = this.d.opaqueTokens.generate();
    const scanToken = this.d.opaqueTokens.generate();
    const code = this.d.opaqueTokens.numericCode(2);
    const expiresAt = new Date(this.d.clock.now().getTime() + PAIRING_TTL_MS);
    await this.d.unitOfWork.run((repos) =>
      repos.devicePairings.create({
        id,
        pollHash: this.d.opaqueTokens.hash(pollToken),
        scanHash: this.d.opaqueTokens.hash(scanToken),
        code,
        requesterIp: typeof context.ip === "string" ? context.ip : null,
        requesterUserAgent: typeof context.userAgent === "string" ? context.userAgent : null,
        expiresAt
      })
    );
    return { pairingId: id, pollToken, scanToken, code, expiresAt: expiresAt.toISOString() };
  }
}

/* ============================================ 2) incele (girişli cihaz, QR okuttu) */

export class InspectDevicePairingCommand extends Command {
  readonly userId: string;
  readonly scanToken: unknown;

  constructor(input?: { userId?: string; scanToken?: unknown }) {
    super();
    this.userId = input?.userId as string;
    this.scanToken = input?.scanToken;
  }
}

/** Onaylayan kişiye hangi cihazın giriş istediğini gösterir (sayıyı GÖSTERMEZ). */
export class InspectDevicePairingHandler implements Handler<InspectDevicePairingCommand, Row, UseCaseContext> {
  private readonly d: Bagimlilik;

  constructor(d: Bagimlilik) {
    this.d = d;
  }

  async handle({ userId, scanToken }: InspectDevicePairingCommand): Promise<Row> {
    requireUuid(userId, "Kullanıcı");
    if (!this.d.opaqueTokens.isWellFormed(scanToken)) throw new NotFoundError(GECERSIZ);
    return this.d.unitOfWork.run(async (repos) => {
      const p = await repos.devicePairings.lockByScanHash(this.d.opaqueTokens.hash(scanToken as string));
      if (!p || p.status !== PairingStatus.PENDING || isPairingExpired(p.expiresAt, this.d.clock.now())) {
        throw new NotFoundError(GECERSIZ);
      }
      return {
        device: varsayilanAd(p.requesterUserAgent ?? null),
        ip: p.requesterIp ?? null,
        createdAt: p.createdAt,
        expiresAt: p.expiresAt
      };
    });
  }
}

/* ======================================== 3) onayla / reddet (girişli cihaz) */

export class ApproveDevicePairingCommand extends Command {
  readonly userId: string;
  readonly scanToken: unknown;
  readonly code: unknown;
  readonly approve: boolean;

  constructor(input?: { userId?: string; scanToken?: unknown; code?: unknown; approve?: unknown }) {
    super();
    this.userId = input?.userId as string;
    this.scanToken = input?.scanToken;
    this.code = input?.code;
    this.approve = input?.approve !== false;
  }
}

type OnaySonucu = { durum: "tamam" | "reddedildi" } | { durum: "yanlis"; kalan: number } | { durum: "kilit" };

/**
 * Onay: yeni cihazdaki 2 haneli sayı burada yazılmalı. 3 yanlış denemede
 * istek reddedilir. Yanlış deneme sayacı işlemin İÇİNDE artıyor, hata
 * DIŞINDA atılıyor (geri alma sayacı sıfırlamasın).
 */
export class ApproveDevicePairingHandler implements Handler<ApproveDevicePairingCommand, Row, UseCaseContext> {
  private readonly d: Bagimlilik;

  constructor(d: Bagimlilik) {
    this.d = d;
  }

  async handle({ userId, scanToken, code, approve }: ApproveDevicePairingCommand, context: UseCaseContext = {}): Promise<Row> {
    requireUuid(userId, "Kullanıcı");
    if (!this.d.opaqueTokens.isWellFormed(scanToken)) throw new NotFoundError(GECERSIZ);
    const sayi = normalizePairingCode(code);

    const sonuc = await this.d.unitOfWork.run<OnaySonucu>(async (repos) => {
      const p = await repos.devicePairings.lockByScanHash(this.d.opaqueTokens.hash(scanToken as string));
      if (!p || p.status !== PairingStatus.PENDING || isPairingExpired(p.expiresAt, this.d.clock.now())) {
        throw new NotFoundError(GECERSIZ);
      }
      const onaylayan = await repos.users.findById(userId);
      if (!onaylayan || onaylayan.status === UserStatus.SUSPENDED) throw new ForbiddenError("Hesabınız bu işlem için uygun değil.");

      const kaydet = (action: string, metadata: Row = {}) =>
        repos.audit.record({
          actorId: userId,
          action,
          resourceType: "user",
          resourceId: userId,
          metadata: { device: varsayilanAd(p.requesterUserAgent ?? null), ip: p.requesterIp ?? null, ...metadata },
          context
        });

      if (!approve) {
        await repos.devicePairings.deny(p.id);
        await kaydet("user.device_pairing_denied");
        return { durum: "reddedildi" };
      }
      if (sayi !== p.code) {
        const deneme = await repos.devicePairings.recordFailure(p.id);
        if (deneme >= PAIRING_MAX_ATTEMPTS) {
          await repos.devicePairings.deny(p.id);
          await kaydet("user.device_pairing_denied", { reason: "wrong_code" });
          return { durum: "kilit" };
        }
        return { durum: "yanlis", kalan: PAIRING_MAX_ATTEMPTS - deneme };
      }
      await repos.devicePairings.approve(p.id, userId);
      await kaydet("user.device_pairing_approved");
      return { durum: "tamam" };
    });

    if (sonuc.durum === "yanlis") {
      throw new ConflictError(`Sayı eşleşmiyor. Yeni cihazdaki sayıyı yazın (${sonuc.kalan} deneme kaldı).`);
    }
    if (sonuc.durum === "kilit") throw new ConflictError("Çok fazla yanlış sayı; istek iptal edildi. Yeni cihazda yeni QR açın.");
    return { approved: sonuc.durum === "tamam" };
  }
}

/* ================================================ 4) sorgula (yeni cihaz) */

export class PollDevicePairingCommand extends Command {
  readonly pairingId: unknown;
  readonly pollToken: unknown;
  readonly guestCartId: string | null;

  constructor(input?: { pairingId?: unknown; pollToken?: unknown; guestCartId?: string | null }) {
    super();
    this.pairingId = input?.pairingId;
    this.pollToken = input?.pollToken;
    this.guestCartId = input?.guestCartId ?? null;
  }
}

export type PairingPollResult = { status: "pending" | "denied" | "expired" } | ({ status: "approved" } & SignedIn);

/**
 * Yeni cihaz durumu sorar. Onaylanmışsa istek TAMAMLANIR (tek kullanım) ve
 * oturum bu cihaza açılır. Sorgulama belirteci yanlışsa istek yokmuş gibi
 * davranılır (var olup olmadığı ele verilmez).
 */
export class PollDevicePairingHandler implements Handler<PollDevicePairingCommand, PairingPollResult, UseCaseContext> {
  private readonly d: Bagimlilik;

  constructor(d: Bagimlilik) {
    this.d = d;
  }

  async handle({ pairingId, pollToken, guestCartId }: PollDevicePairingCommand, context: UseCaseContext = {}): Promise<PairingPollResult> {
    if (!isUuid(pairingId) || !this.d.opaqueTokens.isWellFormed(pollToken)) throw new UnauthorizedError(GECERSIZ);
    return this.d.unitOfWork.run<PairingPollResult>(async (repos) => {
      const p = await repos.devicePairings.lockById(pairingId);
      if (!p || p.pollHash !== this.d.opaqueTokens.hash(pollToken as string)) throw new UnauthorizedError(GECERSIZ);
      if (p.status === PairingStatus.DENIED) return { status: "denied" };
      if (p.status === PairingStatus.COMPLETED) throw new UnauthorizedError(GECERSIZ);
      if (isPairingExpired(p.expiresAt, this.d.clock.now())) return { status: "expired" };
      if (p.status === PairingStatus.PENDING) return { status: "pending" };

      // Onaylandı: tek kullanımlık tamamla ve oturumu BU cihaza aç.
      await repos.devicePairings.complete(p.id);
      const user = await repos.users.findById(p.userId);
      if (!user) throw new UnauthorizedError(GECERSIZ);
      if (user.status === UserStatus.SUSPENDED) throw new ForbiddenError("Hesabınız askıya alınmış. Destek ekibiyle iletişime geçin.");
      const signedIn = await finishSignIn(repos, {
        user: { id: String(user.id), email: String(user.email), fullName: String(user.fullName) },
        guestCartId,
        opaqueTokens: this.d.opaqueTokens,
        clock: this.d.clock,
        context,
        method: "qr"
      });
      return { status: "approved", ...signedIn };
    });
  }
}
