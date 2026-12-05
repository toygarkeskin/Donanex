"use strict";

import { Command, type Handler } from "../../shared/cqrs/Message";
import type { UseCaseContext } from "../../shared/authorize";
import type { Row, UnitOfWork } from "../../shared/contracts";
import { NotFoundError, ValidationError, ConflictError } from "../../../domain/shared/errors";
import { isUuid } from "../../../domain/shared/guards";
import { normalizeAlt, normalizeRights, normalizeSource, normalizeTags } from "../../../domain/media/MediaMeta";
import { assertMediaCan, normalizeScope } from "../scope";

/**
 * Alt metin, etiket ve kullanım hakkı/kaynak bilgisini günceller.
 * Gönderilmeyen alan olduğu gibi kalır. Arşivlenmiş medya düzenlenmez.
 */
export class UpdateMediaMetaCommand extends Command {
  readonly storeId: string | null;
  readonly mediaId: string;
  readonly data: Record<string, unknown>;

  constructor(input?: { storeId?: string | null; mediaId?: string; data?: Record<string, unknown> }) {
    super();
    this.storeId = (input?.storeId ?? null) as string | null;
    this.mediaId = input?.mediaId as string;
    this.data = input?.data ?? {};
  }
}

export class UpdateMediaMetaHandler implements Handler<UpdateMediaMetaCommand, Row, UseCaseContext> {
  private readonly unitOfWork: UnitOfWork;

  constructor({ unitOfWork }: { unitOfWork: UnitOfWork }) {
    this.unitOfWork = unitOfWork;
  }

  async handle({ storeId: rawStore, mediaId, data }: UpdateMediaMetaCommand, context: UseCaseContext = {}): Promise<Row> {
    const storeId = normalizeScope(rawStore);
    assertMediaCan(context, "media:update", storeId);
    if (!isUuid(mediaId)) throw new ValidationError("Medya numarası geçersiz.");
    if (typeof data !== "object" || data === null) throw new ValidationError("Gövde geçersiz.");

    return this.unitOfWork.run(async (repos) => {
      const current = await repos.media.findInScope(mediaId, storeId);
      if (!current) throw new NotFoundError("Medya bulunamadı.");
      if (current.archivedAt) throw new ConflictError("Arşivlenmiş medya düzenlenemez.");

      return repos.media.updateMeta(mediaId, {
        altText: "altText" in data ? normalizeAlt(data.altText) : (current.altText as string),
        tags: "tags" in data ? normalizeTags(data.tags) : (current.tags as string[]),
        source: "source" in data ? normalizeSource(data.source) : (current.source as string),
        rightsStatus: "rightsStatus" in data ? normalizeRights(data.rightsStatus) : (current.rightsStatus as string)
      });
    });
  }
}
