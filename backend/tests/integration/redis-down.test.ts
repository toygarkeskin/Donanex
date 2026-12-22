"use strict";

/**
 * Redis kapalıyken: giriş yapılabilmeli, deneme sınırları kalkmamalı.
 */
import test, { before, after } from "node:test";
import assert from "node:assert/strict";

import { enabled, skip, startHarness, Client, ADMIN_EMAIL, ADMIN_PASSWORD, DEMO_PASSWORD } from "./helpers";

const opts = { skip: enabled ? false : skip };
let app: Awaited<ReturnType<typeof startHarness>>;

before(async () => {
  if (enabled) app = await startHarness({ redisDown: true });
});
after(async () => {
  if (enabled) await app.stop();
});

test("Redis kapalıyken parola ve e-posta koduyla giriş yapılır", opts, async () => {
  const musteri = new Client(app.base);
  const sonuc = await musteri.signIn("musteri@donanex.test", DEMO_PASSWORD);
  assert.ok(sonuc.ok, JSON.stringify(sonuc));
  assert.equal((await musteri.get("/api/me")).status, 200);
});

test("Redis kapalıyken hazırlık ucu ve Sistem sayfası önbelleği kapalı gösterir", opts, async () => {
  const hazir = await new Client(app.base).get("/api/ready");
  assert.equal(hazir.status, 200, "uygulama Redis olmadan çalışmayı sürdürür");
  assert.deepEqual(hazir.data.checks, { database: true, cache: false });
  const admin = new Client(app.base);
  const giris = await admin.signIn(ADMIN_EMAIL, ADMIN_PASSWORD);
  assert.ok(giris.ok, JSON.stringify(giris));
  const sistem = await admin.get("/api/admin/system");
  assert.equal(sistem.status, 200, JSON.stringify(sistem.data));
  assert.equal(sistem.data.checks.cache, false);
  assert.equal(sistem.data.checks.database, true);
});

test("Redis kapalıyken passkey girişi başlatılabilir", opts, async () => {
  const yanit = await new Client(app.base).post("/api/auth/passkey/options", {}, { Origin: app.base });
  assert.equal(yanit.status, 200, JSON.stringify(yanit.data));
});

test("Redis kapalıyken IP ve hesap deneme sınırları sürer", opts, async () => {
  const limitli = new Client(app.limitedBase);
  const ip: number[] = [];
  for (let i = 0; i < 13; i++) {
    ip.push((await limitli.post("/api/auth/sign-in", { email: `yok-${i}@donanex.test`, password: "YanlisParola1" })).status);
  }
  assert.ok(ip.includes(429), `IP sınırı: ${ip}`);

  // Sınırlayıcısız sunucuda yalnızca hesap başına bekleme devrededir.
  const serbest = new Client(app.base);
  const hesap: number[] = [];
  for (let i = 0; i < 12; i++) {
    hesap.push((await serbest.post("/api/auth/sign-in", { email: "ahmet@donanex.test", password: "YanlisParola1" })).status);
  }
  assert.ok(hesap.includes(429), `hesap sınırı: ${hesap}`);
});

test("Redis kapalıyken aynı tekrar anahtarı aynı siparişi döndürür", opts, async () => {
  const misafir = new Client(app.base);
  const urun = (await misafir.get("/api/products?pageSize=60")).data.items.find((p: { stock: number }) => p.stock > 2);
  await misafir.post("/api/cart/items", { productId: urun.id, quantity: 1 });
  const govde = {
    contact: { email: "tekrar@example.com", fullName: "Tekrar Alıcı", phone: "0555 000 11 22" },
    shippingAddress: { fullName: "Tekrar Alıcı", phone: "0555 000 11 22", city: "Ankara", district: "Çankaya", line: "Deneme Mah. 1. Cad. No:3" }
  };
  const baslik = { "Idempotency-Key": "redis-kapali-tekrar-0001" };
  const ilk = await misafir.post("/api/orders", govde, baslik);
  assert.equal(ilk.status, 201, JSON.stringify(ilk.data));
  const ikinci = await misafir.post("/api/orders", govde, baslik);
  assert.equal(ikinci.status, 201, JSON.stringify(ikinci.data));
  assert.equal(ikinci.data.orderId, ilk.data.orderId);
  assert.equal(ikinci.data.trackingCode, ilk.data.trackingCode);
  const kayit = await app.pool.query("SELECT value::text AS v FROM transient_entries WHERE key LIKE 'idem:order:%'");
  assert.ok(!kayit.rows[0].v.includes(ilk.data.trackingCode), "takip kodu açık saklanmaz");
});

test("Redis kapalıyken kapatılan oturumun jetonu hemen geçersiz olur", opts, async () => {
  const ilk = new Client(app.base);
  const a = await ilk.signIn("oyuncu@donanex.test", DEMO_PASSWORD);
  assert.ok(a.ok, "ilk giriş: " + JSON.stringify(a));
  const ikinci = new Client(app.base);
  const b = await ikinci.signIn("oyuncu@donanex.test", DEMO_PASSWORD);
  assert.ok(b.ok, "ikinci giriş: " + JSON.stringify(b));
  assert.equal((await ilk.get("/api/me")).status, 200);
  assert.equal((await ikinci.post("/api/me/sessions/revoke-others")).status, 200);
  assert.equal((await ilk.get("/api/me")).status, 401);
  assert.equal((await ikinci.get("/api/me")).status, 200);
});
