"use strict";

import { Command, type Handler } from "../../shared/cqrs/Message";
import { requireUuid } from "../../../domain/shared/guards";
import { NotFoundError } from "../../../domain/shared/errors";
import { EventTypes, domainEvent } from "../../../domain/shared/DomainEvent";
import { EMAIL_VERIFICATION_TTL_MS } from "../authPolicy";
import type { UseCaseContext } from "../../shared/authorize";
import type { Clock, OpaqueTokens, Row, UnitOfWork } from "../../shared/contracts";

export class ResendEmailVerificationCommand extends Command {
  readonly userId: string;

  constructor(input?: { userId?: string }) {
    super();
    this.userId = input?.userId as string;
  }
}

/**
 * Giriş yapmış kullanıcıya yeni bir e-posta doğrulama bağlantısı gönderir.
 * Önceki bağlantı geçersiz olur (aynı amaçta tek jeton). Adres zaten
 * doğrulanmışsa hiçbir şey göndermez. Sıklığı HTTP katmanında sınırlanır.
 */
export class ResendEmailVerificationHandler implements Handler<ResendEmailVerificationCommand, Row, UseCaseContext> {
  private readonly unitOfWork: UnitOfWork;
  private readonly opaqueTokens: OpaqueTokens;
  private readonly clock: Clock;

  constructor({ unitOfWork, opaqueTokens, clock }: { unitOfWork: UnitOfWork; opaqueTokens: OpaqueTokens; clock: Clock }) {
    this.unitOfWork = unitOfWork;
    this.opaqueTokens = opaqueTokens;
    this.clock = clock;
  }

  async handle({ userId }: ResendEmailVerificationCommand, context: UseCaseContext = {}): Promise<Row> {
    requireUuid(userId, "Kullanıcı");
    const token = this.opaqueTokens.generate();

    return this.unitOfWork.run(async (repos) => {
      const user = await repos.users.findById(userId);
      if (!user) throw new NotFoundError("Kullanıcı bulunamadı.");
      if (user.emailVerified) return { sent: false, alreadyVerified: true, email: user.email };

      await repos.verificationTokens.replace({
        purpose: "email_verification",
        userId,
        tokenHash: this.opaqueTokens.hash(token),
        expiresAt: new Date(this.clock.now().getTime() + EMAIL_VERIFICATION_TTL_MS)
      });
      await repos.outbox.add(
        domainEvent(EventTypes.USER_EMAIL_VERIFICATION_REQUESTED, "user", userId, {
          email: user.email,
          fullName: user.fullName,
          verificationToken: token
        })
      );
      await repos.audit.record({
        actorId: userId,
        action: "user.email_verification_requested",
        resourceType: "user",
        resourceId: userId,
        context
      });
      return { sent: true, alreadyVerified: false, email: user.email };
    });
  }
}
