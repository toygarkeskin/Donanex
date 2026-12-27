"use strict";

/*
 * Aralık 2026 denetiminde bulunan eksiklerin uçtan uca testleri: stok üzerine yazma,
 * satın alma onayı, toplu fiyat, favori bildirimi, sistem izleme.
 */
import test from "node:test";
import assert from "node:assert/strict";

import { enabled, skip, startHarness, Client, ADMIN_EMAIL, ADMIN_PASSWORD, DEMO_PASSWORD } from "./helpers";
import { SendFavoriteAlertsCommand } from "../../src/application/catalog";
import { FindOperationsProblemsQuery, RecordOperationsAlertsCommand } from "../../src/application/system";
import { startScheduler } from "../../src/bootstrap/scheduler";
import type { OperationsProblem } from "../../src/domain/system/OperationsHealth";
import type { Row } from "../../src/application/shared/contracts";

const opts = { skip };
let app: Awaited<ReturnType<typeof startHarness>>;
let sahip: Client;
let yonetici: Client;
let storeId: string;

const girisYap = async (email: string, parola: string) => {
  const c = new Client(app.base);
  const r = await c.signIn(email, parola);
  assert.ok(r.ok, r.reason);
  return c;
};

test.before(async () => {
  if (!enabled) return;
  app = await startHarness();
  sahip = await girisYap("teknoloji@donanex.test", DEMO_PASSWORD);
  yonetici = await girisYap(ADMIN_EMAIL, ADMIN_PASSWORD);
  const { rows } = await app.pool.query(
    "SELECT s.id FROM stores s JOIN users u ON u.id = s.owner_user_id WHERE u.email = 'teknoloji@donanex.test'"
  );
  storeId = rows[0].id;
});
test.after(async () => {
  if (app) await app.stop();
});

let sira = 0;
async function urunAc(price = "100.00", stock = 10): Promise<Row> {
  const r = await sahip.post(`/api/stores/${storeId}/products`, {
    name: `Deneme Ürünü ${++sira}`, description: "Deneme", price, stock, imageUrl: "/images/a.png", status: "active"
  });
  assert.equal(r.status, 201, JSON.stringify(r.data));
  return r.data;
}
const satir = async (id: string): Promise<Row> =>
  (await app.pool.query("SELECT price_cents::int AS fiyat, stock AS stok, name FROM products WHERE id = $1", [id])).rows[0];
const govde = (u: Row, ek: Row) => ({
  name: u.name, description: u.description, price: "100.00", stock: 10, imageUrl: u.imageUrl, status: "active", ...ek
});

test("ürün formu açıkken satılan stok, form kaydedilince geri gelmez", opts, async () => {
  const u = await urunAc("100.00", 10);
  const yol = `/api/stores/${storeId}/products/${u.id}`;
  // Form 10 stokla açıldı; bu arada 3 adet satıldı.
  await app.pool.query("UPDATE products SET stock = stock - 3 WHERE id = $1", [u.id]);

  const kayit = await sahip.put(yol, govde(u, { name: "Yeni ad", stock: 10, expectedStock: 10 }));
  assert.equal(kayit.status, 200, JSON.stringify(kayit.data));
  assert.deepEqual(await satir(u.id), { fiyat: 10000, stok: 7, name: "Yeni ad" });

  // Stok da elle değiştirildiyse sessizce ezilmez: güncel sayı söylenir.
  const cakisma = await sahip.put(yol, govde(u, { stock: 25, expectedStock: 10 }));
  assert.equal(cakisma.status, 409, JSON.stringify(cakisma.data));
  assert.match(JSON.stringify(cakisma.data), /"currentStock":7/);
  assert.equal((await satir(u.id)).stok, 7);

  // Güncel sayıyla yeniden denenirse yazılır; alanı göndermeyen eski istemci de çalışır.
  assert.equal((await sahip.put(yol, govde(u, { stock: 25, expectedStock: 7 }))).status, 200);
  assert.equal((await satir(u.id)).stok, 25);
  assert.equal((await sahip.put(yol, govde(u, { stock: 4 }))).status, 200);
  assert.equal((await satir(u.id)).stok, 4);
  assert.equal((await sahip.put(yol, govde(u, { expectedStock: "x" }))).status, 400);
});

test("satın alma: siparişi son düzenleyen kişi onu onaylayamaz", opts, async () => {
  const u = await urunAc();
  const yol = `/api/stores/${storeId}`;
  const ted = (await sahip.post(`${yol}/suppliers`, { name: "Onay Tedarikçi" })).data;
  const kalem = (quantity: number) => ({ supplierId: ted.id, items: [{ productId: u.id, quantity, unitCost: "10" }] });
  const po = (await sahip.post(`${yol}/purchase-orders`, kalem(1))).data;

  // Yönetici miktarı büyütüp kendi değişikliğini onaylamaya çalışır.
  assert.equal((await yonetici.put(`${yol}/purchase-orders/${po.id}`, kalem(1000))).status, 200);
  assert.equal((await yonetici.post(`${yol}/purchase-orders/${po.id}/approve`)).status, 403);

  // Oluşturan yeniden düzenlerse başka yetkili onaylayabilir.
  assert.equal((await sahip.put(`${yol}/purchase-orders/${po.id}`, kalem(2))).status, 200);
  assert.equal((await yonetici.post(`${yol}/purchase-orders/${po.id}/approve`)).status, 200);
});

test("satın alma: kısmen gelen sipariş, kalan beklenmeden kapatılır", opts, async () => {
  const u = await urunAc("100.00", 0);
  const yol = `/api/stores/${storeId}`;
  const ted = (await sahip.post(`${yol}/suppliers`, { name: "Eksik Tedarikçi" })).data;
  const po = (await sahip.post(`${yol}/purchase-orders`, { supplierId: ted.id, items: [{ productId: u.id, quantity: 5, unitCost: "10" }] })).data;
  const durum = (status: string) => sahip.post(`${yol}/purchase-orders/${po.id}/status`, { status });
  assert.equal((await durum("ordered")).status, 200);
  assert.equal((await durum("received")).status, 409, "hiç mal gelmeden kapatılamaz");

  const kabul = await sahip.post(`${yol}/goods-receipts`, { supplierId: ted.id, purchaseOrderId: po.id, items: [{ productId: u.id, quantity: 2, unitCost: "10" }] });
  assert.equal(kabul.status, 201, JSON.stringify(kabul.data));
  assert.equal((await durum("received")).status, 200);
  assert.equal((await satir(u.id)).stok, 2, "kapatmak stoğa dokunmaz");
  const denetim = await app.pool.query("SELECT metadata FROM audit_log WHERE action = 'purchase_order.received' AND resource_id = $1", [po.id]);
  assert.equal(denetim.rows[0].metadata.missingUnits, 3);
});

test("toplu fiyat: hepsi ya da hiçbiri, başka mağazanın ürünü değişmez, geçmişe kim yazılır", opts, async () => {
  const a = await urunAc("100.00");
  const b = await urunAc("19.99");
  const yol = `/api/stores/${storeId}/products/bulk-price`;
  const r = await sahip.post(yol, { productIds: [a.id, b.id, a.id], percent: "-12,5" });
  assert.equal(r.status, 200, JSON.stringify(r.data));
  assert.equal(r.data.count, 2);
  assert.equal((await satir(a.id)).fiyat, 8750);
  assert.equal((await satir(b.id)).fiyat, 1749, "1749,125 kuruş yuvarlanır");
  assert.equal((await satir(a.id)).stok, 10, "stok değişmez");
  const gecmis = await app.pool.query(
    "SELECT old_price_cents::int AS eski, new_price_cents::int AS yeni, actor_user_id AS kim FROM product_price_history WHERE product_id = $1 ORDER BY id DESC LIMIT 1", [a.id]
  );
  assert.equal(gecmis.rows[0].eski, 10000);
  assert.equal(gecmis.rows[0].yeni, 8750);
  assert.ok(gecmis.rows[0].kim);

  // Listede başka mağazanın ürünü varsa kendi ürünü de değişmez.
  const yabanci = (await app.pool.query("SELECT id, price_cents::int AS fiyat FROM products WHERE store_id <> $1 LIMIT 1", [storeId])).rows[0];
  assert.equal((await sahip.post(yol, { productIds: [a.id, yabanci.id], percent: 10 })).status, 404);
  assert.equal((await satir(a.id)).fiyat, 8750);
  assert.equal((await satir(yabanci.id)).fiyat, yabanci.fiyat);

  for (const percent of [0, "abc", -95, 201, "1.234", null]) {
    assert.equal((await sahip.post(yol, { productIds: [a.id], percent })).status, 400, String(percent));
  }
  assert.equal((await sahip.post(yol, { productIds: [], percent: 5 })).status, 400);
  assert.equal((await new Client(app.base).post(yol, { productIds: [a.id], percent: 5 })).status, 401);
  const digerSahip = await girisYap("oyuncu@donanex.test", DEMO_PASSWORD);
  assert.equal((await digerSahip.post(yol, { productIds: [a.id], percent: 5 })).status, 403);
});

test("favori bildirimi: gerçek indirimde bir kez; yükselt-indir oyunu ve küçük oynama bildirim üretmez", opts, async () => {
  const musteri = await girisYap("musteri@donanex.test", DEMO_PASSWORD);
  const u = await urunAc("100.00", 5);
  assert.ok([200, 201].includes((await musteri.post("/api/me/favorites", { productId: u.id })).status) || (await musteri.put(`/api/me/favorites/${u.id}`)).status < 300);
  const kim = (await app.pool.query("SELECT user_id FROM favorites WHERE product_id = $1", [u.id])).rows[0].user_id;
  const fiyat = (kurus: number) => app.pool.query("UPDATE products SET price_cents = $2 WHERE id = $1", [u.id, kurus]);
  const calistir = () => app.commands.execute<{ users: number; products: number }>(new SendFavoriteAlertsCommand());
  const beklemeyiGec = () => app.pool.query("UPDATE favorites SET last_alert_at = NOW() - INTERVAL '25 hours' WHERE product_id = $1", [u.id]);

  await calistir(); // demo favorileri varsa temizlensin
  assert.equal((await calistir()).products, 0);
  await fiyat(9600);
  assert.equal((await calistir()).products, 0, "%4 bildirilmez");
  await fiyat(15000);
  await calistir();
  await fiyat(10000);
  assert.equal((await calistir()).products, 0, "yükseltip eski fiyata dönmek indirim değildir");

  await fiyat(9000);
  // Aynı anda iki worker: yalnız biri bildirir.
  const ikili = await Promise.all([calistir(), calistir()]);
  assert.equal(ikili.reduce((t, r) => t + r.products, 0), 1);
  await fiyat(5000);
  assert.equal((await calistir()).products, 0, "24 saat dolmadan ikinci bildirim yok");
  await beklemeyiGec();
  assert.equal((await calistir()).products, 1);

  // Stok bitip dönerse haber verilir; bitikken ucuzlama verilmez.
  await app.pool.query("UPDATE products SET stock = 0, price_cents = 1000 WHERE id = $1", [u.id]);
  await beklemeyiGec();
  assert.equal((await calistir()).products, 0);
  await app.pool.query("UPDATE products SET stock = 3, price_cents = 6000 WHERE id = $1", [u.id]);
  assert.equal((await calistir()).products, 1);

  const oku = async () =>
    (await app.pool.query("SELECT title, body, url FROM notifications WHERE scope_id = $1 AND kind = 'product.favorite_alert' ORDER BY created_at", [kim])).rows;
  for (let i = 0; i < 60 && (await oku()).length < 3; i++) await new Promise((r) => setTimeout(r, 50));
  const bildirimler = await oku();
  assert.deepEqual(bildirimler.map((b) => b.title), ["Favori ürününüzün fiyatı düştü", "Favori ürününüzün fiyatı düştü", "Favori ürününüz yeniden stokta"]);
  assert.match(bildirimler[0].url, /^\/urunler\/[^/]+\/[^/]+$/);
  assert.ok(!app.outbox.messages.some((m) => /favori/i.test(m.subject)), "e-posta gönderilmez");
});

test("sistem izleme: sorunlar sayfada görünür, günde bir kez bildirilir, yetkisize kapalıdır", opts, async () => {
  await app.services.unitOfWork.run(async ({ jobRuns }) => {
    await jobRuns.succeeded("provider-refunds", 5);
    for (let i = 0; i < 3; i++) await jobRuns.failed("approve-payouts", 5, "sağlayıcı yanıt vermedi");
    await jobRuns.succeeded("backup", 1440);
  });
  await app.pool.query("UPDATE job_runs SET last_success_at = NOW() - INTERVAL '3 days' WHERE name = 'backup'");

  const durum = await yonetici.get("/api/admin/system");
  assert.equal(durum.status, 200, JSON.stringify(durum.data));
  assert.equal(durum.data.checks.queue, false, "test sunucusunda kuyruk adresi yok");
  const kodlar = durum.data.problems.map((p: Row) => p.code);
  assert.ok(kodlar.includes("rabbit") && kodlar.includes("job:backup"), kodlar.join());
  assert.ok(!kodlar.includes("job:provider-refunds"));
  assert.equal(durum.data.jobs.find((j: Row) => j.name === "backup").stale, true);
  assert.equal((await sahip.get("/api/admin/system")).status, 403);

  const { problems } = await app.queries.ask<{ problems: OperationsProblem[] }>(new FindOperationsProblemsQuery());
  const uyar = () => app.commands.execute<{ alerted: number }>(new RecordOperationsAlertsCommand({ problems }));
  const ilk = await Promise.all([uyar(), uyar()]);
  assert.equal(ilk[0].alerted + ilk[1].alerted, problems.length, "iki API kopyası tek uyarı üretir");
  assert.equal((await uyar()).alerted, 0);
  const posta = app.outbox.messages.filter((m) => m.to === ADMIN_EMAIL && m.subject.startsWith("Donanex sistem uyarısı"));
  assert.ok(posta.length >= 1);
  assert.ok(posta.some((m) => m.text.includes("Yedek alınamıyor")));
  const bildirim = await yonetici.get("/api/admin/notifications");
  assert.ok(JSON.stringify(bildirim.data).includes("Yedek alınamıyor"), JSON.stringify(bildirim.data).slice(0, 300));

  // Yeniden deneme ucu: bilinmeyen kuyruk 404, ulaşılamayan sunucu 409, yetkisiz 403.
  assert.equal((await yonetici.post("/api/admin/system/queues/baska/requeue")).status, 404);
  assert.equal((await yonetici.post("/api/admin/system/queues/donanex.email/requeue")).status, 409);
  assert.equal((await sahip.post("/api/admin/system/queues/donanex.email/requeue")).status, 403);
});

test("zamanlayıcı her işin sonucunu yazar; hata yönetim hata listesine düşer", opts, async () => {
  await app.pool.query("DELETE FROM job_runs");
  const bozuk = {
    execute: async (komut: object) => {
      if (komut.constructor.name === "ApprovePayoutsCommand") throw new Error("deneme hatası kisi@example.com");
      return app.commands.execute(komut as never);
    }
  };
  const durdur = startScheduler({
    commands: bozuk as never,
    unitOfWork: app.services.unitOfWork,
    transientStore: app.services.transientStore,
    logger: { debug() {}, info() {}, warn() {}, error() {} } as never
  });
  const oku = async () => (await app.pool.query("SELECT name, last_success_at, last_error, consecutive_failures FROM job_runs")).rows;
  for (let i = 0; i < 100 && (await oku()).length < 7; i++) await new Promise((r) => setTimeout(r, 50));
  durdur();
  const isler = await oku();
  assert.equal(isler.length, 7);
  const hatali = isler.find((j) => j.name === "approve-payouts")!;
  assert.equal(hatali.consecutive_failures, 1);
  assert.ok(!hatali.last_error.includes("kisi@example.com"), "e-posta maskelenir");
  assert.equal(isler.filter((j) => j.last_success_at).length, 6);
  const hatalar = await yonetici.get("/api/admin/system/errors?source=worker");
  assert.ok(JSON.stringify(hatalar.data).includes("deneme hatası"));
});
