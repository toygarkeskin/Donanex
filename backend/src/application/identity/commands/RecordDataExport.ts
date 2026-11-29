"use strict";

import { Command, type Handler } from "../../shared/cqrs/Message";
import { UnauthorizedError } from "../../../domain/shared/errors";
import type { UseCaseContext } from "../../shared/authorize";
import type { Row, UnitOfWork } from "../../shared/contracts";

export class RecordDataExportCommand extends Command {
  readonly userId: string | null;

  constructor(input?: { userId?: string | null }) {
    super();
    this.userId = input?.userId ?? null;
  }
}

/** Kişisel veri dökümünün alındığı denetim kaydına yazılır; güvenlik geçmişinde görünür. */
export class RecordDataExportHandler implements Handler<RecordDataExportCommand, Row, UseCaseContext> {
  private readonly unitOfWork: UnitOfWork;

  constructor({ unitOfWork }: { unitOfWork: UnitOfWork }) {
    this.unitOfWork = unitOfWork;
  }

  async handle({ userId }: RecordDataExportCommand, context: UseCaseContext = {}): Promise<Row> {
    if (!userId) throw new UnauthorizedError("Giriş yapmanız gerekiyor.");
    await this.unitOfWork.run(async (repos) => {
      await repos.audit.record({
        actorId: userId,
        action: "user.data_exported",
        resourceType: "user",
        resourceId: userId,
        context
      });
    });
    return { recorded: true };
  }
}
