"use strict";

/**
 * Yedekten geri yükleme testi.
 *
 * "Denenmemiş yedek, yedek sayılmaz." Bu test her CI koşusunda üretimdeki
 * yedekle (scripts/yedek-al.js) AYNI biçimi kullanır: düz pg_dump çıktısı,
 * gzip ile sıkıştırılmış. Sonra:
 *
 *   1. yedeği açar ve AYRI bir veritabanına psql ile yükler (hata = test düşer),
 *   2. her tablonun satır sayısını kaynakla karşılaştırır,
 *   3. şemayı (tablolar, kısıtlar, indeksler) birebir karşılaştırır,
 *   4. sayaçların (sipariş, iade numarası) kaldığı yerden devam ettiğini doğrular,
 *   5. uygulamayı geri yüklenen veritabanıyla kurar: katalog okunur, demo
 *      parolasıyla giriş doğrulanır (parola özetleri bozulmamış).
 */

import test from "node:test";
import assert from "node:assert/strict";
import { spawnSync } from "node:child_process";
import zlib from "node:zlib";

import { enabled, skip, startHarness, Client, DEMO_PASSWORD } from "./helpers";
import { createPool } from "../../src/infrastructure/persistence/postgres/pool";
import { InMemoryCache } from "../../src/infrastructure/cache/RedisCache";
import { buildContainer } from "../../src/bootstrap/container";
import { ListProductsQuery } from "../../src/application/catalog";
import { SignInCommand } from "../../src/application/identity";
import type { Row } from "../../src/application/shared/contracts";

const opts = { skip };
const GERI_YUKLEME = "geri_yukleme_denemesi";

type Harness = Awaited<ReturnType<typeof startHarness>>;
let app: Harness;

const pgOrtami = () => ({
  ...process.env,
  PGHOST: process.env.TEST_DB_HOST,
  PGPORT: String(process.env.TEST_DB_PORT || 5432),
  PGUSER: process.env.TEST_DB_USER,
  PGPASSWORD: process.env.TEST_DB_PASSWORD
});

function calistir(komut: string, args: string[], girdi?: Buffer | string) {
  const sonuc = spawnSync(komut, args, { env: pgOrtami(), input: girdi, maxBuffer: 1024 * 1024 * 256 });
  if (sonuc.error) throw sonuc.error;
  if (sonuc.status !== 0) throw new Error(`${komut} başarısız: ${sonuc.stderr?.toString()}`);
  return sonuc.stdout;
}

/**
 * Şemanın YAPISI: sütunlar, kısıtlar, indeksler, diziler, tetikleyiciler.
 *
 * pg_dump metni karşılaştırılmıyor: Postgres geri yüklenen CHECK ifadelerini
 * anlamca aynı ama farklı yazımla gösteriyor (ARRAY[...]::text[] ile
 * ARRAY[(...)::text]); metin karşılaştırması sahte fark üretiyordu.
 */
async function yapi(db: { query: (sql: string) => Promise<{ rows: Row[] }> }): Promise<Row> {
  const sorgu = async (sql: string) => (await db.query(sql)).rows.map((r) => Object.values(r).join("|"));
  return {
    sutunlar: await sorgu(`SELECT table_name, column_name, data_type, is_nullable, COALESCE(character_maximum_length, 0), COALESCE(column_default, '')
      FROM information_schema.columns WHERE table_schema = 'public' ORDER BY 1, 2`),
    kisitlar: await sorgu(`SELECT conrelid::regclass::text, conname, contype FROM pg_constraint
      WHERE connamespace = 'public'::regnamespace ORDER BY 1, 2`),
    // Kısmi indeksin WHERE ifadesi de yeniden yazılıyor; ad, tablo, benzersizlik,
    // sütunlar ve "kısmi mi" karşılaştırılıyor.
    indeksler: await sorgu(`SELECT t.relname, c.relname, ix.indisunique, ix.indisprimary, ix.indpred IS NOT NULL,
        (SELECT string_agg(a.attname, ',' ORDER BY k.ord)
           FROM unnest(ix.indkey) WITH ORDINALITY AS k(attnum, ord)
           JOIN pg_attribute a ON a.attrelid = ix.indrelid AND a.attnum = k.attnum)
      FROM pg_index ix
      JOIN pg_class c ON c.oid = ix.indexrelid
      JOIN pg_class t ON t.oid = ix.indrelid
      WHERE t.relnamespace = 'public'::regnamespace ORDER BY 1, 2`),
    diziler: await sorgu("SELECT sequencename FROM pg_sequences WHERE schemaname = 'public' ORDER BY 1"),
    tetikleyiciler: await sorgu("SELECT tgrelid::regclass::text, tgname FROM pg_trigger WHERE NOT tgisinternal ORDER BY 1, 2")
  };
}

if (enabled) {
  test.before(async () => {
    app = await startHarness();
  });
  test.after(async () => {
    await app?.pool.query(`DROP DATABASE IF EXISTS ${GERI_YUKLEME}`).catch(() => undefined);
    await app?.stop();
  });
}

test("yedek (pg_dump + gzip) ayrı veritabanına eksiksiz geri yüklenir ve uygulama onunla çalışır", opts, async () => {
  // Yedekte boş olmayan sayaçlar ve ilişkili kayıtlar olsun: bir sipariş.
  const misafir = new Client(app.base);
  const urun = (await misafir.get("/api/products?pageSize=60")).data.items.find((u: Row) => u.stock > 1) as Row;
  await misafir.post("/api/cart/items", { productId: urun.id, quantity: 1 });
  const siparis = await misafir.post("/api/orders", {
    contact: { email: "yedek@example.com", fullName: "Yedek Deneme", phone: "0555 000 99 00" },
    shippingAddress: { fullName: "Yedek Deneme", phone: "0555 000 99 00", city: "Ankara", district: "Çankaya", line: "Deneme Sok. 1" }
  });
  assert.equal(siparis.status, 201, JSON.stringify(siparis.data));

  // 1) Üretimdeki biçimle yedek: düz SQL, gzip.
  const kaynak = process.env.TEST_DB_NAME!;
  const yedek = zlib.gzipSync(calistir("pg_dump", ["-d", kaynak]));
  assert.ok(yedek.length > 1000, "yedek boş değil");

  await app.pool.query(`DROP DATABASE IF EXISTS ${GERI_YUKLEME}`);
  await app.pool.query(`CREATE DATABASE ${GERI_YUKLEME}`);
  calistir("psql", ["-v", "ON_ERROR_STOP=1", "-q", "-d", GERI_YUKLEME], zlib.gunzipSync(yedek));

  const geri = createPool({ ...app.config.db, database: GERI_YUKLEME, poolSize: 4 });
  try {
    // 2) Her tablonun satır sayısı aynı.
    const { rows: tablolar } = await app.pool.query(
      "SELECT tablename FROM pg_tables WHERE schemaname = 'public' ORDER BY tablename"
    );
    assert.ok(tablolar.length >= 30, `tablolar: ${tablolar.length}`);
    const farklar: string[] = [];
    for (const { tablename } of tablolar) {
      const a = (await app.pool.query(`SELECT COUNT(*)::int AS n FROM "${tablename}"`)).rows[0].n;
      const b = (await geri.query(`SELECT COUNT(*)::int AS n FROM "${tablename}"`)).rows[0].n;
      if (a !== b) farklar.push(`${tablename}: ${a} ≠ ${b}`);
    }
    assert.deepEqual(farklar, [], "satır sayıları aynı");

    // 3) Şema birebir aynı (tablolar, kısıtlar, indeksler, diziler).
    const kaynakYapi = await yapi(app.pool);
    assert.ok(kaynakYapi.kisitlar.length > 50 && kaynakYapi.indeksler.length > 30, "karşılaştırılacak yapı var");
    assert.deepEqual(await yapi(geri), kaynakYapi, "şema aynı");

    // 4) Sayaçlar kaldığı yerden: yeni sipariş numarası çakışmaz.
    for (const dizi of ["order_number_seq", "return_number_seq", "warranty_number_seq"]) {
      const a = (await app.pool.query(`SELECT last_value::text AS v, is_called FROM ${dizi}`)).rows[0];
      const b = (await geri.query(`SELECT last_value::text AS v, is_called FROM ${dizi}`)).rows[0];
      assert.deepEqual(b, a, `${dizi} korunmuş`);
    }
    const sonNumara = (await geri.query("SELECT MAX(order_number) AS n FROM orders")).rows[0].n;
    assert.equal(sonNumara, siparis.data.orderNumber, "son sipariş yedekte");

    // 5) Uygulama geri yüklenen veritabanıyla kuruluyor ve doğru veriyi okuyor.
    const { queries, commands } = buildContainer(
      { pool: geri, cache: new InMemoryCache(), logger: app.services.logger, config: { ...app.config, db: { ...app.config.db, database: GERI_YUKLEME } } },
      { mailer: app.outbox.mailer }
    );
    const katalogKaynak = await app.queries.ask<Row>(new ListProductsQuery({ pageSize: 5 }));
    const katalogGeri = await queries.ask<Row>(new ListProductsQuery({ pageSize: 5 }));
    assert.equal(katalogGeri.total, katalogKaynak.total, "katalog aynı");
    assert.deepEqual(
      katalogGeri.items.map((u: Row) => u.id),
      katalogKaynak.items.map((u: Row) => u.id)
    );

    // Parola özetleri bozulmadı: demo müşteri doğru parolayla ikinci adıma geçer, yanlışla geçemez.
    const giris = await commands.execute<Row>(new SignInCommand({ email: "musteri@donanex.test", password: DEMO_PASSWORD }));
    assert.equal(giris.verificationRequired, true);
    await assert.rejects(commands.execute(new SignInCommand({ email: "musteri@donanex.test", password: "YanlisParola123" })));
  } finally {
    await geri.end();
    await app.pool.query(`DROP DATABASE IF EXISTS ${GERI_YUKLEME}`);
  }
});
