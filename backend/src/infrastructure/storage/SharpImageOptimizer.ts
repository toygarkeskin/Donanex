"use strict";

import sharp from "sharp";

import { ValidationError } from "../../domain/shared/errors";
import type { ImageOptimizer } from "../../application/shared/contracts";
import { MAX_BYTES, TURLER } from "./LocalFileStorage";

/** Vitrin görseli için en geniş kenar: daha büyüğü küçültülür, küçüğü büyütülmez. */
export const AZAMI_GENISLIK = 1920;
/** Çözülecek en çok piksel: küçük dosyada devasa çözünürlük (decompression bomb) bellek tüketemesin. */
const AZAMI_PIKSEL = 40_000_000;

/**
 * Yönetim panelinden yüklenen vitrin görselini WebP'ye çevirir.
 *
 * - EXIF yön bilgisi uygulanır, sonra tüm üst veri (konum, cihaz, yazar) atılır:
 *   `sharp` çıktıya üst veriyi varsayılan olarak taşımaz.
 * - Saydam PNG saydam WebP olur.
 * - Çözülemeyen ya da sınırı aşan dosya reddedilir; yayındaki görsel değişmez.
 */
export class SharpImageOptimizer implements ImageOptimizer {
  async optimize(content: Buffer): Promise<Buffer> {
    if (!Buffer.isBuffer(content) || content.length === 0) throw new ValidationError("Dosya boş.");
    if (content.length > MAX_BYTES) throw new ValidationError(`Görsel en fazla ${Math.floor(MAX_BYTES / (1024 * 1024))} MB olabilir.`);
    // libvips yalnız PNG/JPEG/WebP görür: SVG, GIF, TIFF gibi türler çözücüye hiç verilmez.
    if (!TURLER.some((tur) => tur.esle(content))) throw new ValidationError("Yalnızca PNG, JPEG ve WebP görseller yüklenebilir.");
    try {
      return await sharp(content, { limitInputPixels: AZAMI_PIKSEL, failOn: "error" })
        .rotate()
        .resize({ width: AZAMI_GENISLIK, height: AZAMI_GENISLIK, fit: "inside", withoutEnlargement: true })
        .webp({ quality: 82 })
        .toBuffer();
    } catch {
      throw new ValidationError("Görsel okunamadı ya da çok büyük (en çok 40 megapiksel).");
    }
  }
}
