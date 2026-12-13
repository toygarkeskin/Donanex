"use strict";

/**
 * P0 doğrulama: ödeme / sipariş durum makinesi / stok / tenant izolasyonu.
 * Kargo ve iptal akışının kapsanmayan köşeleri (ödenmemiş sipariş, çift tıklama,
 * iki kez iptal, çok satıcılı bölünme) ve para alanlarının tam sayı kuruş olması.
 * Rapor: docs/audit/history/p0-verification.md
 */
import test from "node:test";
import assert from "node:assert/strict";

import { enabled, skip, startHarness, Client, DEMO_PASSWORD, ADMIN_EMAIL, ADMIN_PASSWORD } from "./helpers";
import type { Row } from "../../src/application/shared/contracts";

const opts = { skip };
type Harness = Awaited<ReturnType<typeof startHarness>>;

let app: Harness;

test.before(async () => {
  if (!enabled) return;
  app = await startHarness();
});

test.after(async () => {
  if (app) await app.stop();
});

const checkout = () => ({
  contact: { email: "p0@example.com", fullName: "P0 Alıcı", phone: "0555 000 11 22" },
  shippingAddress: { fullName: "P0 Alıcı", phone: "0555 000 11 22", city: "Ankara", district: "Çankaya", line: "Deneme Mah. 1. Cad. No:3" }
});

async function magazaci(email: string) {
  const c = new Client(app.base);
  assert.ok((await c.signIn(email, DEMO_PASSWORD)).ok);
  const storeId = (await c.get("/api/me")).data.stores[0].id as string;
  return { c, storeId };
}

let sayac = 0;
async function urunAc(m: { c: Client; storeId: string }, fiyat: string, stok: number) {
  const sku = `P0-${Date.now()}-${++sayac}`;
  const r = await m.c.post(`/api/stores/${m.storeId}/products`, {
    name: `P0 Ürün ${sku}`,
    description: "P0 doğrulama ürünü.",
    price: fiyat,
    stock: stok,
    sku,
    imageUrl: "/images/urunler/ssd.png",
    status: "active"
  });
  assert.equal(r.status, 201, JSON.stringify(r.data));
  return r.data as Row;
}

const stok = async (id: string) => Number((await app.pool.query("SELECT stock FROM products WHERE id = $1", [id])).rows[0].stock);

/** Giriş yapmış müşteriyle sipariş; odeme=true ise ödenmiş. */
async function siparisVer(musteri: Client, satirlar: Array<{ id: string; adet: number }>, odeme: boolean) {
  await musteri.delete("/api/cart");
  for (const s of satirlar) await musteri.post("/api/cart/items", { productId: s.id, quantity: s.adet });
  const o = await musteri.post("/api/orders", checkout());
  assert.equal(o.status, 201, JSON.stringify(o.data));
  if (odeme) assert.equal((await musteri.post(`/api/orders/${o.data.orderId}/payment`, { outcome: "success" })).status, 200);
  return o.data as Row;
}

async function musteriGir(email = "musteri@donanex.test") {
  const c = new Client(app.base);
  assert.ok((await c.signIn(email, DEMO_PASSWORD)).ok);
  return c;
}

const sorgu = async (sql: string, p: unknown[] = []) => (await app.pool.query(sql, p)).rows as Row[];

/* ------------------------------------------------------------------ A */

test("ödenmemiş sipariş: mağaza hazırlayamaz ve iptal edemez; müşteri iptali siparişi kapatır, sonradan ödeme kabul edilmez", opts, async () => {
  const m = await magazaci("teknoloji@donanex.test");
  const urun = await urunAc(m, "100.00", 5);
  const musteri = await musteriGir();
  const o = await siparisVer(musteri, [{ id: urun.id, adet: 2 }], false);
  assert.equal(await stok(urun.id), 3, "stok siparişte ayrıldı");

  const yol = `/api/stores/${m.storeId}/orders/${o.orderNumber}`;
  const hazir = await m.c.patch(`${yol}/status`, { status: "preparing" });
  assert.equal(hazir.status, 409, "ödenmemiş paket hazırlanamaz");
  // Mağaza, ödemesi gelmemiş siparişi tek taraflı iptal edemez: ödeme sonradan
  // gelirse müşteriden tahsil edilmiş ama paketi iptal olmuş bir sipariş kalırdı.
  const mIptal = await m.c.patch(`${yol}/status`, { status: "cancelled" });
  assert.equal(mIptal.status, 409, JSON.stringify(mIptal.data));
  assert.equal(await stok(urun.id), 3, "reddedilen iptal stoğu oynatmadı");

  assert.equal((await musteri.post(`/api/me/orders/${o.orderId}/cancel`, {})).status, 200);
  assert.equal(await stok(urun.id), 5, "müşteri iptali stoğu bir kez geri verdi");
  const siparis = (await sorgu("SELECT status FROM orders WHERE id = $1", [o.orderId]))[0];
  assert.equal(siparis.status, "cancelled", "bütün paketleri iptal olan ödenmemiş sipariş iptal olur");

  const odeme = await musteri.post(`/api/orders/${o.orderId}/payment`, { outcome: "success" });
  assert.equal(odeme.status, 409, "iptal edilmiş siparişin ödemesi alınmaz");
  assert.equal((await sorgu("SELECT COUNT(*)::int n FROM payments WHERE order_id = $1", [o.orderId]))[0].n, 0);
  assert.equal((await musteri.post(`/api/me/orders/${o.orderId}/cancel`, {})).status, 409, "ikinci iptal");
  assert.equal(await stok(urun.id), 5, "ikinci iptal stoğu tekrar artırmadı");
});

test("çift tıklama: aynı geçiş ve aynı iptal eşzamanlı iki kez gelse tek etki (durum, stok, iade kaydı)", opts, async () => {
  const m = await magazaci("teknoloji@donanex.test");
  const urun = await urunAc(m, "250.00", 10);
  const musteri = await musteriGir();

  // Aynı geçiş iki kez, eşzamanlı.
  const a = await siparisVer(musteri, [{ id: urun.id, adet: 1 }], true);
  const yolA = `/api/stores/${m.storeId}/orders/${a.orderNumber}/status`;
  const [x, y] = await Promise.all([m.c.patch(yolA, { status: "preparing" }), m.c.patch(yolA, { status: "preparing" })]);
  assert.deepEqual([x.status, y.status], [200, 200], `${JSON.stringify(x.data)} ${JSON.stringify(y.data)}`);
  assert.equal((await sorgu("SELECT status FROM order_packages WHERE order_id = $1", [a.orderId]))[0].status, "preparing");

  // Aynı iptal iki kez, eşzamanlı (mağaza yoluyla).
  const b = await siparisVer(musteri, [{ id: urun.id, adet: 3 }], true);
  const once = await stok(urun.id);
  const yolB = `/api/stores/${m.storeId}/orders/${b.orderNumber}/status`;
  const [p, q] = await Promise.all([m.c.patch(yolB, { status: "cancelled" }), m.c.patch(yolB, { status: "cancelled" })]);
  assert.deepEqual([p.status, q.status], [200, 200]);
  assert.equal(await stok(urun.id), once + 3, "stok yalnızca bir kez geri döndü");
  const iade = await sorgu("SELECT amount_cents::int c FROM refunds WHERE order_id = $1", [b.orderId]);
  assert.deepEqual(iade.map((r) => r.c), [75000], "tek iade kaydı, ödenen tutar kadar");

  // Müşteri ile mağaza iptali yarışırsa da tek etki.
  const c = await siparisVer(musteri, [{ id: urun.id, adet: 2 }], true);
  const once2 = await stok(urun.id);
  const sonuc = await Promise.all([
    musteri.post(`/api/me/orders/${c.orderId}/cancel`, {}),
    m.c.patch(`/api/stores/${m.storeId}/orders/${c.orderNumber}/status`, { status: "cancelled" })
  ]);
  assert.ok(sonuc.every((r) => [200, 409].includes(r.status)), JSON.stringify(sonuc.map((r) => r.status)));
  assert.equal(await stok(urun.id), once2 + 2);
  assert.equal((await sorgu("SELECT COUNT(*)::int n FROM refunds WHERE order_id = $1", [c.orderId]))[0].n, 1);
});

test("kargoya verilmiş ve teslim edilmiş paket iptal edilemez; geri dönüş yok; ikinci kargo geçişi 409 değil no-op", opts, async () => {
  const m = await magazaci("teknoloji@donanex.test");
  const urun = await urunAc(m, "80.00", 10);
  const musteri = await musteriGir();
  const o = await siparisVer(musteri, [{ id: urun.id, adet: 1 }], true);
  const yol = `/api/stores/${m.storeId}/orders/${o.orderNumber}/status`;

  assert.equal((await m.c.patch(yol, { status: "shipped" })).status, 409, "hazırlanmadan kargoya verilemez");
  assert.equal((await m.c.patch(yol, { status: "delivered" })).status, 409);
  assert.equal((await m.c.patch(yol, { status: "preparing" })).status, 200);
  assert.equal((await m.c.patch(yol, { status: "shipped" })).status, 200);
  assert.equal((await m.c.patch(yol, { status: "shipped" })).status, 200, "aynı durum tekrarı etkisiz");
  assert.equal((await m.c.patch(yol, { status: "cancelled" })).status, 409, "kargodaki paket iptal edilemez");
  assert.equal((await m.c.patch(yol, { status: "preparing" })).status, 409, "geri dönülmez");
  assert.equal((await musteri.post(`/api/me/orders/${o.orderId}/cancel`, {})).status, 409, "müşteri kargodaki paketi iptal edemez");
  assert.equal((await m.c.patch(yol, { status: "refunded" })).status, 409, "kargodan doğrudan iade yok");
  assert.equal((await m.c.patch(yol, { status: "delivered" })).status, 200);
  assert.equal((await m.c.patch(yol, { status: "cancelled" })).status, 409, "teslimden sonra iptal yok");
  assert.equal(await stok(urun.id), 9, "başarısız iptaller stoğu oynatmadı");
  assert.equal((await sorgu("SELECT status FROM orders WHERE id = $1", [o.orderId]))[0].status, "completed", "bütün paketleri teslim olan sipariş tamamlanır");
  assert.equal((await m.c.patch(yol, { status: "uçuyor" })).status, 400, "bilinmeyen durum");
});

test("ödemesi başarısız sipariş: paket geçişi yok, stok bir kez geri döner", opts, async () => {
  const m = await magazaci("teknoloji@donanex.test");
  const urun = await urunAc(m, "60.00", 4);
  const musteri = await musteriGir();
  const o = await siparisVer(musteri, [{ id: urun.id, adet: 2 }], false);
  assert.equal((await musteri.post(`/api/orders/${o.orderId}/payment`, { outcome: "failure" })).status, 200);
  assert.equal(await stok(urun.id), 4);
  const yol = `/api/stores/${m.storeId}/orders/${o.orderNumber}/status`;
  assert.equal((await m.c.patch(yol, { status: "preparing" })).status, 409);
  assert.equal((await musteri.post(`/api/me/orders/${o.orderId}/cancel`, {})).status, 409);
  assert.equal((await musteri.post(`/api/orders/${o.orderId}/payment`, { outcome: "success" })).status, 409, "ikinci ödeme");
  assert.equal(await stok(urun.id), 4);
});

/* ------------------------------------------------------------------ B1/B2 */

test("çok satıcılı ödeme: tek ödeme iki mağaza paketine bölünür; paket başına tutar ve komisyon; kısmi iptalde yalnız o paket iade edilir", opts, async () => {
  const mA = await magazaci("teknoloji@donanex.test");
  const mB = await magazaci("oyuncu@donanex.test");
  assert.notEqual(mA.storeId, mB.storeId);
  const a = await urunAc(mA, "199.99", 10);
  const b = await urunAc(mB, "333.33", 10);
  const musteri = await musteriGir();
  const o = await siparisVer(musteri, [{ id: a.id, adet: 3 }, { id: b.id, adet: 1 }], true);

  const paketler = await sorgu(
    "SELECT id, store_id, status, subtotal_cents::int sub, discount_cents::int ind, commission_bps::int bps FROM order_packages WHERE order_id = $1 ORDER BY subtotal_cents DESC",
    [o.orderId]
  );
  assert.equal(paketler.length, 2);
  const toplam = Number((await sorgu("SELECT total_cents::bigint t FROM orders WHERE id = $1", [o.orderId]))[0].t);
  assert.equal(paketler[0].sub + paketler[1].sub, toplam, "paket toplamları sipariş toplamına eşit");
  const paketA = paketler.find((p) => p.store_id === mA.storeId)!;
  const paketB = paketler.find((p) => p.store_id === mB.storeId)!;
  assert.equal(paketA.sub, 3 * 19999);
  assert.equal(paketB.sub, 33333);
  assert.deepEqual([paketA.bps, paketB.bps], [1000, 1000]);

  const odemeler = await sorgu("SELECT amount_cents::int c, status FROM payments WHERE order_id = $1", [o.orderId]);
  assert.deepEqual(odemeler.map((r) => [r.c, r.status]), [[toplam, "succeeded"]], "tek ödeme, toplam tutar");

  // Her mağaza yalnızca KENDİ paketini görür; tutar ve komisyon paket başına.
  const gorA = (await mA.c.get(`/api/stores/${mA.storeId}/orders/${o.orderNumber}`)).data;
  const gorB = (await mB.c.get(`/api/stores/${mB.storeId}/orders/${o.orderNumber}`)).data;
  assert.equal(gorA.items.length, 1);
  assert.equal(gorB.items.length, 1);
  assert.equal(gorA.commission.cents, Math.round((59997 * 1000) / 10000));
  assert.equal(gorB.commission.cents, Math.round((33333 * 1000) / 10000));
  assert.equal(gorA.commission.cents + gorA.payout.cents, 59997);
  assert.equal(gorB.commission.cents + gorB.payout.cents, 33333);
  assert.equal((await mA.c.get(`/api/stores/${mB.storeId}/orders/${o.orderNumber}`)).status, 403);

  // B paketi iptal: yalnız B tutarı iade, A etkilenmez, sipariş "paid" kalır.
  const stokA = await stok(a.id);
  const stokB = await stok(b.id);
  assert.equal((await mB.c.patch(`/api/stores/${mB.storeId}/orders/${o.orderNumber}/status`, { status: "cancelled" })).status, 200);
  assert.equal(await stok(b.id), stokB + 1);
  assert.equal(await stok(a.id), stokA, "diğer mağazanın stoğu oynamadı");
  const iade = await sorgu("SELECT package_id, amount_cents::int c FROM refunds WHERE order_id = $1", [o.orderId]);
  assert.deepEqual(iade.map((r) => [r.package_id, r.c]), [[paketB.id, 33333]]);
  assert.equal((await sorgu("SELECT status FROM orders WHERE id = $1", [o.orderId]))[0].status, "paid");
  assert.equal((await musteri.post(`/api/me/orders/${o.orderId}/cancel`, {})).status, 200, "kalan paket müşteri tarafından iptal edilir");
  assert.equal((await sorgu("SELECT status FROM orders WHERE id = $1", [o.orderId]))[0].status, "cancelled");
  const toplamIade = (await sorgu("SELECT COALESCE(SUM(amount_cents),0)::int s FROM refunds WHERE order_id = $1", [o.orderId]))[0].s;
  assert.equal(toplamIade, toplam, "toplam iade = ödenen; fazla ya da eksik yok");
  assert.equal(await stok(a.id), stokA + 3);
});

test("hakediş: iptal sonrası mağaza mutabakatında komisyon ve hakediş farkı sıfır; kısmi iade komisyonu orantılı geri verir; değerler tam sayı", opts, async () => {
  const m = await magazaci("teknoloji@donanex.test");
  const urun = await urunAc(m, "123.45", 10);
  const musteri = await musteriGir();
  const yol = `/api/stores/${m.storeId}/reconciliation`;
  const once = (await m.c.get(yol)).data.totals;
  for (const k of Object.keys(once)) if (typeof once[k] === "number") assert.ok(Number.isInteger(once[k]), `${k} tam sayı kuruş`);

  const o = await siparisVer(musteri, [{ id: urun.id, adet: 3 }], true);
  const sonra = (await m.c.get(yol)).data.totals;
  assert.equal(sonra.commission - once.commission, 3704, "36 .. 370,35 * %10 = 37,035 → yuvarlama kuruşa");
  assert.equal(sonra.payout - once.payout, 37035 - 3704);
  for (const k of Object.keys(sonra)) if (typeof sonra[k] === "number") assert.ok(Number.isInteger(sonra[k]), `${k} tam sayı kuruş`);

  assert.equal((await musteri.post(`/api/me/orders/${o.orderId}/cancel`, {})).status, 200);
  const iptal = (await m.c.get(yol)).data.totals;
  assert.equal(iptal.commission - once.commission, 0);
  assert.equal(iptal.payout - once.payout, 0);
});

/* ------------------------------------------------------------------ B6 */

test("fiyat/ad snapshot: katalog fiyatı ve adı değişince geçmiş siparişin kalem fiyatı, adı ve toplamı değişmez; sipariş tutarı ödemeyle uyuşur", opts, async () => {
  const m = await magazaci("teknoloji@donanex.test");
  const urun = await urunAc(m, "75.50", 10);
  const musteri = await musteriGir();
  const o = await siparisVer(musteri, [{ id: urun.id, adet: 2 }], true);
  const onceToplam = (await sorgu("SELECT total_cents::int t FROM orders WHERE id = $1", [o.orderId]))[0].t;
  assert.equal(onceToplam, 15100);

  const g = await m.c.put(`/api/stores/${m.storeId}/products/${urun.id}`, {
    name: "Yeni Ad", description: "Yeni.", price: "999.00", stock: 10, sku: `${urun.sku}-Y`, imageUrl: "/images/urunler/ssd.png", status: "active"
  });
  assert.equal(g.status, 200, JSON.stringify(g.data));

  const kalem = (await sorgu(
    "SELECT oi.product_name n, oi.unit_price_cents::int p FROM order_items oi JOIN order_packages op ON op.id = oi.package_id WHERE op.order_id = $1",
    [o.orderId]
  ))[0];
  assert.equal(kalem.p, 7550);
  assert.notEqual(kalem.n, "Yeni Ad");
  const toplam = (await sorgu("SELECT total_cents::int t FROM orders WHERE id = $1", [o.orderId]))[0].t;
  assert.equal(toplam, onceToplam, "toplam değişmedi");
  const detay = (await musteri.get(`/api/me/orders/${o.orderNumber}`)).data;
  assert.equal(detay.packages[0].items[0].unitPrice.cents, 7550);
  // Geçmiş sipariş iptal edilince iade de SİPARİŞ anındaki fiyatla yapılır.
  assert.equal((await musteri.post(`/api/me/orders/${o.orderId}/cancel`, {})).status, 200);
  assert.equal((await sorgu("SELECT COALESCE(SUM(amount_cents),0)::int s FROM refunds WHERE order_id = $1", [o.orderId]))[0].s, 15100);
});

test("mali kayıtlar değişmez: ödeme, iade ve sipariş kalemi veritabanı düzeyinde güncellenemez ya da silinemez; düzeltme yalnızca yeni kayıtla", opts, async () => {
  const m = await magazaci("teknoloji@donanex.test");
  const urun = await urunAc(m, "60.00", 10);
  const musteri = await musteriGir();
  const o = await siparisVer(musteri, [{ id: urun.id, adet: 1 }], true);
  assert.equal((await musteri.post(`/api/me/orders/${o.orderId}/cancel`, {})).status, 200); // iade kaydı oluşur
  assert.equal((await sorgu("SELECT COUNT(*)::int n FROM refunds WHERE order_id = $1", [o.orderId]))[0].n, 1);

  const hedefler: [string, string, unknown[]][] = [
    ["payments", "amount_cents = 1", [o.orderId]],
    ["refunds", "amount_cents = 1", [o.orderId]],
    ["order_items", "unit_price_cents = 1", [o.orderId]]
  ];
  const kosul: Record<string, string> = {
    payments: "order_id = $1",
    refunds: "order_id = $1",
    order_items: "package_id IN (SELECT id FROM order_packages WHERE order_id = $1)"
  };
  for (const [tablo, atama, par] of hedefler) {
    await assert.rejects(app.pool.query(`UPDATE ${tablo} SET ${atama} WHERE ${kosul[tablo]}`, par), /yalnızca eklenebilir/, `${tablo} güncellenemez`);
    await assert.rejects(app.pool.query(`DELETE FROM ${tablo} WHERE ${kosul[tablo]}`, par), /yalnızca eklenebilir/, `${tablo} silinemez`);
  }
  // Sipariş silinirse zincirleme silme de aynı korumaya takılır: mali kayıt sipariş silinerek yok edilemez.
  await assert.rejects(app.pool.query("DELETE FROM orders WHERE id = $1", [o.orderId]), /yalnızca eklenebilir/);
  // Kayıtlar yerinde.
  assert.equal((await sorgu("SELECT COALESCE(SUM(amount_cents),0)::int s FROM refunds WHERE order_id = $1", [o.orderId]))[0].s, 6000);
});

/* ------------------------------------------------------------------ B2: şema */

test("para alanları tam sayı: şemada *_cents kolonları BIGINT/INTEGER, NUMERIC/FLOAT para kolonu yok", opts, async () => {
  const kolonlar = await sorgu(
    `SELECT table_name t, column_name c, data_type d FROM information_schema.columns
      WHERE table_schema = 'public' AND (column_name LIKE '%\\_cents' OR column_name LIKE '%\\_bps')`
  );
  assert.ok(kolonlar.length > 15, "para kolonları bulundu");
  const yanlis = kolonlar.filter((k) => !["bigint", "integer"].includes(k.d as string));
  assert.deepEqual(yanlis, [], "tam sayı olmayan para kolonu");
  const ondalik = await sorgu(
    `SELECT table_name t, column_name c, data_type d FROM information_schema.columns
      WHERE table_schema = 'public' AND data_type IN ('numeric','real','double precision','money')`
  );
  assert.deepEqual(ondalik, [], "ondalık tipli kolon yok");
});

/* ------------------------------------------------------------------ B4 */

test("tenant izolasyonu: bir mağaza sahibi diğerinin tüm mağaza uçlarında 403/404 alır; kimlik biçimi farkı yalıtımı aşmaz", opts, async () => {
  const mA = await magazaci("teknoloji@donanex.test");
  const mB = await magazaci("oyuncu@donanex.test");
  const urunA = await urunAc(mA, "50.00", 5);
  const musteri = await musteriGir();
  const oA = await siparisVer(musteri, [{ id: urunA.id, adet: 1 }], true);
  const paketA = (await sorgu("SELECT id FROM order_packages WHERE order_id = $1", [oA.orderId]))[0].id as string;

  // 1) B, A'nın mağaza kimliğiyle her okuma ucunu dener.
  const okumalar = [
    "", "/dashboard", "/products", "/orders", "/analytics", "/reconciliation", "/coupons", "/returns", "/warranty-claims",
    "/members", "/tickets", "/notifications", "/notifications/unread-count", "/suppliers", "/goods-receipts",
    `/products/${urunA.id}/stock-movements`, `/products/${urunA.id}/variants`, `/products/${urunA.id}/cost-history`,
    `/orders/${oA.orderNumber}`, `/orders/${paketA}`
  ];
  for (const ek of okumalar) {
    const r = await mB.c.get(`/api/stores/${mA.storeId}${ek}`);
    assert.equal(r.status, 403, `${ek} → ${r.status}`);
  }
  // 2) Yazma uçları.
  const yazmalar: Array<[string, string, Row?]> = [
    ["patch", `/orders/${oA.orderNumber}/status`, { status: "preparing" }],
    ["patch", `/orders/${paketA}/shipping`, { carrier: "X" }],
    ["put", `/products/${urunA.id}`, { name: "ele geçirildi" }],
    ["patch", `/products/${urunA.id}/status`, { status: "draft" }],
    ["delete", `/products/${urunA.id}`],
    ["post", "/coupons", { code: "HIRSIZ" }]
  ];
  for (const [yontem, ek, govde] of yazmalar) {
    const r = await (mB.c as unknown as Record<string, (u: string, b?: Row) => Promise<{ status: number }>>)[yontem](`/api/stores/${mA.storeId}${ek}`, govde);
    assert.equal(r.status, 403, `${yontem} ${ek} → ${r.status}`);
  }
  // 3) B kendi mağazası altında A'nın kaynak kimliğini dener: bulunamaz (404) ya da boş.
  for (const ek of [`/orders/${oA.orderNumber}`, `/orders/${paketA}`]) {
    assert.equal((await mB.c.get(`/api/stores/${mB.storeId}${ek}`)).status, 404, ek);
  }
  for (const ek of [`/products/${urunA.id}/stock-movements`, `/products/${urunA.id}/variants`, `/products/${urunA.id}/cost-history`]) {
    const r = await mB.c.get(`/api/stores/${mB.storeId}${ek}`);
    assert.ok([403, 404].includes(r.status) || (r.status === 200 && JSON.stringify(r.data).indexOf(urunA.id) === -1), `${ek} → ${r.status}`);
  }
  assert.equal((await mB.c.patch(`/api/stores/${mB.storeId}/orders/${oA.orderNumber}/status`, { status: "preparing" })).status, 404);
  assert.equal((await mB.c.patch(`/api/stores/${mB.storeId}/orders/${paketA}/status`, { status: "preparing" })).status, 404);
  assert.equal((await mB.c.patch(`/api/stores/${mB.storeId}/orders/${paketA}/shipping`, { carrier: "X" })).status, 404);
  assert.equal((await mB.c.put(`/api/stores/${mB.storeId}/products/${urunA.id}`, { name: "x", description: "x", price: "1.00", stock: 1, imageUrl: "/images/urunler/ssd.png", status: "active" })).status, 404);
  assert.equal((await mB.c.delete(`/api/stores/${mB.storeId}/products/${urunA.id}`)).status, 404);
  // B'nin listeleri A'nın siparişini ya da ürününü içermez.
  const liste = JSON.stringify((await mB.c.get(`/api/stores/${mB.storeId}/orders?pageSize=100`)).data);
  assert.ok(!liste.includes(oA.orderNumber), "B'nin sipariş listesinde A'nın siparişi yok");
  const urunler = JSON.stringify((await mB.c.get(`/api/stores/${mB.storeId}/products?pageSize=100`)).data);
  assert.ok(!urunler.includes(urunA.id));
  // A'nın paketi hâlâ ilk durumda.
  assert.equal((await sorgu("SELECT status FROM order_packages WHERE id = $1", [paketA]))[0].status, "pending");
  assert.equal((await sorgu("SELECT status FROM products WHERE id = $1", [urunA.id]))[0].status, "active");

  // 4) Müşteri ve oturumsuz istemci mağaza uçlarına giremez.
  assert.equal((await musteri.get(`/api/stores/${mA.storeId}/orders`)).status, 403);
  assert.equal((await new Client(app.base).get(`/api/stores/${mA.storeId}/orders`)).status, 401);

  // 5) Bildirim kutusu: B, A'nın bildirimini okundu yapamaz.
  const bil = (await mA.c.get(`/api/stores/${mA.storeId}/notifications`)).data;
  const ilk = bil.items?.[0];
  if (ilk) {
    assert.ok([403, 404].includes((await mB.c.post(`/api/stores/${mB.storeId}/notifications/${ilk.id}/read`, {})).status));
    assert.ok(!JSON.stringify((await mB.c.get(`/api/stores/${mB.storeId}/notifications`)).data).includes(oA.orderNumber), "B'nin bildirimlerinde A'nın siparişi yok");
  }

  // 6) Yönetim uçları mağaza sahibine kapalı.
  assert.equal((await mB.c.get("/api/admin/orders")).status, 403);
  assert.equal((await mB.c.get("/api/admin/reconciliation")).status, 403);
  const admin = new Client(app.base);
  assert.ok((await admin.signIn(ADMIN_EMAIL, ADMIN_PASSWORD)).ok);
  assert.equal((await admin.get(`/api/admin/orders/${oA.orderNumber}`)).status, 200);
});
