"use strict";

import { Command, type Handler } from "../../shared/cqrs/Message";
import type { UseCaseContext } from "../../shared/authorize";
import type { Row, UnitOfWork } from "../../shared/contracts";
import { NotFoundError, ValidationError, ConflictError } from "../../../domain/shared/errors";
import { isUuid } from "../../../domain/shared/guards";
import { actorOf, assertMediaCan, normalizeScope } from "../scope";

/**
 * Medyayı arşivler (silmez; dosya diskte kalır).
 *
 * Bir ürün, marka ya da mağaza hâlâ kullanıyorsa arşivlenmez: körlemesine
 * arşivleme vitrinde kırık görsel bırakırdı. Önce kullanım yerlerinden
 * kaldırılmalı. Zaten arşivliyse işlem sessizce başarılıdır (idempotent).
 */
export class ArchiveMediaCommand extends Command {
  readonly storeId: string | null;
  readonly mediaId: string;

  constructor(input?: { storeId?: string | null; mediaId?: string }) {
    super();
    this.storeId = (input?.storeId ?? null) as string | null;
    this.mediaId = input?.mediaId as string;
  }
}

export class ArchiveMediaHandler implements Handler<ArchiveMediaCommand, Row, UseCaseContext> {
  private readonly unitOfWork: UnitOfWork;

  constructor({ unitOfWork }: { unitOfWork: UnitOfWork }) {
    this.unitOfWork = unitOfWork;
  }

  async handle({ storeId: rawStore, mediaId }: ArchiveMediaCommand, context: UseCaseContext = {}): Promise<Row> {
    const storeId = normalizeScope(rawStore);
    assertMediaCan(context, "media:archive", storeId);
    const actorId = actorOf(context);
    if (!isUuid(mediaId)) throw new ValidationError("Medya numarası geçersiz.");

    return this.unitOfWork.run(async (repos) => {
      const current = await repos.media.findInScope(mediaId, storeId);
      if (!current) throw new NotFoundError("Medya bulunamadı.");
      if (current.archivedAt) return current;

      const usage = await repos.media.usageOf(current.storageName as string);
      if (usage.length > 0) {
        throw new ConflictError(
          `Bu görsel ${usage.length} yerde kullanılıyor; önce oralardan kaldırın, sonra arşivleyin.`
        );
      }
      const archived = await repos.media.archive(mediaId, actorId);
      await repos.audit.record({ actorId, action: "media.archived", resourceType: "media", resourceId: mediaId, context });
      return archived;
    });
  }
}
