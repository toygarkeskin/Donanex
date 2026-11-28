"use strict";

import { Command, type Handler } from "../../shared/cqrs/Message";
import { requireUuid } from "../../../domain/shared/guards";
import type { UseCaseContext } from "../../shared/authorize";
import type { Row, UnitOfWork } from "../../shared/contracts";

export class ForgetTrustedDevicesCommand extends Command {
  readonly userId: string;

  constructor(input?: { userId?: string }) {
    super();
    this.userId = input?.userId as string;
  }
}

/**
 * "Bu cihazı 30 gün hatırla" ile kod sorulmayan bütün cihazları unutturur:
 * bir sonraki girişte her cihazda e-posta kodu yeniden sorulur. Açık
 * oturumları kapatmaz (onun için ayrı komut var).
 */
export class ForgetTrustedDevicesHandler implements Handler<ForgetTrustedDevicesCommand, Row, UseCaseContext> {
  private readonly unitOfWork: UnitOfWork;

  constructor({ unitOfWork }: { unitOfWork: UnitOfWork }) {
    this.unitOfWork = unitOfWork;
  }

  async handle({ userId }: ForgetTrustedDevicesCommand, context: UseCaseContext = {}): Promise<Row> {
    requireUuid(userId, "Kullanıcı");
    await this.unitOfWork.run(async (repos) => {
      await repos.loginChallenges.revokeTrustedDevices(userId);
      await repos.audit.record({
        actorId: userId,
        action: "user.trusted_devices_forgotten",
        resourceType: "user",
        resourceId: userId,
        context
      });
    });
    return { forgotten: true };
  }
}
