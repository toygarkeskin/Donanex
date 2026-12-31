"use strict";

/**
 * Gerçek geri yükleme yarıda kalırsa eski veri durmalı.
 *   node --test scripts/yedek-geri-yukle.test.js
 *
 * Betik geçici bir klasöre kopyalanır ve orada açılan tek kullanımlık
 * PostgreSQL'e karşı çalışır; projenin kendi veritabanına dokunmaz. Docker ister.
 */
const test = require("node:test");
const assert = require("node:assert/strict");
const { spawnSync } = require("node:child_process");
const fs = require("node:fs");
const os = require("node:os");
const path = require("node:path");
const zlib = require("node:zlib");
const { dokumuAc, geriYuklemeSql } = require("./yedek-geri-yukle");

const COMPOSE = `services:
  db:
    image: postgres:16-alpine
    environment: {POSTGRES_DB: deneme, POSTGRES_USER: deneme, POSTGRES_PASSWORD: test-only-password}
    tmpfs: [/var/lib/postgresql/data]
    healthcheck:
      test: ["CMD-SHELL", "pg_isready -h 127.0.0.1 -U deneme -d deneme"]
      interval: 1s
      retries: 60
`;

test("bozuk ya da yarım yedek, veritabanına gidilmeden reddedilir", () => {
  const tam = "SELECT 1;\n-- PostgreSQL database dump complete\n";
  assert.equal(dokumuAc(zlib.gzipSync(tam)), tam);
  assert.throws(() => dokumuAc(Buffer.from("gzip değil")), /açılamadı/);
  assert.throws(() => dokumuAc(zlib.gzipSync("x".repeat(5000)).subarray(0, 20)), /açılamadı/);
  assert.throws(() => dokumuAc(zlib.gzipSync("SELECT 1;\n")), /yarıda kesilmiş/);
});

test("geri yükleme ya tamamen olur ya hiç olmaz", { timeout: 180_000 }, (t) => {
  const kok = fs.mkdtempSync(path.join(os.tmpdir(), "donanex-geri-"));
  const env = { ...process.env, COMPOSE_PROJECT_NAME: path.basename(kok).toLowerCase() };
  delete env.COMPOSE_FILE;
  const compose = (args, input) => spawnSync("docker", ["compose", ...args], { cwd: kok, env, input, encoding: "utf8" });
  fs.mkdirSync(path.join(kok, "scripts"));
  fs.mkdirSync(path.join(kok, "yedekler"));
  fs.writeFileSync(path.join(kok, "docker-compose.yml"), COMPOSE);
  for (const ad of ["yedek-geri-yukle.js", "yedek-sifre.js"]) {
    fs.copyFileSync(path.join(__dirname, ad), path.join(kok, "scripts", ad));
  }
  t.after(() => {
    compose(["down", "-v"]);
    fs.rmSync(kok, { recursive: true, force: true });
  });

  const acilis = compose(["up", "-d", "--wait"]);
  assert.equal(acilis.status, 0, acilis.stderr);
  const psql = (sql) => compose(["exec", "-T", "db", "psql", "-v", "ON_ERROR_STOP=1", "-U", "deneme", "-d", "deneme", "-At"], sql);
  const urunler = () => psql("SELECT string_agg(ad, ',' ORDER BY ad) FROM urunler;").stdout.trim();
  const geriYukle = (sql) => {
    fs.writeFileSync(path.join(kok, "yedekler", "y.sql.gz"), zlib.gzipSync(sql));
    return spawnSync(process.execPath, ["scripts/yedek-geri-yukle.js", "yedekler/y.sql.gz", "--onayla"], { cwd: kok, env, encoding: "utf8" });
  };

  assert.equal(psql("CREATE TABLE urunler (ad TEXT); INSERT INTO urunler VALUES ('yedekteki');").status, 0);
  const dokum = compose(["exec", "-T", "db", "pg_dump", "-U", "deneme", "-d", "deneme"]).stdout;
  assert.equal(psql("UPDATE urunler SET ad = 'canli';").status, 0);

  // Yüklemenin sonunda hata: silinen şema geri gelir.
  const hatali = geriYukle(dokum.replace("-- PostgreSQL database dump complete", "SELECT 1/0;\n$&"));
  assert.equal(hatali.status, 1);
  assert.match(hatali.stderr, /geri alındı/);
  assert.equal(urunler(), "canli");

  // Bağlantı yarıda koptu: girdi COMMIT'e ulaşmadan biter.
  psql(geriYuklemeSql(dokum).replace(/COMMIT;\n$/, ""));
  assert.equal(urunler(), "canli");

  // Sağlam yedek tamamen yüklenir.
  const saglam = geriYukle(dokum);
  assert.equal(saglam.status, 0, saglam.stderr);
  assert.equal(urunler(), "yedekteki");
});
