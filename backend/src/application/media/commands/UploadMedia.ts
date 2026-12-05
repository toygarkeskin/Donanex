"use strict";

import { Command, type Handler } from "../../shared/cqrs/Message";
import { type UseCaseContext } from "../../shared/authorize";
import type { FileStorage, IdGenerator, Row, UnitOfWork } from "../../shared/contracts";
import { inspectImage, safeDisplayName, MEDIA_MAX_BYTES } from "../../../domain/media/Image";
import { normalizeAlt, normalizeRights, normalizeSource, normalizeTags } from "../../../domain/media/MediaMeta";
import { actorOf, assertMediaCan, normalizeScope } from "../scope";

/**
 * Medya kütüphanesine görsel yükler.
 *
 * Sıra bilinçli: önce yetki, sonra baytların doğrulanması (tür, imza, ölçü),
 * sonra diske yazma, en son kayıt. Kayıt yazılamazsa az önce yazılan dosya
 * silinir; zaten yeni adla yazıldığı için yayındaki hiçbir görsele dokunulmaz.
 *
 * Aynı kapsamda aynı içerik ikinci kez yüklenirse yeni kayıt açılmaz:
 * mevcut kayıt `duplicate: true` ile döner.
 */
export class UploadMediaCommand extends Command {
  readonly storeId: string | null;
  readonly content: Buffer;
  readonly fileName: string;
  readonly altText: unknown;
  readonly tags: unknown;
  readonly source: unknown;
  readonly rightsStatus: unknown;

  constructor(input?: {
    storeId?: string | null;
    content?: Buffer;
    fileName?: string;
    altText?: unknown;
    tags?: unknown;
    source?: unknown;
    rightsStatus?: unknown;
  }) {
    super();
    this.storeId = (input?.storeId ?? null) as string | null;
    this.content = input?.content as Buffer;
    this.fileName = input?.fileName as string;
    this.altText = input?.altText;
    this.tags = input?.tags;
    this.source = input?.source;
    this.rightsStatus = input?.rightsStatus;
  }
}

export interface UploadedMedia {
  readonly media: Row;
  readonly duplicate: boolean;
}

export class UploadMediaHandler implements Handler<UploadMediaCommand, UploadedMedia, UseCaseContext> {
  private readonly unitOfWork: UnitOfWork;
  private readonly fileStorage: FileStorage;
  private readonly ids: IdGenerator;

  constructor({ unitOfWork, fileStorage, ids }: { unitOfWork: UnitOfWork; fileStorage: FileStorage; ids: IdGenerator }) {
    this.unitOfWork = unitOfWork;
    this.fileStorage = fileStorage;
    this.ids = ids;
  }

  async handle(command: UploadMediaCommand, context: UseCaseContext = {}): Promise<UploadedMedia> {
    const storeId = normalizeScope(command.storeId);
    assertMediaCan(context, "media:upload", storeId);
    const actorId = actorOf(context);

    const altText = normalizeAlt(command.altText);
    const tags = normalizeTags(command.tags);
    const source = normalizeSource(command.source);
    const rightsStatus = normalizeRights(command.rightsStatus);
    const image = inspectImage(command.content, MEDIA_MAX_BYTES);

    const saved = await this.fileStorage.save(command.content, { maxBytes: MEDIA_MAX_BYTES });

    try {
      const result = await this.unitOfWork.run((repos) =>
        repos.media.create({
          id: this.ids.uuid(),
          storeId,
          storageName: saved.fileName,
          originalName: safeDisplayName(command.fileName),
          mimeType: image.mime,
          sizeBytes: image.size,
          width: image.width,
          height: image.height,
          sha256: saved.sha256,
          altText,
          tags,
          source,
          rightsStatus,
          uploadedBy: actorId
        })
      );
      if (!result.created) await this.fileStorage.remove(saved.fileName); // çift yükleme: yeni kopya gereksiz
      return { media: result.row, duplicate: !result.created };
    } catch (error) {
      await this.fileStorage.remove(saved.fileName); // yarım kalan dosya sahipsiz kalmasın
      throw error;
    }
  }
}
