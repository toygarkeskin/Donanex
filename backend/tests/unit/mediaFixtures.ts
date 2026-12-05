"use strict";

/** Yalnızca IHDR taşıyan en küçük "PNG": imza + ölçü, doğrulayıcının baktığı her şey. */
export function pngOf(width: number, height: number, pad = 0): Buffer {
  const header = Buffer.alloc(33);
  Buffer.from([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a]).copy(header, 0);
  header.writeUInt32BE(13, 8);
  header.write("IHDR", 12, "ascii");
  header.writeUInt32BE(width, 16);
  header.writeUInt32BE(height, 20);
  return Buffer.concat([header, Buffer.alloc(pad, 7)]);
}
