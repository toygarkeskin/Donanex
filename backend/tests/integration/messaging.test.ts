"use strict";

/*
 * Gerçek RabbitMQ ve PostgreSQL ile mesajlaşma dayanıklılığı.
 * TEST_RABBIT_URL tanımlı değilse atlanır (docker-compose.test.yml tanımlar).
 */
import test from "node:test";
import assert from "node:assert/strict";
import crypto from "node:crypto";

import { readFileSync } from "node:fs";
import path from "node:path";

import { SENSITIVE_PAYLOAD_KEYS } from "../../src/domain/shared/DomainEvent";
import { RabbitMqBroker } from "../../src/infrastructure/messaging/RabbitMqBroker";
import { RabbitMqQueueMonitor } from "../../src/infrastructure/messaging/RabbitMqQueueMonitor";
import { OutboxRelay } from "../../src/infrastructure/messaging/OutboxRelay";
import { createPool, waitForDatabase } from "../../src/infrastructure/persistence/postgres/pool";
import { runMigrations } from "../../src/infrastructure/persistence/postgres/migrate";
import { PgUnitOfWork } from "../../src/infrastructure/persistence/postgres/PgUnitOfWork";
import { FieldCipher } from "../../src/infrastructure/security/FieldCipher";

const url = process.env.TEST_RABBIT_URL || "";
const opts = { skip: url && process.env.TEST_DB_HOST ? false : "TEST_RABBIT_URL ya da TEST_DB_HOST tanımlı değil", timeout: 60_000 };
const sessiz = { debug() {}, info() {}, warn() {}, error() {} };

const bekle = async (kosul: () => boolean, ms = 15_000) => {
  const son = Date.now() + ms;
  while (!kosul() && Date.now() < son) await new Promise((r) => setTimeout(r, 50));
  return kosul();
};
const kuyrukAdi = () => `test.${crypto.randomUUID()}`;

test("bağlantı kopup yeniden kurulunca tüketici aboneliği de geri gelir", opts, async () => {
  const broker = new RabbitMqBroker(url, sessiz, { reconnectMs: 100 });
  const gelen: unknown[] = [];
  const konu = `t${Date.now()}`;
  try {
    await broker.subscribe(kuyrukAdi(), [`${konu}.*`], async ({ payload }) => void gelen.push(payload));
    await broker.publish(`${konu}.bir`, { n: 1 });
    assert.ok(await bekle(() => gelen.length === 1));

    // Sunucu tarafındaki kopmayla aynı olay: kasıtlı kapanış işareti konmadan bağlantı kapanır.
    await (broker as unknown as { connection: { close(): Promise<void> } }).connection.close();
    await new Promise((r) => setTimeout(r, 1000));

    await broker.publish(`${konu}.iki`, { n: 2 });
    // Sayı değil içerik aranır: onayı yolda kalan ilk mesaj yeniden teslim edilebilir (en-az-bir-kez).
    const ikinciGeldi = () => gelen.some((p) => (p as { n: number }).n === 2);
    assert.ok(await bekle(ikinciGeldi), "yeniden bağlanınca mesaj tüketilmeli");
  } finally {
    await broker.close();
  }
});

test("geçici tüketici hatası gecikmeli yeniden denenir; kalıcı hata ölü mektup kuyruğuna gider", opts, async () => {
  const broker = new RabbitMqBroker(url, sessiz, { retryDelayMs: 100, maxRetries: 2 });
  const konu = `t${Date.now()}`;
  const gecici = kuyrukAdi();
  const kalici = kuyrukAdi();
  let geciciSayisi = 0;
  let kaliciSayisi = 0;
  const olu: string[] = [];
  try {
    await broker.subscribe(gecici, [`${konu}.gecici`], async ({ type }) => {
      assert.equal(type, `${konu}.gecici`, "yeniden denemede olay türü korunur");
      if (++geciciSayisi < 3) throw new Error("geçici");
    });
    await broker.subscribe(kalici, [`${konu}.kalici`], async () => {
      kaliciSayisi++;
      throw new Error("kalıcı");
    });
    const kanal = await broker.connect();
    await kanal.consume(`${kalici}.failed`, (m) => m && olu.push(m.content.toString()), { noAck: true });

    await broker.publish(`${konu}.gecici`, { n: 1 });
    await broker.publish(`${konu}.kalici`, { n: 2 });

    assert.ok(await bekle(() => geciciSayisi === 3 && olu.length >= 1), `geçici ${geciciSayisi}, ölü ${olu.length}`);
    assert.equal(kaliciSayisi, 3, "ilk deneme + 2 yeniden deneme");
  } finally {
    await broker.close();
  }
});

test("ölü mektup yalnız kendi kuyruğuna düşer (eski ortak bağ kaldırılır) ve yeniden denenebilir", opts, async () => {
  const konu = `t${Date.now()}`;
  const bozuk = kuyrukAdi();
  const saglam = kuyrukAdi();
  let calisiyor = false;
  const islenen: string[] = [];
  const bildirilen: string[] = [];
  const broker = new RabbitMqBroker(url, sessiz, { maxRetries: 0, onDeadLetter: ({ queue, type }) => bildirilen.push(`${queue}|${type}`) });
  const izleyici = new RabbitMqQueueMonitor(url, [{ name: bozuk, label: "Bozuk" }, { name: saglam, label: "Sağlam" }]);
  const sayi = async (ad: string) => (await izleyici.inspect()).find((q) => q.name === ad)!;
  try {
    // Eski sürümün bıraktığı bağ.
    const kanal = await broker.connect();
    await kanal.assertExchange("donanex.events.dlx", "topic", { durable: true });
    for (const k of [bozuk, saglam]) {
      await kanal.assertQueue(`${k}.failed`, { durable: true });
      await kanal.bindQueue(`${k}.failed`, "donanex.events.dlx", "#");
    }
    await broker.subscribe(bozuk, [`${konu}.*`], async ({ type }) => {
      if (!calisiyor) throw new Error("kalıcı");
      islenen.push(type);
    });
    await broker.subscribe(saglam, [`${konu}.*`], async () => {});
    await broker.publish(`${konu}.olay`, { n: 1 });
    assert.ok(await bekle(() => bildirilen.length === 1));
    assert.deepEqual(bildirilen, [`${bozuk}|${konu}.olay`]);
    assert.equal((await sayi(bozuk)).failed, 1);
    assert.equal((await sayi(bozuk)).consumers, 1);
    assert.equal((await sayi(saglam)).failed, 0, "başka kuyruğun hatası buraya düşmez");

    // Sorun sürerken yeniden denemek mesajı kaybetmez.
    assert.equal(await izleyici.requeueFailed(bozuk), 1);
    assert.ok(await bekle(() => bildirilen.length === 2));
    calisiyor = true;
    assert.equal(await izleyici.requeueFailed(bozuk), 1);
    assert.ok(await bekle(() => islenen.length === 1));
    assert.deepEqual(islenen, [`${konu}.olay`], "olay türü korunur");
    assert.equal((await sayi(bozuk)).failed, 0);
    assert.equal(await izleyici.requeueFailed(bozuk), 0);
  } finally {
    const kanal = await broker.connect();
    for (const k of [bozuk, saglam]) for (const ek of ["", ".failed", ".retry"]) await kanal.deleteQueue(k + ek);
    await broker.close();
  }
});

test("kuyruk uzun süre kapalıyken üretilen olay, kuyruk dönünce yine gönderilir", { ...opts, timeout: 180_000 }, async () => {
  const pool = createPool({
    host: process.env.TEST_DB_HOST!,
    port: Number(process.env.TEST_DB_PORT || 5432),
    database: process.env.TEST_DB_NAME!,
    user: process.env.TEST_DB_USER!,
    password: process.env.TEST_DB_PASSWORD!,
    poolSize: 3
  });
  const kapali = new RabbitMqBroker("amqp://127.0.0.1:1", sessiz);
  const acik = new RabbitMqBroker(url, sessiz);
  try {
    await waitForDatabase(pool, { log: () => {} });
    await pool.query("DROP SCHEMA public CASCADE; CREATE SCHEMA public;");
    await runMigrations(pool, () => {});
    const unitOfWork = new PgUnitOfWork(pool, FieldCipher.fromSpec("", "t".repeat(48)));
    await unitOfWork.run(({ outbox }) =>
      outbox.add({ type: "order.test", aggregateType: "order", aggregateId: crypto.randomUUID(), payload: { orderNumber: "DNX-1", email: "a@x.test", resetToken: "gizli" }, occurredAt: new Date() } as never)
    );

    const kesintide = new OutboxRelay({ unitOfWork, broker: kapali, logger: sessiz as never });
    // Eski 10 denemelik sınırın üstü.
    for (let i = 0; i < 12; i++) await kesintide.drainOnce().catch(() => 0);

    const satirlar = async () => (await pool.query("SELECT published_at, attempts, payload FROM outbox_messages ORDER BY id")).rows;
    assert.equal((await satirlar())[0].payload.email, "a@x.test", "bekleyen olayın alanları durur");

    await new OutboxRelay({ unitOfWork, broker: acik, logger: sessiz as never }).drainOnce();
    const rows = await satirlar();
    assert.ok(rows[0].published_at, `olay gönderilmeli (deneme sayısı: ${rows[0].attempts})`);
    assert.deepEqual(rows[0].payload, { orderNumber: "DNX-1" }, "gönderilince kişisel alan ve kod kalmaz");

    // Göç 052: eski gönderilmiş kayıt temizlenir, bekleyen kayıt aynen kalır. Alan listesi kodla aynıdır.
    const dolu = JSON.stringify({ orderNumber: "DNX-2", ...Object.fromEntries(SENSITIVE_PAYLOAD_KEYS.map((k) => [k, "x"])) });
    await pool.query("DELETE FROM outbox_messages");
    await pool.query(
      "INSERT INTO outbox_messages (type, aggregate_type, payload, published_at) VALUES ('t', 'order', $1, NOW()), ('t', 'order', $1, NULL)",
      [dolu]
    );
    const goc = path.join(__dirname, "../../src/infrastructure/persistence/postgres/migrations/052_outbox_scrub.sql");
    await pool.query(readFileSync(goc, "utf8"));
    const [eski, bekleyen] = await satirlar();
    assert.deepEqual(eski.payload, { orderNumber: "DNX-2" });
    assert.deepEqual(bekleyen.payload, JSON.parse(dolu));
  } finally {
    await Promise.allSettled([kapali.close(), acik.close(), pool.end()]);
  }
});
