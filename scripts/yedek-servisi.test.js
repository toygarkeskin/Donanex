"use strict";

/**
 * Yedek servisinin bekleme kuralı.
 *   node --test scripts/yedek-servisi.test.js
 *
 * pg_dump, psql ve saat sahte; yazılan yedek gerçek (geçici klasörde) ve geri açılıp okunuyor.
 */
const test = require("node:test");
const assert = require("node:assert/strict");
const childProcess = require("node:child_process");
const crypto = require("node:crypto");
const fs = require("node:fs");
const os = require("node:os");
const path = require("node:path");
const zlib = require("node:zlib");
const { coz } = require("./yedek-sifre");

const DAKIKA = 60 * 1000;
const HAZIR_DEGIL = { status: 1, stderr: Buffer.from("FATAL: the database system is starting up") };
const DOKUM = { status: 0, stdout: Buffer.from("-- veritabanı dökümü") };

/** `sonucVer(n)`: n. denemede pg_dump'ın döndüreceği sonuç (ilk deneme 1). */
function servis(t, sonucVer) {
  const hedef = fs.mkdtempSync(path.join(os.tmpdir(), "donanex-yedek-"));
  const anahtar = crypto.randomBytes(32);
  const ayarlar = {
    YEDEK_HEDEF: hedef,
    YEDEK_GORSELLER: path.join(hedef, "yok"),
    YEDEK_ANAHTARI: anahtar.toString("base64"),
    YEDEK_ARALIK_SAAT: "24",
    YEDEK_SAKLA: "7"
  };
  const onceki = Object.fromEntries(Object.keys(ayarlar).map((ad) => [ad, process.env[ad]]));
  Object.assign(process.env, ayarlar);
  t.after(() => {
    for (const [ad, deger] of Object.entries(onceki)) {
      if (deger === undefined) delete process.env[ad];
      else process.env[ad] = deger;
    }
    fs.rmSync(hedef, { recursive: true, force: true });
  });

  let deneme = 0;
  // psql sonucu job_runs tablosuna yazar: yazılan hata (başarıda boş) burada toplanır.
  const durumlar = [];
  t.mock.method(childProcess, "spawnSync", (komut, args) => {
    if (komut !== "psql") return sonucVer(++deneme);
    durumlar.push(args.find((a) => a.startsWith("hata=")).slice(5));
    return { status: 0 };
  });
  t.mock.method(console, "log", () => {});
  t.mock.timers.enable({ apis: ["setTimeout"] });

  // Ayarlar ve hata sayacı dosya yüklenirken kuruluyor: her test temiz bir kopya alır.
  delete require.cache[require.resolve("./yedek-servisi")];
  const { dongu } = require("./yedek-servisi");
  return {
    dongu,
    denemeSayisi: () => deneme,
    durumlar,
    yedekler: () => fs.readdirSync(hedef).filter((ad) => ad.endsWith(".sql.gz.enc")),
    oku: (ad) => zlib.gunzipSync(coz(fs.readFileSync(path.join(hedef, ad)), anahtar))
  };
}

test("veritabanı daha açılırken düşen ilk yedek bir dakika sonra yeniden denenir ve alınır", (t) => {
  const s = servis(t, (n) => (n === 1 ? HAZIR_DEGIL : DOKUM));

  s.dongu();
  assert.equal(s.denemeSayisi(), 1);
  assert.deepEqual(s.yedekler(), []);

  t.mock.timers.tick(DAKIKA - 1);
  assert.equal(s.denemeSayisi(), 1);
  t.mock.timers.tick(1);
  assert.equal(s.denemeSayisi(), 2);
  assert.equal(s.yedekler().length, 1);
  assert.deepEqual(s.oku(s.yedekler()[0]), DOKUM.stdout);
  assert.equal(s.durumlar.length, 2);
  assert.match(s.durumlar[0], /pg_dump/);
  assert.equal(s.durumlar[1], "", "başarı hatasız yazılır");

  // Alınan yedekten sonra günlük düzene dönülür.
  t.mock.timers.tick(24 * 60 * DAKIKA - 1);
  assert.equal(s.denemeSayisi(), 2);
  t.mock.timers.tick(1);
  assert.equal(s.denemeSayisi(), 3);
});

test("hata sürerse aralık uzar ve saatte birde kalır; başarı sayacı sıfırlar", (t) => {
  const s = servis(t, (n) => (n === 7 ? DOKUM : HAZIR_DEGIL));

  s.dongu();
  for (const [sira, dakika] of [1, 2, 5, 15, 60, 60].entries()) {
    t.mock.timers.tick(dakika * DAKIKA - 1);
    assert.equal(s.denemeSayisi(), sira + 1, `${dakika} dakika dolmadan denenmez`);
    t.mock.timers.tick(1);
    assert.equal(s.denemeSayisi(), sira + 2, `${dakika} dakika sonra denenir`);
  }

  // 7. deneme başarılı; ertesi günkü 8. deneme düşerse bekleme baştan başlar.
  t.mock.timers.tick(24 * 60 * DAKIKA);
  assert.equal(s.denemeSayisi(), 8);
  t.mock.timers.tick(DAKIKA);
  assert.equal(s.denemeSayisi(), 9);
});
