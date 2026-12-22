"use strict";

import { Command, type Handler } from "../../shared/cqrs/Message";
import { ConflictError, NotFoundError, UnauthorizedError, ValidationError } from "../../../domain/shared/errors";
import { EventTypes, domainEvent } from "../../../domain/shared/DomainEvent";
import { RoleCodes } from "../../../domain/identity/Role";
import type { UseCaseContext } from "../../shared/authorize";
import type { Cache, Clock, PasswordHasher, Row, UnitOfWork } from "../../shared/contracts";

/** Onay için kullanıcının yazması gereken metin. */
export const SILME_ONAYI = "HESABIMI SİL";
/** Mali kayıtların saklama süresi (Vergi Usul Kanunu). */
export const SAKLAMA_YILI = 10;

export class DeleteAccountCommand extends Command {
  readonly userId: string | null;
  readonly currentPassword: unknown;
  readonly confirm: unknown;

  constructor(input?: { userId?: string | null; currentPassword?: unknown; confirm?: unknown }) {
    super();
    this.userId = input?.userId ?? null;
    this.currentPassword = input?.currentPassword;
    this.confirm = input?.confirm;
  }
}

/**
 * Hesabı siler (KVKK silme talebi).
 *
 * Kişisel veriler hemen silinir ya da anonimleşir: ad, e-posta, telefon,
 * adresler, oturumlar, passkey'ler, sepet, bildirimler, siparişlerdeki ad,
 * telefon ve açık adres. Mali kayıtlar (sipariş tutarları, ödemeler,
 * iadeler) 10 yıl saklanır; yorumlar yazar adı anonimleşerek kalır.
 *
 * Son etkin sistem yöneticisi hesabını silemez.
 * Mevcut parola ve yazılı onay zorunlu. Mağaza sahipliği, açık sipariş ya da
 * açık iade/garanti varken silinmez: önce tamamlanmalı (müşterinin hakkı ve
 * satıcının yükümlülüğü yarıda kalmasın).
 */
export class DeleteAccountHandler implements Handler<DeleteAccountCommand, Row, UseCaseContext> {
  private readonly unitOfWork: UnitOfWork;
  private readonly passwordHasher: PasswordHasher;
  private readonly clock: Clock;
  private readonly cache: Cache;

  constructor({
    unitOfWork,
    passwordHasher,
    clock,
    cache
  }: {
    unitOfWork: UnitOfWork;
    passwordHasher: PasswordHasher;
    clock: Clock;
    cache: Cache;
  }) {
    this.unitOfWork = unitOfWork;
    this.passwordHasher = passwordHasher;
    this.clock = clock;
    this.cache = cache;
  }

  async handle({ userId, currentPassword, confirm }: DeleteAccountCommand, context: UseCaseContext = {}): Promise<Row> {
    if (!userId) throw new UnauthorizedError("Giriş yapmanız gerekiyor.");
    if (typeof confirm !== "string" || confirm.trim().toLocaleUpperCase("tr-TR") !== SILME_ONAYI) {
      throw new ValidationError(`Onay için "${SILME_ONAYI}" yazın.`);
    }
    const user = await this.unitOfWork.run(({ users }) => users.findById(userId));
    if (!user) throw new NotFoundError("Hesap bulunamadı.");
    const ok =
      typeof currentPassword === "string" &&
      currentPassword.length <= 200 &&
      (await this.passwordHasher.verify(currentPassword, user.passwordHash));
    if (!ok) throw new UnauthorizedError("Mevcut parola hatalı.");

    const sonuc = await this.unitOfWork.run(async (repos) => {
      // Sistemde en az bir etkin yönetici kalmalı.
      if (
        (await repos.roles.hasRole(userId, RoleCodes.SYSTEM_ADMIN)) &&
        (await repos.roles.lockAndCountOtherActive(RoleCodes.SYSTEM_ADMIN, userId)) === 0
      ) {
        throw new ConflictError("Sistemdeki son yönetici hesabını silemez. Önce başka birine yönetici rolü verin.", { reason: "last_admin" });
      }
      const engel = await repos.accountDeletion.blockers(userId);
      if (engel.ownsStore) {
        throw new ConflictError("Mağaza sahibi olduğunuz bir mağaza var. Önce mağazayı devredin ya da kapatılmasını isteyin.", { reason: "owns_store" });
      }
      const acik = (engel.openOrders as string[]) ?? [];
      if (acik.length) {
        throw new ConflictError(`Tamamlanmamış siparişleriniz var (${acik.join(", ")}). Teslim alındıktan ya da iptal edildikten sonra hesabınızı silebilirsiniz.`, {
          reason: "open_orders"
        });
      }
      if (Number(engel.openClaims) > 0) {
        throw new ConflictError("Açık bir iade ya da garanti talebiniz var. Sonuçlandıktan sonra hesabınızı silebilirsiniz.", { reason: "open_claims" });
      }

      // Bilgilendirme e-postası özgün adrese, anonimleştirmeden ÖNCE kuyruğa.
      await repos.outbox.add(
        domainEvent(EventTypes.USER_ACCOUNT_DELETED, "user", userId, { email: user.email, fullName: user.fullName, retentionYears: SAKLAMA_YILI })
      );
      const simdi = this.clock.now();
      const saklamaSonu = new Date(simdi);
      saklamaSonu.setUTCFullYear(saklamaSonu.getUTCFullYear() + SAKLAMA_YILI);
      await repos.accountDeletion.anonymize(userId, { anonEmail: `silinmis-${userId}@silinmis.invalid`, purgeAfter: saklamaSonu });
      await repos.audit.record({
        actorId: userId,
        action: "user.deleted",
        resourceType: "user",
        resourceId: userId,
        metadata: { retentionYears: SAKLAMA_YILI },
        context: { ...context, ip: null, userAgent: null }
      });
      return { deleted: true, purgeAfter: saklamaSonu.toISOString() };
    });
    // Önbellekteki erişim politikası silinir: eski erişim jetonu anında geçersiz olur.
    await this.cache.delete(`policy:${userId}`);
    return sonuc;
  }
}
