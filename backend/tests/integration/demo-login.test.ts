"use strict";

/**
 * Parolasız demo girişi: iki hesap gezilebilir, HİÇBİR şey değiştirilemez,
 * gerçek kişilerin verisi görünmez, ziyaretçinin IP'si yazılmaz.
 */
import test, { before, after } from "node:test";
import assert from "node:assert/strict";
import crypto from "node:crypto";
import fs from "node:fs";
import path from "node:path";

import { skip, startHarness, Client, ADMIN_EMAIL, ADMIN_PASSWORD, DEMO_PASSWORD, REDIRECT_URI } from "./helpers";
import { ensureDemoAccounts } from "../../src/bootstrap/demoAccounts";
import { DEMO_CUSTOMER_ID, DEMO_STORE_ID, DEMO_STORE_OWNER_ID } from "../../src/domain/identity/DemoAccount";
import type { Row } from "../../src/application/shared/contracts";

type Harness = Awaited<ReturnType<typeof startHarness>>;

let harness: Harness;
let musteri: Client;
let magaza: Client;

/** Giriş ekranındaki demo düğmesinin yaptığı akışın aynısı. */
async function demoGir(client: Client, account: unknown) {
  const verifier = crypto.randomBytes(48).toString("base64url");
  const challenge = crypto.createHash("sha256").update(verifier).digest("base64url");
  const authorize = await client.get(
    `/oauth/authorize?response_type=code&client_id=donanex-web&redirect_uri=${encodeURIComponent(REDIRECT_URI)}` +
      `&scope=${encodeURIComponent("openid profile email shop store:manage admin")}&state=s` +
      `&code_challenge=${challenge}&code_challenge_method=S256`
  );
  const authRequestId = new URL(authorize.headers.get("location")!, client.base).searchParams.get("auth");
  const giris = await client.post("/api/auth/demo", { account, authRequestId });
  if (giris.status !== 200) return giris;
  const token = await client.form("/oauth/token", {
    grant_type: "authorization_code",
    code: new URL(giris.data.redirectTo).searchParams.get("code")!,
    redirect_uri: REDIRECT_URI,
    client_id: "donanex-web",
    code_verifier: verifier
  });
  assert.equal(token.status, 200, JSON.stringify(token.data));
  client.accessToken = token.data.access_token;
  return giris;
}

/** Bütün tabloların içeriğinin özeti; oturum ve jeton tabloları giriş/çıkışla doğal olarak değişir. */
async function ozet(): Promise<Record<string, string>> {
  const { rows } = await harness.pool.query(
    `SELECT tablename FROM pg_tables WHERE schemaname = 'public'
       AND tablename NOT IN ('auth_sessions', 'refresh_tokens', 'authorization_codes', 'outbox_events', 'outbox')
       AND tablename NOT LIKE 'oauth_%' ORDER BY 1`
  );
  const sonuc: Record<string, string> = {};
  for (const { tablename } of rows) {
    const r = await harness.pool.query(
      `SELECT COUNT(*)::text || ':' || COALESCE(md5(string_agg(md5(t::text), '' ORDER BY md5(t::text))), '') AS o FROM "${tablename}" t`
    );
    sonuc[tablename] = r.rows[0].o;
  }
  return sonuc;
}

/** Rota dosyalarındaki bütün uçlar; yeni bir uç eklenince test onu kendiliğinden kapsar. */
function uclar(dosya: string, onek: string): { method: string; path: string }[] {
  const klasor = path.resolve(__dirname, "../../src/presentation/http/routes");
  const ad = [`${dosya}.js`, `${dosya}.ts`].map((d) => path.join(klasor, d)).find((d) => fs.existsSync(d))!;
  return [...fs.readFileSync(ad, "utf8").matchAll(/\brouter\s*\.(get|post|put|patch|delete)\(\s*"([^"]+)"/g)].map(([, method, yol]) => ({
    method: method.toUpperCase(),
    path: `${onek}${yol === "/" ? "" : yol}`
  }));
}

async function doldur(yol: string): Promise<string> {
  const tek = async (sql: string) => (await harness.pool.query(sql, sql.includes("$1") ? [DEMO_STORE_ID] : [])).rows[0]?.id as string;
  const degerler: Record<string, string> = {
    storeId: DEMO_STORE_ID,
    productId: await tek("SELECT id FROM products WHERE store_id = $1 LIMIT 1"),
    packageId: await tek("SELECT id FROM order_packages WHERE store_id = $1 LIMIT 1"),
    orderId: await tek(`SELECT id FROM orders WHERE user_id = '${DEMO_CUSTOMER_ID}' LIMIT 1`),
    returnRef: await tek("SELECT id FROM return_requests WHERE store_id = $1 LIMIT 1"),
    claimRef: await tek("SELECT id FROM warranty_claims WHERE store_id = $1 LIMIT 1"),
    ticketId: await tek(`SELECT id FROM support_tickets WHERE user_id = '${DEMO_CUSTOMER_ID}' LIMIT 1`)
  };
  return yol.replace(/:(\w+)/g, (_, ad: string) => degerler[ad] ?? crypto.randomUUID());
}

before(async () => {
  if (skip) return;
  harness = await startHarness({ demoLogin: true });
  musteri = new Client(harness.base);
  magaza = new Client(harness.base);
  assert.equal((await demoGir(musteri, "customer")).status, 200);
  assert.equal((await demoGir(magaza, "store")).status, 200);
});
after(async () => {
  await harness?.stop();
});

test("iki demo hesabı açılır, başka hesap açılamaz", { skip }, async () => {
  assert.deepEqual((await new Client(harness.base).get("/api/auth/demo")).data, { enabled: true });

  const m = (await musteri.get("/api/me")).data;
  assert.equal(JSON.stringify(m).includes("demo-musteri@donanex.test"), true);
  assert.equal(JSON.stringify(m).includes('"isDemo":true'), true);
  assert.equal(JSON.stringify(m).includes('"isSystemAdmin":true'), false);
  assert.equal(JSON.stringify((await magaza.get("/api/me")).data).includes(DEMO_STORE_ID), true);

  for (const account of ["admin", "", null, ["customer"], "__proto__"]) {
    const r = await demoGir(new Client(harness.base), account);
    assert.equal(r.status, 400, JSON.stringify(account));
  }
});

test("demo ekranları boş değil", { skip }, async () => {
  assert.equal((await musteri.get("/api/me/orders")).data.items.length, 3);
  const panel = `/api/stores/${DEMO_STORE_ID}`;
  assert.equal((await magaza.get(`${panel}/orders`)).data.items.length, 9);
  assert.equal((await magaza.get(`${panel}/products`)).data.items.length, 6);
  assert.equal((await magaza.get(`${panel}/dashboard`)).status, 200);
});

test("bütün okuma uçları hatasız, yönetim uçları kapalı", { skip }, async () => {
  const oku = async (client: Client, liste: { method: string; path: string }[]) => {
    for (const { path: yol } of liste.filter((u) => u.method === "GET" && !/stream|data-export/.test(u.path))) {
      const r = await client.get(await doldur(yol));
      assert.ok(r.status < 500, `${yol} -> ${r.status} ${JSON.stringify(r.data)}`);
    }
  };
  await oku(musteri, uclar("account.routes", "/api/me"));
  await oku(magaza, uclar("store.routes", "/api/stores"));
  await oku(musteri, [...uclar("cart.routes", "/api/cart"), ...uclar("catalog.routes", "/api")]);

  for (const { method, path: yol } of uclar("admin.routes", "/api/admin")) {
    for (const client of [musteri, magaza]) {
      assert.equal((await client.request(method, await doldur(yol), method === "GET" ? undefined : {})).status, 403, `${method} ${yol}`);
    }
  }
});

test("hiçbir yazma ucu çalışmaz ve veritabanı değişmez", { skip }, async () => {
  const once = await ozet();
  const hepsi = [
    ...uclar("account.routes", "/api/me"),
    ...uclar("store.routes", "/api/stores"),
    ...uclar("cart.routes", "/api/cart"),
    ...uclar("orders.routes", "/api"),
    ...uclar("feedback.routes", "/api"),
    { method: "POST", path: "/api/support/tickets" },
    { method: "DELETE", path: "/api/me/" },
    { method: "GET", path: "/api/me/data-export" }
  ].filter((u) => u.method !== "GET" || u.path.endsWith("data-export"));
  assert.ok(hepsi.length > 60, `yalnız ${hepsi.length} uç bulundu`);

  for (const { method, path: yol } of hepsi) {
    const adres = await doldur(yol);
    for (const client of [musteri, magaza]) {
      const r = await client.request(method, adres, method === "GET" ? undefined : {});
      assert.equal(r.status, 403, `${method} ${yol} -> ${r.status}`);
      assert.equal(r.data.error, "demo_read_only", `${method} ${yol}`);
    }
  }
  assert.deepEqual(await ozet(), once);
});

test("ikinci kat: demo isteğinin transaction'ı veritabanında salt okunur", { skip }, async () => {
  const { unitOfWork } = harness.services;
  await assert.rejects(
    unitOfWork.readOnly(() => unitOfWork.run((repos) => repos.stores.setStatus(DEMO_STORE_ID, "active"))),
    /read-only/
  );
});

test("ziyaretçinin IP adresi ve tarayıcısı hiçbir yere yazılmaz", { skip }, async () => {
  const c = new Client(harness.base);
  await demoGir(c, "customer");
  await c.post("/api/auth/sign-out");
  const demo = [[DEMO_CUSTOMER_ID, DEMO_STORE_OWNER_ID]];
  const oturum = await harness.pool.query("SELECT ip, user_agent FROM auth_sessions WHERE user_id = ANY($1::uuid[])", demo);
  assert.ok(oturum.rows.length >= 3);
  assert.ok(oturum.rows.every((r: Row) => r.ip === null && r.user_agent === null));
  const kayit = await harness.pool.query("SELECT action, ip, user_agent FROM audit_log WHERE actor_user_id = ANY($1::uuid[])", demo);
  assert.ok(kayit.rows.length > 0);
  assert.ok(kayit.rows.every((r: Row) => r.ip === null && r.user_agent === null), JSON.stringify(kayit.rows));
});

test("bir ziyaretçi diğerlerinin oturumunu kapatamaz", { skip }, async () => {
  const diger = new Client(harness.base);
  await demoGir(diger, "customer");
  assert.ok((await diger.post("/api/auth/sign-out", { everywhere: true })).status < 300);
  assert.equal((await musteri.get("/api/me/orders")).status, 200);
});

test("demo mağazası vitrinde yok, kimse sipariş veremez ya da talep gönderemez", { skip }, async () => {
  const c = new Client(harness.base);
  const urun = (await harness.pool.query("SELECT id FROM products WHERE store_id = $1 LIMIT 1", [DEMO_STORE_ID])).rows[0].id;
  assert.equal(JSON.stringify((await c.get("/api/products?q=Kuzey")).data).includes("Kuzey"), false);
  assert.equal((await c.get("/api/storefront/stores/demo-kuzey-donanim")).status, 404);
  assert.ok((await c.post("/api/cart/items", { productId: urun, quantity: 1 })).status >= 400);

  const talep = { email: "gercek@donanex.test", fullName: "Gerçek Kişi", subject: "Merhaba", message: "Bu bir deneme mesajıdır." };
  // PostgreSQL aynı kimliği büyük harfle ya da süslü parantezle de kabul eder.
  for (const storeId of [DEMO_STORE_ID, DEMO_STORE_ID.toUpperCase(), `{${DEMO_STORE_ID}}`]) {
    assert.ok((await c.post("/api/support/tickets", { ...talep, storeId })).status >= 400, storeId);
  }
  assert.equal((await harness.pool.query("SELECT 1 FROM support_tickets WHERE store_id = $1", [DEMO_STORE_ID])).rows.length, 2);
});

test("demo hesabına başka mağazada yetki verilemez, demo mağazası yayına alınamaz", { skip }, async () => {
  const sahip = new Client(harness.base);
  const giris = await sahip.signIn("teknoloji@donanex.test", DEMO_PASSWORD);
  assert.ok(giris.ok, giris.reason);
  const magazaId = (await harness.pool.query("SELECT id FROM stores WHERE slug = 'teknoloji-deposu'")).rows[0].id;
  const uye = await sahip.post(`/api/stores/${magazaId}/members`, { email: "demo-musteri@donanex.test", roleCode: "STORE_STAFF" });
  assert.ok(uye.status >= 400 && uye.status < 500, `${uye.status}`);

  const yonetici = new Client(harness.base);
  const y = await yonetici.signIn(ADMIN_EMAIL, ADMIN_PASSWORD);
  assert.ok(y.ok, y.reason);
  const durum = await yonetici.patch(`/api/admin/stores/${DEMO_STORE_ID}/status`, { status: "active" });
  assert.equal(durum.status, 409, JSON.stringify(durum.data));
  const rol = await yonetici.post(`/api/admin/users/${DEMO_CUSTOMER_ID}/roles`, { roleCode: "SYSTEM_ADMIN" });
  assert.ok(rol.status >= 400 && rol.status < 500, `${rol.status}`);

  const roller = await harness.pool.query("SELECT store_id FROM user_roles WHERE user_id = ANY($1::uuid[])", [[DEMO_CUSTOMER_ID, DEMO_STORE_OWNER_ID]]);
  assert.ok(roller.rows.every((r: Row) => r.store_id === null || r.store_id === DEMO_STORE_ID));
});

test("kurulum ikinci açılışta tekrarlanmaz; normal kullanıcı etkilenmez", { skip }, async () => {
  const sessiz = { debug() {}, info() {}, warn() {}, error() {} };
  assert.equal(await ensureDemoAccounts({ ...harness.services, logger: sessiz } as never), false);

  const c = new Client(harness.base);
  const giris = await c.signIn("ahmet@donanex.test", DEMO_PASSWORD);
  assert.ok(giris.ok, giris.reason);
  assert.ok((await c.put("/api/me/notification-preferences", { mutes: [] })).data.error !== "demo_read_only");
  assert.equal(JSON.stringify((await c.get("/api/me")).data).includes('"isDemo":false'), true);
});

test("DEMO_LOGIN kapalıyken giriş yok, demo hesabı kurulmaz", { skip }, async () => {
  await harness.stop();
  harness = await startHarness();
  const c = new Client(harness.base);
  assert.deepEqual((await c.get("/api/auth/demo")).data, { enabled: false });
  assert.equal((await demoGir(c, "customer")).status, 404);
  assert.equal((await harness.pool.query("SELECT 1 FROM stores WHERE id = $1", [DEMO_STORE_ID])).rows.length, 0);
});
