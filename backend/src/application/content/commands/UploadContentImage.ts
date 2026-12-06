"use strict";

import { Command, type Handler } from "../../shared/cqrs/Message";
import { assertCan, type UseCaseContext } from "../../shared/authorize";
import type { FileStorage, ImageOptimizer } from "../../shared/contracts";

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
  private readonly imageOptimizer: ImageOptimizer;

  constructor({ fileStorage, imageOptimizer }: { fileStorage: FileStorage; imageOptimizer: ImageOptimizer }) {
    this.fileStorage = fileStorage;
    this.imageOptimizer = imageOptimizer;
  }

  async handle({ content }: UploadContentImageCommand, context: UseCaseContext = {}): Promise<UploadedContentImage> {
    assertCan(context, "content:manage");
    // Tür ve boyut baytlardan doğrulanır, sonra hafifletilmiş WebP kaydedilir; ham dosya diske yazılmaz.
    const { fileName, contentType, size } = await this.fileStorage.save(await this.imageOptimizer.optimize(content));
    return { imageUrl: `/yuklenen/${fileName}`, contentType, size };
  }
}
