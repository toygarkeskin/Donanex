"use strict";

import test from "node:test";
import assert from "node:assert/strict";

import { inspectImage, safeDisplayName, MEDIA_MAX_BYTES } from "../../src/domain/media/Image";
import { normalizeAlt, normalizeRights, normalizeTags, isPublishable } from "../../src/domain/media/MediaMeta";
import { pngOf } from "./mediaFixtures";
import { ValidationError } from "../../src/domain/shared/errors";

function jpegOf(width: number, height: number): Buffer {
  // SOI + APP0(2 bayt yük) + SOF0
  const sof = Buffer.from([0xff, 0xc0, 0x00, 0x11, 0x08, height >> 8, height & 255, width >> 8, width & 255, 3, 1, 0x22, 0, 2, 0x11, 1, 3, 0x11, 1]);
  return Buffer.concat([Buffer.from([0xff, 0xd8, 0xff, 0xe0, 0x00, 0x04, 0x00, 0x00]), sof, Buffer.alloc(8)]);
}

function webpOf(width: number, height: number): Buffer {
  const b = Buffer.alloc(30);
  b.write("RIFF", 0, "ascii");
  b.writeUInt32LE(22, 4);
  b.write("WEBPVP8X", 8, "ascii");
  b.writeUInt32LE(10, 16);
  b.writeUIntLE(width - 1, 24, 3);
  b.writeUIntLE(height - 1, 27, 3);
  return b;
}

test("PNG, JPEG ve WebP imzadan tanınır, ölçüler başlıktan okunur", () => {
  assert.deepEqual(
    (({ mime, width, height }) => ({ mime, width, height }))(inspectImage(pngOf(800, 600))),
    { mime: "image/png", width: 800, height: 600 }
  );
  assert.deepEqual(
    (({ mime, width, height }) => ({ mime, width, height }))(inspectImage(jpegOf(1200, 400))),
    { mime: "image/jpeg", width: 1200, height: 400 }
  );
  assert.deepEqual(
    (({ mime, width, height }) => ({ mime, width, height }))(inspectImage(webpOf(640, 480))),
    { mime: "image/webp", width: 640, height: 480 }
  );
});

test("SVG, HTML ve düz metin imza olmadığı için reddedilir", () => {
  for (const sahte of [
    Buffer.from('<svg xmlns="http://www.w3.org/2000/svg"><script>alert(1)</script></svg>'),
    Buffer.from("<html><script>1</script></html>"),
    Buffer.from("GIF89a" + "x".repeat(40)),
    Buffer.from("PK\u0003\u0004" + "x".repeat(40))
  ]) {
    assert.throws(() => inspectImage(sahte), ValidationError);
  }
});

test("imza PNG ama içerik kesik ya da ölçüsü bozuksa reddedilir", () => {
  const kesik = pngOf(100, 100).subarray(0, 20);
  assert.throws(() => inspectImage(kesik), ValidationError);
  assert.throws(() => inspectImage(pngOf(0, 100)), ValidationError);
});

test("boyut ve ölçü sınırları", () => {
  assert.throws(() => inspectImage(pngOf(100, 100, MEDIA_MAX_BYTES)), /en fazla 5 MB/);
  assert.throws(() => inspectImage(pngOf(8, 8)), /en az/);
  assert.throws(() => inspectImage(pngOf(7000, 100)), /çok büyük/);
  // Her kenar sınır içinde ama toplam piksel sıkıştırma bombası boyutunda.
  assert.throws(() => inspectImage(pngOf(5999, 5999)), /çok büyük/);
  assert.throws(() => inspectImage(Buffer.alloc(0)), /boş/);
  assert.doesNotThrow(() => inspectImage(pngOf(1200, 600)));
});

test("görünen dosya adı yol ve kontrol karakterlerinden temizlenir", () => {
  assert.equal(safeDisplayName("../../etc/passwd"), "passwd");
  assert.equal(safeDisplayName("C:\\Users\\x\\logo<1>.png"), "logo1.png");
  assert.equal(safeDisplayName("  \u0000\u0007  "), "gorsel");
  assert.equal(safeDisplayName(undefined), "gorsel");
  assert.equal(safeDisplayName("a".repeat(500)).length, 120);
});

test("etiket, alt metin ve kullanım hakkı normalleşir; bilinmeyen kaynak yayınlanamaz", () => {
  assert.deepEqual(normalizeTags(" Logo , BANNER,logo,"), ["logo", "banner"]);
  assert.throws(() => normalizeTags(Array.from({ length: 11 }, (_, i) => `e${i}`)), ValidationError);
  assert.throws(() => normalizeTags(["x".repeat(31)]), ValidationError);
  assert.throws(() => normalizeAlt("a".repeat(251)), ValidationError);
  assert.equal(normalizeRights(undefined), "unknown");
  assert.throws(() => normalizeRights("serbest"), ValidationError);

  assert.equal(isPublishable("unknown", "Tedarikçi"), false);
  assert.equal(isPublishable("owned", ""), false);
  assert.equal(isPublishable("licensed", "Stok sağlayıcı #1"), true);
});
