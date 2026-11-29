#!/usr/bin/env node
"use strict";

/**
 * Şifreli bir yedek dosyasını (.enc) çözüp yanına yazar (".enc" olmadan).
 * Görsel yedeğini tar ile açmadan önce gerekir.
 *
 *   node scripts/yedek-coz.js yedekler/donanex-....-gorseller.tar.gz.enc
 */
const fs = require("node:fs");
const { anahtarAl, coz, sifreliMi } = require("./yedek-sifre");

const dosya = process.argv[2];
if (!dosya || !dosya.endsWith(".enc") || !fs.existsSync(dosya)) {
  console.error("Kullanım: node scripts/yedek-coz.js <yedek>.enc");
  process.exit(1);
}
const veri = fs.readFileSync(dosya);
if (!sifreliMi(veri)) {
  console.error("Bu dosya Donanex şifreli yedeği değil.");
  process.exit(1);
}
const hedef = dosya.slice(0, -4);
fs.writeFileSync(hedef, coz(veri, anahtarAl().anahtar), { mode: 0o600 });
console.log(`Çözüldü: ${hedef}`);
