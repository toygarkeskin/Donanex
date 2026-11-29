"use strict";

import { Query, type Handler } from "../../shared/cqrs/Message";
import { NotFoundError, UnauthorizedError } from "../../../domain/shared/errors";
import type { UseCaseContext } from "../../shared/authorize";
import type { Clock, PersonalDataReadModel, Row } from "../../shared/contracts";

export const EXPORT_FORMAT = "donanex-kisisel-veri/1";

export class ExportMyDataQuery extends Query {
  readonly userId: string | null;

  constructor(input?: { userId?: string | null }) {
    super();
    this.userId = input?.userId ?? null;
  }
}

/**
 * Kişinin kendi verisinin makine tarafından okunabilir dökümü (JSON).
 * Yalnızca oturumdaki kullanıcının kaydı; başkası adına istenemez.
 */
export class ExportMyDataHandler implements Handler<ExportMyDataQuery, Row, UseCaseContext> {
  private readonly readModel: PersonalDataReadModel;
  private readonly clock: Clock;

  constructor({ personalDataReadModel, clock }: { personalDataReadModel: PersonalDataReadModel; clock: Clock }) {
    this.readModel = personalDataReadModel;
    this.clock = clock;
  }

  async handle({ userId }: ExportMyDataQuery): Promise<Row> {
    if (!userId) throw new UnauthorizedError("Giriş yapmanız gerekiyor.");
    const veri = await this.readModel.exportForUser(userId);
    if (!veri) throw new NotFoundError("Hesap bulunamadı.");
    return {
      format: EXPORT_FORMAT,
      generatedAt: this.clock.now().toISOString(),
      notice:
        "Bu dosya Donanex hesabınıza bağlı kişisel verilerinizi içerir. Güvenli bir yerde saklayın, " +
        "kimseyle paylaşmayın. Parola, oturum anahtarları ve kurtarma kodları güvenlik nedeniyle dosyada yer almaz.",
      ...veri
    };
  }
}
