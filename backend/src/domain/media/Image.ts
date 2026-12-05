"use strict";

import { ValidationError } from "../shared/errors";

/**
 * Yüklenen görselin baytlardan doğrulanması (saf fonksiyon, G/Ç yok).
 *
 * İstemcinin söylediği tür ya da dosya adı HİÇBİR karara girmez: tür dosya
 * imzasından (magic bytes) okunur, ölçüler de başlıktan okunur. SVG
 * kabul edilmez (içinde script çalışabilir; sanitize edilmeden güvenli değil).
 */
export const MEDIA_MAX_BYTES = 5 * 1024 * 1024; // 5 MB
export const MEDIA_MAX_DIMENSION = 6000; // piksel, en/boy
export const MEDIA_MAX_PIXELS = 24_000_000; // sıkıştırma bombası koruması
export const MEDIA_MIN_DIMENSION = 16;

export type MediaMime = "image/png" | "image/jpeg" | "image/webp";

export interface InspectedImage {
  readonly mime: MediaMime;
  readonly extension: ".png" | ".jpg" | ".webp";
  readonly width: number;
  readonly height: number;
  readonly size: number;
}

const PNG_SIGNATURE = Buffer.from([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a]);

function pngSize(b: Buffer): [number, number] | null {
  // 8 imza + IHDR parçası: uzunluk(4) "IHDR"(4) genişlik(4) yükseklik(4)
  if (b.length < 24 || b.subarray(12, 16).toString("ascii") !== "IHDR") return null;
  return [b.readUInt32BE(16), b.readUInt32BE(20)];
}

function jpegSize(b: Buffer): [number, number] | null {
  let offset = 2;
  while (offset + 9 < b.length) {
    if (b[offset] !== 0xff) return null;
    let marker = b[offset + 1];
    // Dolgu baytları (0xFF 0xFF ...)
    while (marker === 0xff && offset + 2 < b.length) {
      offset += 1;
      marker = b[offset + 1];
    }
    if (marker === 0xd8 || marker === 0x01 || (marker >= 0xd0 && marker <= 0xd7)) {
      offset += 2;
      continue;
    }
    const length = b.readUInt16BE(offset + 2);
    if (length < 2) return null;
    // SOF0..SOF15 (DHT=C4, JPG=C8, DAC=CC hariç): boyutu taşıyan çerçeve
    const isSof = marker >= 0xc0 && marker <= 0xcf && marker !== 0xc4 && marker !== 0xc8 && marker !== 0xcc;
    if (isSof) return [b.readUInt16BE(offset + 7), b.readUInt16BE(offset + 5)];
    offset += 2 + length;
  }
  return null;
}

function webpSize(b: Buffer): [number, number] | null {
  if (b.length < 30) return null;
  const chunk = b.subarray(12, 16).toString("ascii");
  if (chunk === "VP8 ") {
    // Anahtar kare: 3 bayt çerçeve etiketi + 9D 01 2A + 14 bit en/boy
    if (b[23] !== 0x9d || b[24] !== 0x01 || b[25] !== 0x2a) return null;
    return [b.readUInt16LE(26) & 0x3fff, b.readUInt16LE(28) & 0x3fff];
  }
  if (chunk === "VP8L") {
    if (b[20] !== 0x2f) return null;
    const bits = b.readUInt32LE(21);
    return [(bits & 0x3fff) + 1, ((bits >> 14) & 0x3fff) + 1];
  }
  if (chunk === "VP8X") {
    return [b.readUIntLE(24, 3) + 1, b.readUIntLE(27, 3) + 1];
  }
  return null;
}

/** Baytlardan gerçek türü ve ölçüleri çıkarır; geçersizse ValidationError. */
export function inspectImage(content: unknown, maxBytes: number = MEDIA_MAX_BYTES): InspectedImage {
  if (!Buffer.isBuffer(content) || content.length === 0) throw new ValidationError("Dosya boş.");
  if (content.length > maxBytes) {
    throw new ValidationError(`Görsel en fazla ${Math.floor(maxBytes / (1024 * 1024))} MB olabilir.`);
  }

  let mime: MediaMime;
  let extension: InspectedImage["extension"];
  let dims: [number, number] | null;

  if (content.length > 8 && content.subarray(0, 8).equals(PNG_SIGNATURE)) {
    mime = "image/png";
    extension = ".png";
    dims = pngSize(content);
  } else if (content.length > 3 && content[0] === 0xff && content[1] === 0xd8 && content[2] === 0xff) {
    mime = "image/jpeg";
    extension = ".jpg";
    dims = jpegSize(content);
  } else if (
    content.length > 12 &&
    content.subarray(0, 4).toString("ascii") === "RIFF" &&
    content.subarray(8, 12).toString("ascii") === "WEBP"
  ) {
    mime = "image/webp";
    extension = ".webp";
    dims = webpSize(content);
  } else {
    throw new ValidationError("Yalnızca PNG, JPEG ve WebP görseller yüklenebilir.");
  }

  if (!dims || dims[0] <= 0 || dims[1] <= 0) throw new ValidationError("Görselin ölçüleri okunamadı; dosya bozuk.");
  const [width, height] = dims;
  if (width < MEDIA_MIN_DIMENSION || height < MEDIA_MIN_DIMENSION) {
    throw new ValidationError(`Görsel en az ${MEDIA_MIN_DIMENSION}x${MEDIA_MIN_DIMENSION} piksel olmalı.`);
  }
  if (width > MEDIA_MAX_DIMENSION || height > MEDIA_MAX_DIMENSION || width * height > MEDIA_MAX_PIXELS) {
    throw new ValidationError(`Görselin ölçüleri çok büyük (en fazla ${MEDIA_MAX_DIMENSION} piksel kenar).`);
  }

  return { mime, extension, width, height, size: content.length };
}

/**
 * Gösterim için dosya adı: yol parçalarını, kontrol karakterlerini ve uzun
 * adları temizler. Diske yazılan ad bu DEĞİLDİR (o sunucuda üretilir).
 */
export function safeDisplayName(raw: unknown, fallback = "gorsel"): string {
  const text = typeof raw === "string" ? raw : "";
  const last = text.split(/[\\/]/).pop() ?? "";
  const cleaned = last
    // eslint-disable-next-line no-control-regex
    .replace(/[\u0000-\u001f\u007f<>:"|?*]/g, "")
    .replace(/\s+/g, " ")
    .replace(/^\.+/, "")
    .trim()
    .slice(0, 120);
  return cleaned || fallback;
}
