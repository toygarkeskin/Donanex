#!/usr/bin/env node
"use strict";

/**
 * Otomatik yedek servisi (docker compose'daki "yedek" konteyneri).
 *
 * Açılışta bir yedek alır, sonra her YEDEK_ARALIK_SAAT saatte bir (varsayılan
 * 24) tekrarlar. Biçim elle alınan yedekle (scripts/yedek-al.js) AYNI:
 *   /yedekler/donanex-<damga>.sql.gz.enc            veritabanı (pg_dump, gzip)
 *   /yedekler/donanex-<damga>-gorseller.tar.gz.enc  yüklenen görseller ve ekler
 * Yani "node scripts/yedek-geri-yukle.js --deneme" bunları doğrudan açar.
 *
 * Şifresiz yedek ALINMAZ: anahtar yoksa (bilgisayardaki ~/.donanex/
 * yedek-anahtari bağlanmamış) servis uyarı yazar ve kısa aralıklarla yeniden
 * dener. Anahtar konteynere salt okunur bağlanır.
 */
const { spawnSync } = require("node:child_process");
const fs = require("node:fs");
const path = require("node:path");
const zlib = require("node:zlib");
const { anahtarAl, sifrele } = require("./yedek-sifre");

const HEDEF = process.env.YEDEK_HEDEF || "/yedekler";
const GORSELLER = process.env.YEDEK_GORSELLER || "/data/uploads";
const ARALIK_SAAT = Math.max(1, Number(process.env.YEDEK_ARALIK_SAAT) || 24);
const SAKLA = Math.max(1, Number(process.env.YEDEK_SAKLA) || 7);

const gunluk = (mesaj) => console.log(`${new Date().toISOString()} yedek: ${mesaj}`);
const damga = () => new Date().toISOString().replace(/\..+$/, "").replace(/:/g, "-");

function yedekAl() {
  let anahtar;
  try {
    anahtar = anahtarAl().anahtar;
  } catch (e) {
    gunluk(`ANAHTAR YOK, yedek alınmadı: ${e.message}. Bilgisayarda bir kez "node scripts/yedek-al.js" çalıştırın (anahtarı üretir).`);
    return false;
  }

  fs.mkdirSync(HEDEF, { recursive: true });
  const d = damga();

  // pg_dump: bağlantı bilgisi ortamdan (PGHOST, PGUSER, PGPASSWORD, PGDATABASE).
  const dokum = spawnSync("pg_dump", ["--no-owner"], { maxBuffer: 1024 * 1024 * 1024 });
  if (dokum.status !== 0 || !dokum.stdout?.length) {
    gunluk(`pg_dump başarısız: ${dokum.stderr?.toString().trim() || "boş çıktı"}`);
    return false;
  }
  const sqlYolu = path.join(HEDEF, `donanex-${d}.sql.gz.enc`);
  fs.writeFileSync(sqlYolu, sifrele(zlib.gzipSync(dokum.stdout), anahtar), { mode: 0o600 });

  let gorselNotu = "görseller atlandı (klasör yok)";
  if (fs.existsSync(GORSELLER)) {
    const tar = spawnSync("tar", ["-cz", "-C", path.dirname(GORSELLER), path.basename(GORSELLER)], {
      maxBuffer: 1024 * 1024 * 2048
    });
    if (tar.status === 0 && tar.stdout?.length) {
      fs.writeFileSync(path.join(HEDEF, `donanex-${d}-gorseller.tar.gz.enc`), sifrele(tar.stdout, anahtar), { mode: 0o600 });
      gorselNotu = `görseller ${(tar.stdout.length / 1024 / 1024).toFixed(1)} MB`;
    } else {
      gorselNotu = "görseller yedeklenemedi";
    }
  }

  // Eski yedekler: en yeni SAKLA tanesi kalır (görsel eşleriyle birlikte).
  const sqlYedekleri = fs
    .readdirSync(HEDEF)
    .filter((ad) => /^donanex-.*\.sql\.gz(\.enc)?$/.test(ad))
    .sort()
    .reverse();
  for (const eski of sqlYedekleri.slice(SAKLA)) {
    fs.rmSync(path.join(HEDEF, eski), { force: true });
    for (const ek of ["", ".enc"]) {
      fs.rmSync(path.join(HEDEF, eski.replace(/\.sql\.gz(\.enc)?$/, `-gorseller.tar.gz${ek}`)), { force: true });
    }
  }

  gunluk(`alındı: ${path.basename(sqlYolu)} (${(fs.statSync(sqlYolu).size / 1024).toFixed(0)} KB), ${gorselNotu}; en yeni ${SAKLA} saklanıyor`);
  return true;
}

/*
 * Üst üste başarısız denemelerden sonra beklenecek dakika; sonuncusu yineleniyor.
 *
 * Docker kendiliğinden açılınca konteynerler sıra gözetmeden kalkar (depends_on yalnız
 * "docker compose up" için geçerli): bu servis veritabanından önce uyanır ve ilk deneme düşer.
 * Bir saat beklenirse bilgisayar o arada kapanıp o gün hiç yedek alınmayabiliyordu.
 */
const YENIDEN_DENEME_DK = [1, 2, 5, 15, 60];
let ustUsteHata = 0;

function dongu() {
  let basarili = false;
  try {
    basarili = yedekAl();
  } catch (e) {
    gunluk(`beklenmeyen hata: ${e.message}`);
  }
  // Başarılıysa aralık sonunda, başarısızsa kısa aralıkla tekrar.
  ustUsteHata = basarili ? 0 : ustUsteHata + 1;
  const dakika = basarili ? ARALIK_SAAT * 60 : YENIDEN_DENEME_DK[Math.min(ustUsteHata, YENIDEN_DENEME_DK.length) - 1];
  gunluk(`sonraki deneme ${basarili ? `${ARALIK_SAAT} saat` : `${dakika} dakika`} sonra`);
  setTimeout(dongu, dakika * 60 * 1000);
}

// Testler dosyayı yükleyip döngüyü kendileri çalıştırır; servis yalnız doğrudan başlatılınca açılır.
if (require.main === module) {
  gunluk(`başladı: her ${ARALIK_SAAT} saatte bir, ${SAKLA} yedek saklanır, hedef ${HEDEF}`);
  dongu();
  process.on("SIGTERM", () => process.exit(0));
}

module.exports = { dongu };
