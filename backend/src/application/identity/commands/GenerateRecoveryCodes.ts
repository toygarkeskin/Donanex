"use strict";

import { Command, type Handler } from "../../shared/cqrs/Message";
import { NotFoundError, UnauthorizedError } from "../../../domain/shared/errors";
import { requireUuid } from "../../../domain/shared/guards";
import { RECOVERY_CODE_COUNT, formatRecoveryCode, recoveryCodeFromHex } from "../../../domain/identity/RecoveryCode";
import { EventTypes, domainEvent } from "../../../domain/shared/DomainEvent";
import type { UseCaseContext } from "../../shared/authorize";
import type { OpaqueTokens, PasswordHasher, Row, UnitOfWork } from "../../shared/contracts";

export class GenerateRecoveryCodesCommand extends Command {
  readonly userId: string;
  readonly currentPassword: unknown;

  constructor(input?: { userId?: string; currentPassword?: unknown }) {
    super();
    this.userId = input?.userId as string;
    this.currentPassword = input?.currentPassword;
  }
}

/**
 * Yeni kurtarma kodları üretir; eskilerin hepsi geçersiz olur.
 *
 * Mevcut parola yeniden soruluyor: açık bırakılmış bir oturumdan kodları
 * üretip almak, hesabı ele geçirmenin kalıcı bir yolu olurdu. Kodların açık
 * hâli YALNIZCA bu yanıtta dönüyor; sunucuda özetleri tutuluyor. Hesap
 * sahibine "kodlar yenilendi" e-postası ve bildirimi gidiyor.
 */
export class GenerateRecoveryCodesHandler implements Handler<GenerateRecoveryCodesCommand, Row, UseCaseContext> {
  private readonly unitOfWork: UnitOfWork;
  private readonly opaqueTokens: OpaqueTokens;
  private readonly passwordHasher: PasswordHasher;

  constructor({
    unitOfWork,
    opaqueTokens,
    passwordHasher
  }: {
    unitOfWork: UnitOfWork;
    opaqueTokens: OpaqueTokens;
    passwordHasher: PasswordHasher;
  }) {
    this.unitOfWork = unitOfWork;
    this.opaqueTokens = opaqueTokens;
    this.passwordHasher = passwordHasher;
  }

  async handle({ userId, currentPassword }: GenerateRecoveryCodesCommand, context: UseCaseContext = {}): Promise<Row> {
    requireUuid(userId, "Kullanıcı");
    const user = await this.unitOfWork.run((repos) => repos.users.findById(userId));
    if (!user) throw new NotFoundError("Kullanıcı bulunamadı.");
    const dogru =
      typeof currentPassword === "string" &&
      currentPassword.length <= 200 &&
      (await this.passwordHasher.verify(currentPassword, String(user.passwordHash)));
    if (!dogru) throw new UnauthorizedError("Mevcut parola hatalı.");

    const kodlar = new Set<string>();
    while (kodlar.size < RECOVERY_CODE_COUNT) kodlar.add(recoveryCodeFromHex(this.opaqueTokens.generate()));
    const liste = [...kodlar];

    await this.unitOfWork.run(async (repos) => {
      await repos.recoveryCodes.replaceAll(
        userId,
        liste.map((kod) => this.opaqueTokens.hash(kod))
      );
      await repos.outbox.add(
        domainEvent(EventTypes.USER_RECOVERY_CODES_GENERATED, "user", userId, {
          email: user.email,
          fullName: user.fullName
        })
      );
      // Denetim kaydında kodların kendisi YOK; yalnızca sayısı.
      await repos.audit.record({
        actorId: userId,
        action: "user.recovery_codes_generated",
        resourceType: "user",
        resourceId: userId,
        metadata: { count: liste.length },
        context
      });
    });

    return { codes: liste.map(formatRecoveryCode), remaining: liste.length };
  }
}
