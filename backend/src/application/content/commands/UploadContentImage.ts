"use strict";

import { Command, type Handler } from "../../shared/cqrs/Message";
import { assertCan, type UseCaseContext } from "../../shared/authorize";
import type { FileStorage } from "../../shared/contracts";

/**
 * Yönetim panelinden marka logosu ve banner görseli yükler; adresi döndürür.
 *
 * Yalnızca platform içeriği (content:manage). Tür ve boyut denetimi
 * depolama katmanındadır: dosyanın gerçekte ne olduğuna baytlar karar verir
 * (PNG / JPEG / WebP; SVG bilerek kabul edilmez, 2 MB sınırı). Başarısız
 * yükleme hiçbir kaydı değiştirmez: yayındaki görsel olduğu gibi kalır.
 */
export class UploadContentImageCommand extends Command {
  readonly content: Buffer;
  constructor(input?: { content?: Buffer }) {
    super();
    this.content = input?.content as Buffer;
  }
}

export interface UploadedContentImage {
  readonly imageUrl: string;
  readonly contentType: string;
  readonly size: number;
}

export class UploadContentImageHandler implements Handler<UploadContentImageCommand, UploadedContentImage, UseCaseContext> {
  private readonly fileStorage: FileStorage;

  constructor({ fileStorage }: { fileStorage: FileStorage }) {
    this.fileStorage = fileStorage;
  }

  async handle({ content }: UploadContentImageCommand, context: UseCaseContext = {}): Promise<UploadedContentImage> {
    assertCan(context, "content:manage");
    const { fileName, contentType, size } = await this.fileStorage.save(content);
    return { imageUrl: `/yuklenen/${fileName}`, contentType, size };
  }
}
