"use strict";

import { Query, type Handler } from "../../shared/cqrs/Message";
import type { UseCaseContext } from "../../shared/authorize";
import type { MediaReadModel, Row } from "../../shared/contracts";
import { NotFoundError, ValidationError } from "../../../domain/shared/errors";
import { isUuid } from "../../../domain/shared/guards";
import { assertMediaCan, normalizeScope } from "../scope";

/** Medyanın kullanım yerleri (hangi ürün/marka/mağaza bu görseli gösteriyor). */
export class GetMediaUsageQuery extends Query {
  readonly storeId: string | null;
  readonly mediaId: string;

  constructor(input?: { storeId?: string | null; mediaId?: string }) {
    super();
    this.storeId = (input?.storeId ?? null) as string | null;
    this.mediaId = input?.mediaId as string;
  }
}

export interface MediaUsage {
  readonly media: Row;
  readonly usage: Row[];
}

export class GetMediaUsageHandler implements Handler<GetMediaUsageQuery, MediaUsage, UseCaseContext> {
  private readonly readModel: MediaReadModel;

  constructor({ mediaReadModel }: { mediaReadModel: MediaReadModel }) {
    this.readModel = mediaReadModel;
  }

  async handle({ storeId: rawStore, mediaId }: GetMediaUsageQuery, context: UseCaseContext = {}): Promise<MediaUsage> {
    const storeId = normalizeScope(rawStore);
    assertMediaCan(context, "media:read", storeId);
    if (!isUuid(mediaId)) throw new ValidationError("Medya numarası geçersiz.");
    const media = await this.readModel.get(mediaId, storeId);
    if (!media) throw new NotFoundError("Medya bulunamadı.");
    const usage = await this.readModel.usageOf(media.storageName as string);
    return { media, usage };
  }
}
