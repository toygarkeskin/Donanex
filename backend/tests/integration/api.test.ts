"use strict";

/**
 * Uçtan uca API testleri: gerçek PostgreSQL ve Redis, gerçek HTTP.
 * Çalıştırmak için:
 *   docker compose -f docker-compose.test.yml up --build --abort-on-container-exit --exit-code-from tests
 */
import { TotpService } from "../../src/infrastructure/security/TotpService";
import test from "node:test";
import assert from "node:assert/strict";

import {
  enabled,
  skip,
  startHarness,
  startIyzicoApp,
  Client,
  ADMIN_EMAIL,
  ADMIN_PASSWORD,
  DEMO_PASSWORD,
  REDIRECT_URI
} from "./helpers";

import { RecordNotificationsCommand } from "../../src/application/notifications";
import { startFakeIyzico, FAKE_API_KEY, FAKE_SECRET_KEY } from "./fakeIyzico";
import { ApprovePayoutsCommand, ExpireUnpaidOrdersCommand, ProcessProviderRefundsCommand } from "../../src/application/ordering";

import type { Row } from "../../src/application/shared/contracts";
import type { ApiResponse } from "./helpers";
import crypto from "crypto";
import { reviewSlotKey } from "../../src/infrastructure/persistence/postgres/repositories/PgFeedbackRepository";
import { rekeyEncryptedFields } from "../../src/infrastructure/persistence/postgres/rekeyFields";
import { FieldCipher } from "../../src/infrastructure/security/FieldCipher";
import { RecordSystemErrorCommand } from "../../src/application/system";
import { PurgeExpiredAccountsCommand } from "../../src/application/identity";
import { SendPushCommand } from "../../src/application/notifications";
import { SanalPasskeyCihazi } from "./passkeyAuthenticator";
import { Pool } from "pg";
import { PgDashboardReadModel } from "../../src/infrastructure/persistence/postgres/read-models/PgDashboardReadModel";

/**
 * skip bir metin ya da false olabilir (helpers, TEST_DB_HOST yoksa nedenini
 * metin olarak verir). node:test ikisini de kabul eder.
 */
const opts = { skip };

/** startHarness in dondurdugu kosum takimi. */
type Harness = Awaited<ReturnType<typeof startHarness>>;

let app: Harness;
let anon: Client;

const checkout = (overrides: Row = {}) => ({
  contact: { email: "misafir@example.com", fullName: "Misafir Alıcı", phone: "0555 000 11 22" },
  shippingAddress: {
    fullName: "Misafir Alıcı",
    phone: "0555 000 11 22",
    city: "Ankara",
    district: "Çankaya",
    line: "Deneme Mah. 1. Cad. No:3"
  },
  ...overrides
});

const firstProduct = async (minStock = 1) => {
  const { data } = await anon.get("/api/products?pageSize=60");
  return data.items.find((product: Row) => product.stock >= minStock);
};

const stockOf = async (id: string) => {
  const { data } = await anon.get(`/api/products?pageSize=60`);
  return data.items.find((product: Row) => product.id === id)?.stock ?? null;
};

/**
 * Yanit basligi. Yoksa testi anlasilir bir mesajla dusurur: headers.get()
 * null donebilir ve "null regex e uymadi" demek nedeni gizler.
 */
function header(response: ApiResponse, name: string): string {
  const deger = response.headers.get(name);
  assert.ok(deger !== null, `${name} basligi yok`);
  return deger;
}

/** Sepete ekleyip sipariş veren kısa yol. */
async function placeGuestOrder(client: Client, productId: string, quantity = 1) {
  await client.post("/api/cart/items", { productId, quantity });
  const response = await client.post("/api/orders", checkout());
  return response;
}

// opts BURADA GECIRILMEZ: node:test in HookOptions tipi skip kabul etmiyor,
// yani eskiden verilen { skip } sessizce yok sayiliyordu. Atlamayi asagidaki
// enabled kontrolu yapiyor; testlerin kendisi opts i kullanmaya devam ediyor.
test.before(async () => {
  if (!enabled) return;
  app = await startHarness();
  anon = new Client(app.base);
});

test.after(async () => {
  if (app) await app.stop();
});

/* ------------------------------------------------------ sağlık ve keşif */

test("sağlık ve hazırlık uçları", opts, async () => {
  const health = await anon.get("/api/health");
  assert.equal(health.status, 200);

  const ready = await anon.get("/api/ready");
  assert.equal(ready.status, 200);
  assert.equal(ready.data.ready, true);
  assert.equal(ready.data.checks.database, true);
});

test("güvenlik başlıkları ve önbellek politikası", opts, async () => {
  const health = await anon.get("/api/health");
  assert.equal(health.headers.get("x-powered-by"), null, "sunucu yazılımı gizlenir");
  assert.equal(health.headers.get("x-content-type-options"), "nosniff");
  assert.match(header(health, "content-security-policy"), /default-src 'none'/);

  const products = await anon.get("/api/products");
  assert.equal(products.headers.get("cache-control"), "no-store", "API yanıtları önbelleklenmez");
});

test("OIDC keşif belgesi ve JWKS", opts, async () => {
  const discovery = await anon.get("/.well-known/openid-configuration");
  assert.equal(discovery.status, 200);
  assert.equal(discovery.data.issuer, "http://localhost:8090");
  assert.deepEqual(discovery.data.code_challenge_methods_supported, ["S256"], "PKCE zorunlu ilan edilir");
  assert.deepEqual(discovery.data.response_types_supported, ["code"], "örtük akış yok");

  const jwks = await anon.get("/oauth/jwks");
  assert.equal(jwks.data.keys[0].kty, "RSA");
  assert.ok(!("d" in jwks.data.keys[0]), "gizli anahtar sızmaz");
});

/* ------------------------------------------------------------- vitrin */

test("vitrin kayıtsız kullanıcıya açıktır", opts, async () => {
  const products = await anon.get("/api/products");
  assert.equal(products.status, 200);
  assert.ok(products.data.total > 10, `${products.data.total} ürün`);

  const categories = await anon.get("/api/categories");
  assert.ok(categories.data.items.length > 0);

  const stores = await anon.get("/api/storefront/stores");
  assert.ok(stores.data.items.length >= 4);

  const sample = products.data.items[0];
  const detail = await anon.get(`/api/products/${sample.storeSlug}/${sample.slug}`);
  assert.equal(detail.data.id, sample.id);
  assert.equal((await anon.get("/api/products/yok/yok")).status, 404);
});

test("arama ve filtreler; SQL enjeksiyonu ile joker etkisiz", opts, async () => {
  assert.ok((await anon.get("/api/products?q=klavye")).data.total > 0);
  assert.equal((await anon.get(`/api/products?q=${encodeURIComponent("' OR 1=1 --")}`)).data.total, 0);
  assert.equal((await anon.get(`/api/products?q=${encodeURIComponent("%")}`)).data.total, 0, "LIKE jokeri kaçırılır");
  assert.equal((await anon.get(`/api/products?q=${encodeURIComponent("_")}`)).data.total, 0);

  const filtered = await anon.get("/api/products?category=laptop");
  assert.ok(filtered.data.total > 0);
  assert.equal((await anon.get("/api/products?minPrice=999999")).data.total, 0);

  const paged = await anon.get("/api/products?pageSize=2&page=1");
  assert.equal(paged.data.items.length, 2);
  assert.ok(paged.data.pages > 1);
});

test("CSV içe aktarma kategoriyi uygular, tanımadığında durur", opts, async () => {
  const magazaci = new Client(app.base);
  assert.ok((await magazaci.signIn("teknoloji@donanex.test", DEMO_PASSWORD)).ok);

  const magazalar = (await magazaci.get("/api/me")).data.stores ?? [];
  const storeId = magazalar[0]?.id;
  assert.ok(storeId, "mağaza sahibinin paneli olmalı");

  // Tanınan kategori: ürün o kategoriyle eklenir.
  const basarili = await magazaci.post(`/api/stores/${storeId}/products/bulk`, {
    products: [{ name: "CSV Test Klavyesi", price: "1234.00", stock: "3", category: "Klavye" }]
  });
  assert.equal(basarili.status, 201, JSON.stringify(basarili.data));
  assert.equal(basarili.data.count, 1);

  // İçe aktarılan ürün taslak gelir; mağaza panelinden kategorisi görünür.
  const panel = await magazaci.get(`/api/stores/${storeId}/products?q=${encodeURIComponent("CSV Test Klavyesi")}`);
  const eklenen = panel.data.items.find((urun: Row) => urun.name === "CSV Test Klavyesi");
  assert.ok(eklenen, "eklenen ürün mağaza panelinde görünmeli");
  assert.equal(eklenen.categoryName, "Klavye", "kategori uygulanmalı");

  // Görsel verilmediğinde NÖTR yer tutucu kullanılır. Burada bir zamanlar
  // gerçek bir dizüstü fotoğrafı vardı; mouse aktaran mağaza ürününü yanlış
  // fotoğrafla yayınlıyordu.
  assert.equal(eklenen.imageUrl, "/images/urun-gorseli-yok.svg", "boş görsel yer tutucuya düşmeli");

  // Tanınmayan kategori: içe aktarma durur, hiçbir satır eklenmez.
  const red = await magazaci.post(`/api/stores/${storeId}/products/bulk`, {
    products: [{ name: "Olmayan Kategorili Ürün", price: "99.00", stock: "1", category: "Uzay Aracı" }]
  });
  assert.equal(red.status, 400);
  assert.match(red.data.message, /kategori/i);

  const sonra = await magazaci.get(`/api/stores/${storeId}/products?q=${encodeURIComponent("Olmayan Kategorili")}`);
  assert.equal(sonra.data.items.length, 0, "reddedilen satır eklenmemeli");
});

test("ürünün ek görselleri kaydedilir, düzenlemede korunur ve vitrinde görünür", opts, async () => {
  const magazaci = new Client(app.base);
  assert.ok((await magazaci.signIn("teknoloji@donanex.test", DEMO_PASSWORD)).ok);
  const storeId = (await magazaci.get("/api/me")).data.stores?.[0]?.id;
  assert.ok(storeId, "mağaza sahibinin paneli olmalı");

  const galeri = ["/images/urunler/ssd.png", "/images/urun-gorseli-yok.svg"];
  const olustur = await magazaci.post(`/api/stores/${storeId}/products`, {
    name: "Galerili Test Ürünü",
    description: "Ek görselleri olan ürün.",
    price: "499.00",
    stock: 5,
    imageUrl: "/images/urunler/ssd.png",
    galleryUrls: galeri,
    status: "active"
  });
  assert.equal(olustur.status, 201, JSON.stringify(olustur.data));
  // Kapak galeride de geçiyor; tekrar atılmalı.
  assert.deepEqual(olustur.data.galleryUrls, galeri);

  // Panel listesi galeriyi DÖNDÜRMELİ: düzenleme formu ürünü bu listeden
  // dolduruyor, alan gelmezse kaydederken galeriyi siler.
  const panel = await magazaci.get(`/api/stores/${storeId}/products?q=${encodeURIComponent("Galerili Test")}`);
  const panelUrun = panel.data.items.find((urun: Row) => urun.name === "Galerili Test Ürünü");
  assert.deepEqual(panelUrun.galleryUrls, galeri, "panel listesi galeriyi taşımalı");

  // Tek ürün ucu: düzenleme formu ürünü listeden değil buradan alır (liste en çok 100 kayıt verir).
  const tek = await magazaci.get(`/api/stores/${storeId}/products/${olustur.data.id}`);
  assert.equal(tek.status, 200, JSON.stringify(tek.data));
  assert.equal(tek.data.id, olustur.data.id);
  assert.equal(tek.data.name, "Galerili Test Ürünü");
  assert.deepEqual(tek.data.galleryUrls, galeri, "tek ürün galeriyi taşımalı");
  const yok = await magazaci.get(`/api/stores/${storeId}/products/00000000-0000-4000-8000-000000000000`);
  assert.equal(yok.status, 404, JSON.stringify(yok.data));

  // Galeriye dokunmayan bir güncelleme onu silmemeli.
  const guncelle = await magazaci.put(`/api/stores/${storeId}/products/${olustur.data.id}`, {
    name: "Galerili Test Ürünü",
    description: "Ek görselleri olan ürün.",
    price: "549.00",
    stock: 5,
    imageUrl: "/images/urunler/ssd.png",
    galleryUrls: panelUrun.galleryUrls,
    status: "active"
  });
  assert.equal(guncelle.status, 200, JSON.stringify(guncelle.data));
  assert.deepEqual(guncelle.data.galleryUrls, galeri);

  // Vitrin: ürün sayfası galeriyi görmeli, liste kartları görmemeli.
  const anon = new Client(app.base);
  const detay = await anon.get(`/api/products/${olustur.data.storeSlug ?? "teknoloji-deposu"}/${olustur.data.slug}`);
  assert.equal(detay.status, 200);
  assert.deepEqual(detay.data.galleryUrls, galeri);

  const liste = await anon.get(`/api/products?q=${encodeURIComponent("Galerili Test")}`);
  assert.equal(liste.data.items[0]?.galleryUrls, undefined, "kart galeriyi taşımamalı");

  // Sınırı aşan istek reddedilir.
  const asiri = await magazaci.post(`/api/stores/${storeId}/products`, {
    name: "Çok Görselli Ürün",
    description: "d",
    price: "10.00",
    stock: 1,
    imageUrl: "/images/urunler/ssd.png",
    galleryUrls: Array.from({ length: 6 }, (_, i) => `/images/g${i}.png`)
  });
  assert.equal(asiri.status, 400, JSON.stringify(asiri.data));
});

test("markalar listelenir, marka sayfası satıcılarını verir ve ürünler markaya göre süzülür", opts, async () => {
  const anon = new Client(app.base);

  const liste = await anon.get("/api/brands");
  assert.equal(liste.status, 200);
  assert.ok(liste.data.items.length > 0, "göç markaları oluşturmalı");

  // Ürünü olmayan marka LİSTELENMEZ: boş bir marka sayfasına götüren kart
  // kullanıcıya verilmiş boş bir sözdür.
  assert.ok(
    liste.data.items.every((marka: Row) => (marka.productCount as number) > 0),
    "ürünsüz marka listelenmemeli"
  );

  const ornek = liste.data.items.find((marka: Row) => marka.slug === "logitech") ?? liste.data.items[0];
  const detay = await anon.get(`/api/brands/${ornek.slug}`);
  assert.equal(detay.status, 200);
  assert.equal(detay.data.slug, ornek.slug);
  assert.ok(Array.isArray(detay.data.stores), "marka sayfası satıcılarını taşımalı");

  // "Onaylı satıcı" rozeti uydurma değil: mağaza yönetici onayıyla yayına
  // girdiği için burada her zaman true çıkar.
  assert.ok(
    detay.data.stores.every((magaza: Row) => magaza.approved === true),
    "vitrinde yalnızca onaylı mağazalar görünür"
  );

  // Marka filtresi: dönen her ürün gerçekten o markadan olmalı.
  const suzulmus = await anon.get(`/api/products?brand=${ornek.slug}&pageSize=60`);
  assert.equal(suzulmus.status, 200);
  assert.ok(suzulmus.data.items.length > 0, `${ornek.slug} ürünü dönmeli`);
  assert.ok(
    suzulmus.data.items.every((urun: Row) => urun.brandSlug === ornek.slug),
    "filtre başka markanın ürününü döndürmemeli"
  );

  assert.equal((await anon.get("/api/brands/boyle-bir-marka-yok")).status, 404);

  // Panel listesi brandId'yi TAŞIMALI: düzenleme formu ürünü bu listeden
  // dolduruyor, alan gelmezse kaydederken markayı siler.
  const magazaci = new Client(app.base);
  assert.ok((await magazaci.signIn("teknoloji@donanex.test", DEMO_PASSWORD)).ok);
  const storeId = (await magazaci.get("/api/me")).data.stores?.[0]?.id;
  const panel = await magazaci.get(`/api/stores/${storeId}/products?pageSize=60`);
  assert.ok(
    panel.data.items.some((urun: Row) => urun.brandId),
    "panel listesi markası olan ürünlerde brandId taşımalı"
  );
});

test("çoklu kategori seçimi birleşim döndürür", opts, async () => {
  const laptop = (await anon.get("/api/products?category=laptop")).data.total;
  const monitor = (await anon.get("/api/products?category=monitor")).data.total;
  assert.ok(laptop > 0 && monitor > 0, "demo veride iki kategori de dolu olmalı");

  // Aynı türden filtreler VEYA'lanır: toplam, ikisinin birleşimi kadar olmalı.
  const virgullu = await anon.get("/api/products?category=laptop,monitor");
  assert.equal(virgullu.data.total, laptop + monitor);

  // Tekrarlı parametre de aynı sonucu vermeli (Express bunu dizi olarak verir).
  const tekrarli = await anon.get("/api/products?category=laptop&category=monitor");
  assert.equal(tekrarli.data.total, virgullu.data.total);

  // Sıra önbellek anahtarını değiştirmemeli, sonuç aynı kalmalı.
  const tersSira = await anon.get("/api/products?category=monitor,laptop");
  assert.equal(tersSira.data.total, virgullu.data.total);

  // Tek değer biçimi korunuyor: kategori şeridi ve ürün kartları bunu kullanıyor.
  assert.equal((await anon.get("/api/products?category=laptop")).data.total, laptop);

  // Listenin içine enjeksiyon denemesi hiçbir şeyle eşleşmez, hata da vermez.
  const kotu = await anon.get(`/api/products?category=${encodeURIComponent("laptop','x') OR 1=1 --")}`);
  assert.equal(kotu.status, 200);
  assert.equal(kotu.data.total, 0);

  // Mağaza filtresi de çoklu çalışır.
  const magazalar = (await anon.get("/api/storefront/stores")).data.items ?? [];
  if (magazalar.length >= 2) {
    const ikisi = `${magazalar[0].slug},${magazalar[1].slug}`;
    const birlesim = await anon.get(`/api/products?store=${encodeURIComponent(ikisi)}`);
    const birinci = (await anon.get(`/api/products?store=${magazalar[0].slug}`)).data.total;
    const ikinci = (await anon.get(`/api/products?store=${magazalar[1].slug}`)).data.total;
    assert.equal(birlesim.data.total, birinci + ikinci);
  }
});

/* ------------------------------------------------------- izin alanları (scope) */

test("izin alanı: yalnız kimlik alan uygulama kullanıcı yönetici olsa da başka iş yapamaz", opts, async () => {
  const dar = new Client(app.base);
  assert.ok((await dar.signIn(ADMIN_EMAIL, ADMIN_PASSWORD, "openid profile")).ok);

  assert.equal((await dar.get("/api/me")).status, 200);
  assert.equal((await dar.get("/api/products?pageSize=1")).status, 200, "herkese açık uç etkilenmez");
  const bilgi = (await dar.get("/oauth/userinfo")).data;
  assert.ok(bilgi.name);
  assert.equal(bilgi.email, undefined, "istenmeyen e-posta verilmez");

  const magaza = (await app.pool.query("SELECT id FROM stores LIMIT 1")).rows[0].id;
  const urun = (await app.pool.query("SELECT id FROM products LIMIT 1")).rows[0].id;
  const kapali: [string, string, string][] = [
    ["get", "/api/admin/media", "admin"],
    ["get", "/api/ADMIN/media", "admin"],
    ["get", `/api/stores/${magaza}/media`, "store:manage"],
    ["post", `/api/urunler/${urun}/sorular/${urun}/yanit`, "store:manage"],
    ["get", "/api/cart", "shop"],
    ["post", "/api/orders", "shop"],
    ["get", "/api/me/orders", "shop"],
    ["get", "/api/me/security", "shop"],
    ["put", "/api/me/profile", "shop"],
    ["post", "/api/support/tickets", "shop"],
    ["post", `/api/urunler/${urun}/sorular`, "shop"]
  ];
  for (const [yontem, yol, alan] of kapali) {
    const yanit = await (yontem === "get" ? dar.get(yol) : yontem === "put" ? dar.put(yol, {}) : dar.post(yol, {}));
    assert.equal(yanit.status, 403, yol);
    assert.match(yanit.data.message, new RegExp(`"${alan}" izin alanı`), yol);
  }
  assert.equal((await new Client(app.base).get("/api/cart")).status, 200, "misafir sepeti etkilenmez");
});

/* ------------------------------------------------------- telefon uygulaması */

test("mobil istemci: JSON authorize, e-posta kodu, yenileme jetonu gövdede", opts, async () => {
  const telefon = new Client(app.base);
  const verifier = crypto.randomBytes(48).toString("base64url");
  const challenge = crypto.createHash("sha256").update(verifier).digest("base64url");
  const yetki =
    `/oauth/authorize?response_type=code&client_id=donanex-mobil` +
    `&redirect_uri=${encodeURIComponent("donanexmobil://giris")}&scope=${encodeURIComponent("openid profile email shop")}` +
    `&state=m1&code_challenge=${challenge}&code_challenge_method=S256`;

  // JSON isteyen 302 yerine adresi gövdede alır.
  const authorize = await telefon.get(yetki, { Accept: "application/json" });
  assert.equal(authorize.status, 200);
  const authRequestId = new URL(authorize.data.redirectTo, app.base).searchParams.get("auth");
  assert.ok(authRequestId, "giriş gerekiyor: bekleyen istek kimliği döner");

  // Mobil istemciye yönetim yetki alanı verilmez.
  const admin = await telefon.get(yetki.replace("shop", "shop admin"), { Accept: "application/json" });
  assert.ok(admin.status >= 400 || !String(admin.data.redirectTo ?? "").includes("code="), "admin kapsamı istenemez");

  const sira = app.outbox.messages.length;
  const parola = await telefon.post("/api/auth/sign-in", { email: "musteri@donanex.test", password: DEMO_PASSWORD, authRequestId });
  assert.equal(parola.data.verificationRequired, true);
  const dogrula = await telefon.post("/api/auth/sign-in/verify", {
    challengeId: parola.data.challengeId,
    code: await telefon.loginCode("musteri@donanex.test", sira),
    authRequestId
  });
  assert.equal(dogrula.status, 200);
  const donus = new URL(dogrula.data.redirectTo);
  assert.equal(donus.protocol, "donanexmobil:");
  assert.equal(donus.searchParams.get("state"), "m1");

  delete telefon.cookies.dnx_rt;
  const jeton = await telefon.form("/oauth/token", {
    grant_type: "authorization_code",
    code: donus.searchParams.get("code")!,
    redirect_uri: "donanexmobil://giris",
    client_id: "donanex-mobil",
    code_verifier: verifier
  });
  assert.equal(jeton.status, 200);
  assert.ok(jeton.data.access_token);
  assert.ok(jeton.data.refresh_token, "mobilde yenileme jetonu gövdede döner");
  assert.ok(!telefon.cookies.dnx_rt, "mobilde yenileme çerezi verilmez");

  // Alışveriş alanı uygulamanın kullandığı uçlara yeter; paneller web'de kalır.
  telefon.accessToken = jeton.data.access_token;
  for (const yol of ["/api/me", "/api/cart", "/api/me/orders", "/api/me/favorites", "/api/me/security", "/api/me/notifications/unread-count"]) {
    assert.equal((await telefon.get(yol)).status, 200, yol);
  }
  assert.match((await telefon.get("/api/admin/media")).data.message, /"admin" izin alanı/);

  const yenile = await new Client(app.base).form("/oauth/token", {
    grant_type: "refresh_token",
    refresh_token: jeton.data.refresh_token,
    client_id: "donanex-mobil"
  });
  assert.equal(yenile.status, 200);
  assert.ok(yenile.data.refresh_token, "döndürülen yeni jeton da gövdede");
  assert.notEqual(yenile.data.refresh_token, jeton.data.refresh_token);

  // Mobilin yenileme jetonu web istemcisi adına kullanılamaz.
  const capraz = await new Client(app.base).form("/oauth/token", {
    grant_type: "refresh_token",
    refresh_token: yenile.data.refresh_token,
    client_id: "donanex-web"
  });
  assert.ok(capraz.status >= 400, "jeton istemciye bağlı");
});

test("misafir sepeti çerez yerine X-Sepet başlığıyla da taşınır", opts, async () => {
  const product = await firstProduct(3);
  const telefon = new Client(app.base);

  const ekle = await telefon.post("/api/cart/items", { productId: product.id, quantity: 1 });
  assert.equal(ekle.status, 201);
  const sepet = ekle.headers.get("x-sepet");
  assert.match(sepet ?? "", /^[0-9a-f-]{36}$/, "yeni sepet kimliği başlıkta döner");

  delete telefon.cookies.dnx_cart;
  const oku = await telefon.get("/api/cart", { "X-Sepet": sepet! });
  assert.equal(oku.data.itemCount, 1, "başlıktaki kimlikle aynı sepet okunur");

  delete telefon.cookies.dnx_cart;
  const bozuk = await telefon.get("/api/cart", { "X-Sepet": "../../etc" });
  assert.equal(bozuk.status, 200);
  assert.equal(bozuk.data.itemCount ?? 0, 0, "bozuk kimlik yok sayılır");
});

/* ------------------------------------------------- misafir sepeti ve sipariş */

test("oturum açıkken tarayıcıda kalmış misafir sepeti kaybolmaz, kullanıcıya taşınır", opts, async () => {
  const product = await firstProduct(3);
  const email = `sessiz${Date.now()}@example.com`;
  await anon.post("/api/auth/register", { fullName: "Sessiz Giriş", email, password: "SessizGiris1" });

  // Misafirken sepete eklenmiş ürün (çerezde misafir sepeti).
  const misafir = new Client(app.base);
  await misafir.post("/api/cart/items", { productId: product.id, quantity: 2 });
  const misafirSepeti = misafir.cookies.dnx_cart;
  assert.ok(misafirSepeti);

  // Giriş adımı atlanmış gibi: oturum açık, çerez hâlâ duruyor.
  const tarayici = new Client(app.base);
  assert.ok((await tarayici.signIn(email, "SessizGiris1")).ok);
  tarayici.cookies.dnx_cart = misafirSepeti;

  const sepet = await tarayici.get("/api/cart");
  assert.equal(sepet.status, 200);
  assert.equal(sepet.data.itemCount, 2, "misafir sepetindeki ürün kullanıcıya geçti");
  assert.match(sepet.headers.get("set-cookie") ?? "", /dnx_cart=;.*Max-Age=0/, "misafir çerezi silinir");

  // Tekrar istekte ikinci kez eklenmez.
  tarayici.cookies.dnx_cart = misafirSepeti;
  assert.equal((await tarayici.get("/api/cart")).data.itemCount, 2, "aynı sepet iki kez taşınmaz");

  // Başkasının hesabına geçmiş sepet bir daha taşınamaz.
  const baska = new Client(app.base);
  assert.ok((await baska.signIn("musteri@donanex.test", DEMO_PASSWORD)).ok);
  const once = (await baska.get("/api/cart")).data.itemCount;
  baska.cookies.dnx_cart = misafirSepeti;
  assert.equal((await baska.get("/api/cart")).data.itemCount, once, "kullanıcıya bağlanmış sepet başkasına geçmez");
});

test("misafir sepet açabilir, sepet sunucuda tutulur", opts, async () => {
  const guest = new Client(app.base);
  const product = await firstProduct(3);

  const added = await guest.post("/api/cart/items", { productId: product.id, quantity: 2 });
  assert.equal(added.status, 201);
  assert.equal(added.data.itemCount, 2);
  assert.ok(guest.cookies.dnx_cart, "sepet kimliği HttpOnly çerezde taşınır");

  const cart = await guest.get("/api/cart");
  assert.equal(cart.data.items.length, 1);
  assert.equal(cart.data.items[0].storeSlug, product.storeSlug, "ürün bağlantısı için mağaza adresi döner");

  const tooMany = await guest.put(`/api/cart/items/${product.id}`, { quantity: 99 });
  assert.equal(tooMany.status, 409);

  const removed = await guest.delete(`/api/cart/items/${product.id}`);
  assert.equal(removed.data.itemCount, 0);
});

test("sepet başka bir tarayıcıdan okunamaz", opts, async () => {
  const guest = new Client(app.base);
  const product = await firstProduct();
  await guest.post("/api/cart/items", { productId: product.id, quantity: 1 });

  const other = new Client(app.base);
  assert.equal((await other.get("/api/cart")).data.itemCount, 0, "çerezi olmayan boş sepet görür");
});

test("misafir kayıt olmadan sipariş verebilir ve takip kodu alır", opts, async () => {
  const guest = new Client(app.base);
  const product = await firstProduct(2);
  const before = product.stock;

  const order = await placeGuestOrder(guest, product.id, 2);
  assert.equal(order.status, 201);
  assert.match(order.data.orderNumber, /^PZ-\d{4}-\d{6}$/);
  assert.match(order.data.trackingCode, /^[a-f0-9]{64}$/);
  assert.ok(order.data.registrationHint, "kayıt olabileceği hatırlatılır");
  assert.equal(await stockOf(product.id), before - 2, "stok ayrılır");

  const mail = await app.outbox.waitFor((message) => message.subject.includes(order.data.orderNumber));
  assert.ok(mail, "sipariş e-postası gönderilir");
  assert.ok(mail.text.includes(order.data.trackingCode), "misafire takip kodu yazılır");
});

test("istemciden gelen fiyat ve toplam yok sayılır", opts, async () => {
  const guest = new Client(app.base);
  const product = await firstProduct();
  await guest.post("/api/cart/items", { productId: product.id, quantity: 1, price: 1 });

  const order = await guest.post("/api/orders", { ...checkout(), total: 1, items: [{ productId: product.id, quantity: 99 }] });
  assert.equal(order.status, 201);
  assert.equal(order.data.total.cents, product.price.cents, "tutar sunucuda hesaplanır");
});

test("geçersiz sipariş girdileri reddedilir", opts, async () => {
  const guest = new Client(app.base);
  const product = await firstProduct();
  await guest.post("/api/cart/items", { productId: product.id, quantity: 1 });

  assert.equal((await guest.post("/api/orders", {})).status, 400);
  assert.equal((await guest.post("/api/orders", checkout({ contact: { email: "yok" } }))).status, 400);
  assert.equal((await new Client(app.base).post("/api/orders", checkout())).status, 400, "boş sepet");

  assert.equal((await guest.post("/api/cart/items", { productId: "1; DROP TABLE orders", quantity: 1 })).status, 400);
  assert.equal((await guest.post("/api/cart/items", { productId: product.id, quantity: -1 })).status, 400);
  assert.equal((await guest.post("/api/cart/items", { productId: product.id, quantity: 1.5 })).status, 400);
});

test("eş zamanlı siparişler stoğu aşamaz", opts, async () => {
  const owner = new Client(app.base);
  assert.ok((await owner.signIn("teknoloji@donanex.test", DEMO_PASSWORD)).ok);
  const me = await owner.get("/api/me");
  const storeId = me.data.stores[0].id;

  const created = await owner.post(`/api/stores/${storeId}/products`, {
    name: "Yarış Testi Ürünü",
    description: "Eş zamanlılık testi.",
    price: "10.00",
    stock: 3,
    imageUrl: "/images/urunler/ssd.png",
    status: "active"
  });
  const productId = created.data.id;

  /*
   * On istemci aynı anda son üç ürüne talip olur.
   *
   * Önce on sepetin HEPSİ dolduruluyor, siparişler ancak ondan sonra aynı anda
   * gönderiliyor. Önceden ekleme ve sipariş her istemcide art arda gidiyordu:
   * hızlı bir makinede (GitHub CI) bazı istemciler sepete eklemeye geç kalıp
   * stoğu zaten bitmiş buluyor, boş sepetle "sepetiniz boş" (400) alıyordu.
   * Bu doğru davranış ama testin ölçtüğü şey (eşzamanlı SİPARİŞTE stok
   * aşılmaz) değil; test bu yüzden ara sıra düşüyordu.
   */
  const clients = Array.from({ length: 10 }, () => new Client(app.base));
  const eklemeler = await Promise.all(clients.map((c) => c.post("/api/cart/items", { productId, quantity: 1 })));
  assert.ok(eklemeler.every((r) => r.status === 201), `bütün sepetler dolmalı: ${eklemeler.map((r) => r.status)}`);
  const attempts = await Promise.all(clients.map((c) => c.post("/api/orders", checkout())));

  const statuses = attempts.map((result) => result.status);
  const failures = attempts
    .filter((result) => result.status >= 500)
    .map((result) => JSON.stringify(result.data));
  assert.equal(statuses.filter((status) => status === 201).length, 3, `yalnızca stok kadar sipariş geçer: ${statuses}`);
  assert.ok(
    statuses.every((status) => status === 201 || status === 409),
    `her istek ya başarılı ya "stok yetersiz" olmalı, sunucu hatası olmamalı: ${statuses} :: ${failures}`
  );
  assert.equal(await stockOf(productId), 0);
});

/* ------------------------------------------------------- ödeme ve takip */

test("ödeme ve sipariş görüntüleme takip kodu ister", opts, async () => {
  const guest = new Client(app.base);
  const product = await firstProduct();
  const order = await placeGuestOrder(guest, product.id);
  const { orderId, trackingCode, orderNumber } = order.data;

  // Takip kodu olmadan: bulunamadı.
  assert.equal((await anon.post(`/api/orders/${orderId}/payment`, { outcome: "success" })).status, 404);
  assert.equal(
    (await anon.post(`/api/orders/${orderId}/payment`, { outcome: "success", trackingCode: "0".repeat(64) })).status,
    404
  );
  assert.equal((await anon.post("/api/orders/track", { orderNumber, trackingCode: "0".repeat(64) })).status, 404);

  const tracked = await anon.post("/api/orders/track", { orderNumber, trackingCode });
  assert.equal(tracked.status, 200);
  assert.equal(tracked.data.orderNumber, orderNumber);
  for (const leak of ["contactEmail", "contactPhone", "shippingAddress"]) {
    assert.equal(leak in tracked.data, false, `${leak} takip yanıtında dönmemeli`);
  }
});

test("ödeme bir kez işlenir, başarısız ödeme stoğu iade eder", opts, async () => {
  const product = await firstProduct(2);
  const before = product.stock;

  const first = new Client(app.base);
  const success = await placeGuestOrder(first, product.id);
  const paid = await first.post(`/api/orders/${success.data.orderId}/payment`, {
    outcome: "success",
    trackingCode: success.data.trackingCode
  });
  assert.equal(paid.data.status, "paid");
  assert.equal(paid.data.simulated, true);

  const again = await first.post(`/api/orders/${success.data.orderId}/payment`, {
    outcome: "success",
    trackingCode: success.data.trackingCode
  });
  assert.equal(again.status, 409, "ödeme ikinci kez işlenemez");

  const second = new Client(app.base);
  const failing = await placeGuestOrder(second, product.id);
  await second.post(`/api/orders/${failing.data.orderId}/payment`, {
    outcome: "failure",
    trackingCode: failing.data.trackingCode
  });
  assert.equal(await stockOf(product.id), before - 1, "başarısız ödemenin stoğu iade edilir");
});

/* --------------------------------------------------------- kayıt ve giriş */

test("kayıt misafir sepetini hesaba taşır", opts, async () => {
  const guest = new Client(app.base);
  const product = await firstProduct(2);
  await guest.post("/api/cart/items", { productId: product.id, quantity: 2 });

  const email = `yeni${Date.now()}@example.com`;
  const register = await guest.post("/api/auth/register", {
    fullName: "Yeni Üye",
    email,
    password: "YeniUye2026x",
    phone: "0555 123 45 67"
  });

  assert.equal(register.status, 201);
  assert.equal(register.data.mergedCartItems, 1, "misafir sepeti kaybolmaz");

  const signedIn = new Client(app.base);
  assert.ok((await signedIn.signIn(email, "YeniUye2026x")).ok);
  assert.equal((await signedIn.get("/api/cart")).data.itemCount, 2, "sepet hesapta duruyor");
});

test("kayıt kuralları ve yinelenen e-posta", opts, async () => {
  const email = `tekrar${Date.now()}@example.com`;
  const body = { fullName: "Ali Veli", email, password: "GucluParola1" };

  assert.equal((await anon.post("/api/auth/register", body)).status, 201);
  assert.equal((await anon.post("/api/auth/register", body)).status, 409);
  assert.equal((await anon.post("/api/auth/register", { ...body, email: `x${Date.now()}@e.co`, password: "kisa1" })).status, 400);
  assert.equal((await anon.post("/api/auth/register", { ...body, email: "gecersiz" })).status, 400);
});

test("hatalı giriş aynı mesajı döndürür ve oturum açmaz", opts, async () => {
  const wrongPassword = await new Client(app.base).signIn("musteri@donanex.test", "YanlisParola1");
  const unknownUser = await new Client(app.base).signIn("hicyok@example.com", "YanlisParola1");

  assert.equal(wrongPassword.ok, false);
  assert.equal(unknownUser.ok, false);
  assert.equal(wrongPassword.reason, unknownUser.reason, "kayıtlı e-posta ele verilmez");
});

test("süresi dolmuş giriş isteği işlemden ÖNCE reddedilir: hesap açılmaz, kod harcanmaz", opts, async () => {
  const olmayan = crypto.randomUUID();

  // Kayıt: hesap oluşmuyor, oturum çerezi yazılmıyor; aynı e-postayla tekrar denemek "kayıtlı" demiyor.
  const email = `suresi${Date.now()}@example.com`;
  const govde = { fullName: "Ali Veli", email, password: "GucluParola1" };
  const kayitci = new Client(app.base);
  const reddedilen = await kayitci.post("/api/auth/register", { ...govde, authRequestId: olmayan });
  assert.equal(reddedilen.status, 404);
  assert.equal(reddedilen.data.details?.reason, "auth_request_expired", "istemci nedeni tanıyabilmeli");
  assert.equal(kayitci.cookies.dnx_sso, undefined, "oturum açılmadı");
  assert.equal((await anon.post("/api/auth/register", govde)).status, 201, "hesap ilk denemede oluşmamıştı");

  // Parola adımı: e-postaya kod gitmiyor.
  const sira = Client.mailbox?.messages.length ?? 0;
  const parola = await new Client(app.base).post("/api/auth/sign-in", {
    email: "musteri@donanex.test",
    password: DEMO_PASSWORD,
    authRequestId: olmayan
  });
  assert.equal(parola.status, 404);
  assert.equal(parola.data.details?.reason, "auth_request_expired");
  await new Promise((r) => setTimeout(r, 300));
  assert.equal(
    Client.mailbox?.messages.slice(sira).filter((m) => m.to === "musteri@donanex.test").length,
    0,
    "kod e-postası gönderilmedi"
  );

  // Kod adımı: süresi dolmuş istekle reddedilen kod harcanmıyor, yeni istekle aynı kod geçiyor.
  const istemci = new Client(app.base);
  const authorize = await istemci.get(
    `/oauth/authorize?response_type=code&client_id=donanex-web&redirect_uri=${encodeURIComponent(REDIRECT_URI)}` +
      `&scope=openid&state=s&code_challenge=${"c".repeat(43)}&code_challenge_method=S256`
  );
  const authRequestId = new URL(header(authorize, "location"), app.base).searchParams.get("auth");
  const kodSira = Client.mailbox?.messages.length ?? 0;
  const adim = await istemci.post("/api/auth/sign-in", { email: "ahmet@donanex.test", password: DEMO_PASSWORD, authRequestId });
  assert.equal(adim.data.verificationRequired, true);
  const kod = await istemci.loginCode("ahmet@donanex.test", kodSira);

  const eski = await istemci.post("/api/auth/sign-in/verify", { challengeId: adim.data.challengeId, code: kod, authRequestId: olmayan });
  assert.equal(eski.status, 404);
  assert.equal(istemci.cookies.dnx_sso, undefined);

  const yeni = await istemci.post("/api/auth/sign-in/verify", { challengeId: adim.data.challengeId, code: kod, authRequestId });
  assert.equal(yeni.status, 200, "kod ilk denemede harcanmamıştı");
  assert.match(yeni.data.redirectTo, /[?&]code=/);
});

/* ----------------------------------------------------------- OAuth 2.1 */

test("yetkilendirme kodu akışı PKCE ile tamamlanır", opts, async () => {
  const client = new Client(app.base);
  const result = await client.signIn("musteri@donanex.test", DEMO_PASSWORD);

  assert.ok(result.ok, result.reason ?? "giris basarisiz");
  assert.ok(result.tokens.access_token);
  assert.ok(result.tokens.id_token, "openid istendiğinde id_token verilir");
  assert.equal(result.tokens.token_type, "Bearer");
  assert.equal(result.state, "test-state", "state geri döner");
  assert.ok(!result.tokens.refresh_token, "yenileme jetonu gövdede dönmez");
  assert.ok(client.cookies.dnx_rt, "yenileme jetonu HttpOnly çerezdedir");
});

/* ------------------------------------------------- giriş doğrulama kodu */

/** Parola adımını geçer; kodu ve challengeId'yi döndürür. */
async function parolaAdimi(client: Client, email: string, password: string) {
  const sira = app.outbox.messages.length;
  const yanit = await client.post("/api/auth/sign-in", { email, password });
  return { yanit, sira };
}

test("giriş kodu: parola doğruysa oturum açılmaz, kod e-postayla gelir ve tek kullanımlıktır", opts, async () => {
  const email = `kod${Date.now()}@example.com`;
  await anon.post("/api/auth/register", { fullName: "Kod Testi", email, password: "KodParola12" });
  // Kayıt e-postası kuyruktan geç geliyor; sayım ondan SONRA başlamalı.
  assert.ok(await app.outbox.waitFor((m) => m.to === email));

  // Yanlış parola: kod GİTMEZ (kutuyu başkası dolduramaz).
  const once = app.outbox.messages.length;
  assert.equal((await new Client(app.base).post("/api/auth/sign-in", { email, password: "Yanlis12345" })).status, 401);
  await new Promise((r) => setTimeout(r, 300));
  assert.equal(app.outbox.messages.slice(once).filter((m) => m.to === email).length, 0, "yanlış parolada e-posta gitmez");

  const client = new Client(app.base);
  const { yanit, sira } = await parolaAdimi(client, email, "KodParola12");
  assert.equal(yanit.status, 200);
  assert.equal(yanit.data.verificationRequired, true);
  assert.match(yanit.data.challengeId, /^[0-9a-f-]{36}$/);
  assert.match(yanit.data.maskedEmail, /^ko\*+@example\.com$/, "adres maskeli");
  assert.equal(yanit.data.user, undefined, "kod girilmeden kullanıcı dönmez");
  assert.ok(!client.cookies.dnx_sso, "kod girilmeden oturum çerezi verilmez");

  const mail = await app.outbox.waitFor((m) => m.to === email && m.subject === "Donanex giriş kodunuz", 5000, sira);
  assert.ok(mail, "kod e-postası gelir");
  const kod = await client.loginCode(email, sira);
  assert.match(kod ?? "", /^\d{6}$/);
  assert.ok(!mail!.subject.includes(kod!), "kod konu satırında görünmez");

  const yanlisKod = kod === "000000" ? "111111" : "000000";
  const yanlis = await client.post("/api/auth/sign-in/verify", { challengeId: yanit.data.challengeId, code: yanlisKod });
  assert.equal(yanlis.status, 401);
  assert.match(yanlis.data.message, /4 deneme/);

  const dogru = await client.post("/api/auth/sign-in/verify", { challengeId: yanit.data.challengeId, code: `${kod!.slice(0, 3)} ${kod!.slice(3)}` });
  assert.equal(dogru.status, 200, "boşluklu yapıştırılan kod da geçer");
  assert.equal(dogru.data.user.email, email);
  assert.ok(client.cookies.dnx_sso, "kod doğrulanınca oturum açılır");
  assert.ok(!client.cookies.dnx_dev, "hatırla seçilmediyse cihaz çerezi yok");

  const tekrar = await new Client(app.base).post("/api/auth/sign-in/verify", { challengeId: yanit.data.challengeId, code: kod });
  assert.equal(tekrar.status, 401, "aynı kod ikinci kez kullanılamaz");
});

test("giriş kodu: 5 hatalı denemeden sonra kod ölür; yeniden gönderim beklemeli", opts, async () => {
  const email = `kilit${Date.now()}@example.com`;
  await anon.post("/api/auth/register", { fullName: "Kilit Testi", email, password: "KilitParola1" });
  const client = new Client(app.base);
  const { yanit, sira } = await parolaAdimi(client, email, "KilitParola1");
  const kod = await client.loginCode(email, sira);
  const yanlisKod = kod === "000000" ? "111111" : "000000";

  // Hemen yeniden gönderim: 30 sn dolmadı.
  const erken = await client.post("/api/auth/sign-in/resend", { challengeId: yanit.data.challengeId });
  assert.equal(erken.status, 409);
  assert.match(erken.data.message, /saniye/);
  assert.equal((await client.post("/api/auth/sign-in/resend", { challengeId: crypto.randomUUID() })).status, 401);

  const mesajlar = [];
  for (let i = 0; i < 5; i++) {
    const r = await client.post("/api/auth/sign-in/verify", { challengeId: yanit.data.challengeId, code: yanlisKod });
    assert.equal(r.status, 401);
    mesajlar.push(r.data.message);
  }
  assert.match(mesajlar[3], /1 deneme/);
  assert.match(mesajlar[4], /Çok fazla/);

  const gec = await client.post("/api/auth/sign-in/verify", { challengeId: yanit.data.challengeId, code: kod });
  assert.equal(gec.status, 401, "kilitlenen kod doğru girilse de geçmez");

  // Bozuk girdiler 500 değil 401.
  assert.equal((await client.post("/api/auth/sign-in/verify", { challengeId: "x", code: "123456" })).status, 401);
  assert.equal((await client.post("/api/auth/sign-in/verify", { challengeId: yanit.data.challengeId, code: 123456 })).status, 401);
});

test("kod denemesi hesap başına sınırlı: girişi yinelemek yeni hak kazandırmaz", opts, async () => {
  const email = `kodsinir${Date.now()}@example.com`;
  await anon.post("/api/auth/register", { fullName: "Kod Sınırı", email, password: "SinirParola1" });

  for (let giris = 0; giris < 3; giris++) {
    const client = new Client(app.base);
    const { yanit, sira } = await parolaAdimi(client, email, "SinirParola1");
    const kod = await client.loginCode(email, sira);
    const yanlisKod = kod === "000000" ? "111111" : "000000";
    for (let i = 0; i < 5; i++) {
      const r = await client.post("/api/auth/sign-in/verify", { challengeId: yanit.data.challengeId, code: yanlisKod });
      assert.equal(r.status, 401);
    }
  }

  const client = new Client(app.base);
  const { yanit, sira } = await parolaAdimi(client, email, "SinirParola1");
  const kod = await client.loginCode(email, sira);
  const engel = await client.post("/api/auth/sign-in/verify", { challengeId: yanit.data.challengeId, code: kod });
  assert.equal(engel.status, 429, "15 yanlıştan sonra doğru kod da geçmez");
  assert.match(engel.data.message, /parolanızı sıfırlayın/);
});

test("bu cihazı hatırla: aynı tarayıcıda kod sorulmaz, başka hesaba geçmez, parola değişince düşer", opts, async () => {
  const email = `cihaz${Date.now()}@example.com`;
  await anon.post("/api/auth/register", { fullName: "Cihaz Testi", email, password: "CihazParola1" });

  const tarayici = new Client(app.base);
  const { yanit, sira } = await parolaAdimi(tarayici, email, "CihazParola1");
  const kod = await tarayici.loginCode(email, sira);
  const dogru = await tarayici.post("/api/auth/sign-in/verify", {
    challengeId: yanit.data.challengeId,
    code: kod,
    rememberDevice: true
  });
  assert.equal(dogru.status, 200);
  assert.ok(tarayici.cookies.dnx_dev, "cihaz çerezi verilir");
  assert.match(header(dogru, "set-cookie"), /dnx_dev=[^;]+;.*HttpOnly.*Path=\/api\/auth/, "HttpOnly ve yalnız giriş yolunda");

  const ikinci = await tarayici.post("/api/auth/sign-in", { email, password: "CihazParola1" });
  assert.equal(ikinci.status, 200);
  assert.equal(ikinci.data.verificationRequired, undefined, "güvenilen cihazda kod sorulmaz");
  assert.equal(ikinci.data.user.email, email);

  // Parola yine şart: çerez parolanın yerini tutmaz.
  assert.equal((await tarayici.post("/api/auth/sign-in", { email, password: "Yanlis12345" })).status, 401);

  // Aynı tarayıcıda başka hesap: çerez onun için geçmez.
  const baska = await tarayici.post("/api/auth/sign-in", { email: "musteri@donanex.test", password: DEMO_PASSWORD });
  assert.equal(baska.data.verificationRequired, true, "çerez yalnız kendi kullanıcısı için geçer");

  // Parola değişince güvenilen cihazlar silinir.
  const oturum = new Client(app.base);
  assert.ok((await oturum.signIn(email, "CihazParola1")).ok);
  assert.equal((await oturum.put("/api/me/password", { currentPassword: "CihazParola1", newPassword: "YeniCihaz12" })).status, 200);
  const sonra = await tarayici.post("/api/auth/sign-in", { email, password: "YeniCihaz12" });
  assert.equal(sonra.data.verificationRequired, true, "parola değişince cihaz güveni düşer");
});

test("sistem yöneticisinden kod her girişte istenir; hatırlanan cihaz ve eski oturum geçmez", opts, async () => {
  const admin = new Client(app.base);
  assert.ok((await admin.signIn(ADMIN_EMAIL, ADMIN_PASSWORD)).ok);
  const email = `ikiadim${Date.now()}@example.com`;
  const parola = "IkiAdim2026";
  await anon.post("/api/auth/register", { fullName: "İki Adım", email, password: parola });
  const id = (await admin.get(`/api/admin/users?q=${encodeURIComponent(email)}`)).data.items[0].id;
  const kodla = async (kisi: Client) => {
    const { yanit, sira } = await parolaAdimi(kisi, email, parola);
    return kisi.post("/api/auth/sign-in/verify", { challengeId: yanit.data.challengeId, code: await kisi.loginCode(email, sira), rememberDevice: true });
  };

  // Rol verilmeden önce: cihaz hatırlanır, oturum açıktır.
  const tarayici = new Client(app.base);
  assert.equal((await kodla(tarayici)).status, 200);
  assert.equal((await tarayici.post("/api/auth/sign-in", { email, password: parola })).data.verificationRequired, undefined);
  const oturum = new Client(app.base);
  assert.ok((await oturum.signIn(email, parola)).ok);
  assert.equal((await oturum.get("/api/me")).status, 200);

  assert.equal((await admin.post(`/api/admin/users/${id}/roles`, { roleCode: "SYSTEM_ADMIN" })).status, 200);
  assert.equal((await oturum.get("/api/me")).status, 401, "eski oturum kapanır");
  const dusen = await parolaAdimi(tarayici, email, parola);
  assert.equal(dusen.yanit.data.verificationRequired, true, "hatırlanan cihaz düşer");
  // Bu kodun e-postası beklenir ki sonraki giriş onu kendi kodu sanmasın.
  await tarayici.loginCode(email, dusen.sira);

  // Yönetici "hatırla" dese de cihaz kaydedilmez; elle eklenmiş kayıt da kodu atlatmaz.
  const yeni = new Client(app.base);
  const giris = await kodla(yeni);
  assert.equal(giris.status, 200);
  assert.doesNotMatch(header(giris, "set-cookie") ?? "", /dnx_dev=[^;]/);
  assert.equal((await app.pool.query("SELECT COUNT(*)::int AS n FROM trusted_devices WHERE user_id = $1", [id])).rows[0].n, 0);

  await admin.post(`/api/admin/users/${id}/roles`, { roleCode: "SYSTEM_ADMIN", revoke: true });
  const eski = new Client(app.base);
  await kodla(eski);
  await app.pool.query("INSERT INTO user_roles (user_id, role_code) VALUES ($1, 'SYSTEM_ADMIN')", [id]);
  assert.equal((await eski.post("/api/auth/sign-in", { email, password: parola })).data.verificationRequired, true);
  await app.pool.query("DELETE FROM user_roles WHERE user_id = $1 AND role_code = 'SYSTEM_ADMIN'", [id]);
});

test("PKCE doğrulayıcısı olmadan kod jetona çevrilemez", opts, async () => {
  const client = new Client(app.base);
  const verifier = crypto.randomBytes(48).toString("base64url");
  const challenge = crypto.createHash("sha256").update(verifier).digest("base64url");

  const authorize = await client.get(
    `/oauth/authorize?response_type=code&client_id=donanex-web&redirect_uri=${encodeURIComponent(REDIRECT_URI)}` +
      `&scope=openid&state=s&code_challenge=${challenge}&code_challenge_method=S256`
  );
  const authRequestId = new URL(header(authorize, "location"), app.base).searchParams.get("auth");
  const sira = app.outbox.messages.length;
  const parola = await client.post("/api/auth/sign-in", {
    email: "musteri@donanex.test",
    password: DEMO_PASSWORD,
    authRequestId
  });
  const signIn = await client.post("/api/auth/sign-in/verify", {
    challengeId: parola.data.challengeId,
    code: await client.loginCode("musteri@donanex.test", sira),
    authRequestId
  });
  const code = new URL(signIn.data.redirectTo).searchParams.get("code");
  assert.ok(code !== null, "yonlendirmede yetkilendirme kodu yok");

  const wrongVerifier = await client.form("/oauth/token", {
    grant_type: "authorization_code",
    code,
    redirect_uri: REDIRECT_URI,
    client_id: "donanex-web",
    code_verifier: crypto.randomBytes(48).toString("base64url")
  });
  assert.equal(wrongVerifier.status, 400);
  assert.equal(wrongVerifier.data.error, "invalid_request");

  // Doğru doğrulayıcı da artık çalışmaz: kod tek kullanımlıktır.
  const retry = await client.form("/oauth/token", {
    grant_type: "authorization_code",
    code,
    redirect_uri: REDIRECT_URI,
    client_id: "donanex-web",
    code_verifier: verifier
  });
  assert.ok(retry.status >= 400, "tüketilen kod yeniden kullanılamaz");
});

test("giriş sayfasına yönlendirme göreli: PUBLIC_URL başka (ölü tünel) olsa da kullanıcı kendi adresinde kalır", opts, async () => {
  const client = new Client(app.base);
  const authorize = await client.get(
    `/oauth/authorize?response_type=code&client_id=donanex-web&redirect_uri=${encodeURIComponent(REDIRECT_URI)}` +
      `&scope=openid&state=g&code_challenge=${"b".repeat(43)}&code_challenge_method=S256`
  );
  assert.equal(authorize.status, 302);
  const konum = header(authorize, "location");
  assert.match(konum, /^\/giris\?auth=[0-9a-f-]{36}$/, "mutlak PUBLIC_URL değil, göreli adres");
});

test("prompt=login açık oturumu yok sayar ve kimliği yeniden sorar", opts, async () => {
  const client = new Client(app.base);
  assert.ok((await client.signIn("musteri@donanex.test", DEMO_PASSWORD)).ok);
  assert.ok(client.cookies.dnx_sso, "tarayıcı oturumu açık");

  const yol =
    `/oauth/authorize?response_type=code&client_id=donanex-web&redirect_uri=${encodeURIComponent(REDIRECT_URI)}` +
    `&scope=openid&state=p&code_challenge=${"c".repeat(43)}&code_challenge_method=S256`;

  const sessiz = header(await client.get(yol), "location");
  assert.match(sessiz, /[?&]code=/, "prompt yoksa açık oturumla kod doğrudan verilir");

  const yeniden = header(await client.get(`${yol}&prompt=login`), "location");
  assert.match(yeniden, /^\/giris\?auth=/, "prompt=login giriş ekranına gönderir");
});

test("authorize geçersiz istekleri reddeder", opts, async () => {
  const base = `/oauth/authorize?response_type=code&client_id=donanex-web&scope=openid&code_challenge_method=S256&code_challenge=${"a".repeat(43)}`;

  const badRedirect = await anon.get(`${base}&redirect_uri=${encodeURIComponent("https://evil.test/callback")}`);
  assert.equal(badRedirect.status, 400, "kayıtlı olmayan redirect_uri reddedilir");
  assert.equal(badRedirect.headers.get("location"), null, "doğrulanmadan yönlendirme yapılmaz");

  const plain = await anon.get(
    `/oauth/authorize?response_type=code&client_id=donanex-web&redirect_uri=${encodeURIComponent(REDIRECT_URI)}&scope=openid&code_challenge=x&code_challenge_method=plain`
  );
  assert.equal(plain.status, 400, "düz PKCE kabul edilmez");

  const token = await anon.get(
    `/oauth/authorize?response_type=token&client_id=donanex-web&redirect_uri=${encodeURIComponent(REDIRECT_URI)}&scope=openid&code_challenge_method=S256&code_challenge=${"a".repeat(43)}`
  );
  assert.equal(token.status, 400, "örtük akış kapalı");

  const unknownClient = await anon.get(`${base.replace("donanex-web", "uydurma")}&redirect_uri=${encodeURIComponent(REDIRECT_URI)}`);
  assert.equal(unknownClient.status, 400);
});

test("yenileme jetonu döner ve tekrar kullanımı oturumu kapatır", opts, async () => {
  const client = new Client(app.base);
  assert.ok((await client.signIn("ahmet@donanex.test", DEMO_PASSWORD)).ok);
  const stolen = client.cookies.dnx_rt;

  const refreshed = await client.form("/oauth/token", { grant_type: "refresh_token", client_id: "donanex-web" });
  assert.equal(refreshed.status, 200);
  assert.ok(refreshed.data.access_token);
  assert.notEqual(client.cookies.dnx_rt, stolen, "yenileme jetonu döndürülür");

  const digerCihaz = new Client(app.base);
  assert.ok((await digerCihaz.signIn("ahmet@donanex.test", DEMO_PASSWORD)).ok);
  client.accessToken = refreshed.data.access_token;
  assert.equal((await client.get("/api/me")).status, 200);

  // Çalınan eski jeton kullanılırsa tüm zincir iptal edilir.
  const thief = new Client(app.base);
  const reuse = await thief.form("/oauth/token", {
    grant_type: "refresh_token",
    client_id: "donanex-web",
    refresh_token: stolen
  });
  assert.equal(reuse.status, 401);
  assert.equal((await client.get("/api/me")).status, 401, "o oturumun erişim jetonu da hemen düşer");
  assert.equal((await digerCihaz.get("/api/me")).status, 200, "diğer cihazın oturumu açık kalır");

  const afterReuse = await client.form("/oauth/token", { grant_type: "refresh_token", client_id: "donanex-web" });
  assert.equal(afterReuse.status, 401, "hırsızlık tespit edilince aile iptal edilir");
});

test("aynı yenileme jetonuyla eşzamanlı istekler tek bir yeni jeton üretir", opts, async () => {
  const client = new Client(app.base);
  assert.ok((await client.signIn("ahmet@donanex.test", DEMO_PASSWORD)).ok);
  const jeton = client.cookies.dnx_rt;
  const yanitlar = await Promise.all(
    Array.from({ length: 8 }, () =>
      new Client(app.base).form("/oauth/token", { grant_type: "refresh_token", client_id: "donanex-web", refresh_token: jeton })
    )
  );
  assert.equal(
    yanitlar.filter((y) => y.status === 200).length,
    1,
    "döndürme tek kullanımlık: " + yanitlar.map((y) => y.status).join(",")
  );
  assert.ok(yanitlar.every((y) => y.status === 200 || y.status === 401));
});

test("çıkış oturumu sunucuda iptal eder", opts, async () => {
  const client = new Client(app.base);
  await client.signIn("musteri@donanex.test", DEMO_PASSWORD);
  const stolenRefresh = client.cookies.dnx_rt;

  assert.equal((await client.get("/api/me")).status, 200);
  await client.post("/api/auth/sign-out");

  const thief = new Client(app.base);
  const reuse = await thief.form("/oauth/token", {
    grant_type: "refresh_token",
    client_id: "donanex-web",
    refresh_token: stolenRefresh
  });
  assert.equal(reuse.status, 401, "çalınmış jeton çıkıştan sonra işe yaramaz");
  assert.ok(client.accessToken);
  assert.equal((await client.get("/api/me")).status, 401, "erişim jetonu da çıkışta hemen düşer");
});

test("çıkış: tek cihazdan çıkış diğerini etkilemez, her yerden çıkış hepsinin jetonunu düşürür", opts, async () => {
  const [a, b, c] = [new Client(app.base), new Client(app.base), new Client(app.base)];
  for (const x of [a, b, c]) assert.ok((await x.signIn("musteri@donanex.test", DEMO_PASSWORD)).ok);
  await a.post("/api/auth/sign-out");
  assert.equal((await a.get("/api/me")).status, 401);
  assert.equal((await b.get("/api/me")).status, 200, "diğer cihaz açık kalır");
  await b.post("/api/auth/sign-out", { everywhere: true });
  assert.equal((await b.get("/api/me")).status, 401);
  assert.equal((await c.get("/api/me")).status, 401, "her yerden çıkış diğer cihazı da düşürür");
});

test("jeton olmadan ve sahte jetonla korunan uçlara girilemez", opts, async () => {
  for (const path of ["/api/me", "/api/me/orders", "/api/admin/dashboard", "/api/me/addresses"]) {
    assert.equal((await anon.get(path)).status, 401, path);
  }

  const forged = new Client(app.base);
  forged.accessToken = "sahte.jeton.degeri";
  assert.equal((await forged.get("/api/me")).status, 401);
});

/* ------------------------------------------------- rol ve yetki sınırları */

test("müşteri yönetim ve mağaza panellerine giremez", opts, async () => {
  const customer = new Client(app.base);
  assert.ok((await customer.signIn("musteri@donanex.test", DEMO_PASSWORD)).ok);

  const me = await customer.get("/api/me");
  assert.deepEqual(me.data.roles, ["CUSTOMER"]);
  assert.equal(me.data.isSystemAdmin, false);
  assert.deepEqual(me.data.stores, []);

  const stores = await anon.get("/api/storefront/stores");
  const storeId = (await new Client(app.base).get("/api/storefront/stores")).data.items[0].id;

  assert.equal((await customer.get("/api/admin/dashboard")).status, 403);
  assert.equal((await customer.get("/api/admin/users")).status, 403);
  assert.equal((await customer.get(`/api/stores/${storeId}/products`)).status, 403);
  assert.equal((await customer.get(`/api/stores/${storeId}/products/00000000-0000-4000-8000-000000000000`)).status, 403);
  assert.equal((await customer.post(`/api/stores/${storeId}/products`, {})).status, 403);
  assert.ok(stores.data.items.length > 0);
});

test("mağaza sahibi yalnızca kendi mağazasını yönetir", opts, async () => {
  const owner = new Client(app.base);
  assert.ok((await owner.signIn("teknoloji@donanex.test", DEMO_PASSWORD)).ok);

  const me = await owner.get("/api/me");
  assert.deepEqual(me.data.roles, ["CUSTOMER", "STORE_OWNER"].filter((role) => me.data.roles.includes(role)));
  const myStore = me.data.stores[0];
  assert.ok(myStore);

  const allStores = (await anon.get("/api/storefront/stores")).data.items;
  const foreign = allStores.find((store: Row) => store.id !== myStore.id);

  assert.equal((await owner.get(`/api/stores/${myStore.id}/products`)).status, 200);
  assert.equal((await owner.get(`/api/stores/${foreign.id}/products`)).status, 403);
  assert.equal((await owner.get(`/api/stores/${foreign.id}/orders`)).status, 403);
  assert.equal((await owner.get(`/api/stores/${foreign.id}/dashboard`)).status, 403);
  assert.equal(
    (await owner.post(`/api/stores/${foreign.id}/products`, {
      name: "x",
      description: "d",
      price: "1",
      stock: 1,
      imageUrl: "/images/a.png"
    })).status,
    403,
    "başka mağazaya ürün eklenemez"
  );
  assert.equal((await owner.get("/api/admin/users")).status, 403);
});

test("mağaza çalışanı ürün işler ama mağaza ayarlarına dokunamaz", opts, async () => {
  const staff = new Client(app.base);
  assert.ok((await staff.signIn("calisan@donanex.test", DEMO_PASSWORD)).ok);

  const me = await staff.get("/api/me");
  const storeId = me.data.stores[0].id;

  assert.equal((await staff.get(`/api/stores/${storeId}/products`)).status, 200);
  assert.equal((await staff.get(`/api/stores/${storeId}/orders`)).status, 200);
  assert.equal((await staff.put(`/api/stores/${storeId}`, {})).status, 403, "mağaza ayarı değiştiremez");
  assert.equal((await staff.get(`/api/stores/${storeId}/members`)).status, 403, "çalışan yönetemez");
});

/* ------------------------------------------------------- mağaza paneli */

test("mağaza ürün yaşam döngüsünü yönetir", opts, async () => {
  const owner = new Client(app.base);
  await owner.signIn("oyuncu@donanex.test", DEMO_PASSWORD);
  const storeId = (await owner.get("/api/me")).data.stores[0].id;

  const body = {
    name: "Panel Testi Ürünü",
    description: "Entegrasyon testinde eklendi.",
    price: "149.90",
    stock: 4,
    imageUrl: "/images/urunler/ssd.png",
    status: "draft"
  };

  const created = await owner.post(`/api/stores/${storeId}/products`, body);
  assert.equal(created.status, 201);
  assert.equal(created.data.status, "draft");

  // Taslak ürün vitrinde görünmez.
  assert.equal((await anon.get(`/api/products?q=Panel Testi`)).data.total, 0);

  await owner.patch(`/api/stores/${storeId}/products/${created.data.id}/status`, { status: "active" });
  assert.equal((await anon.get(`/api/products?q=Panel Testi`)).data.total, 1, "yayına alınınca vitrinde görünür");

  const updated = await owner.put(`/api/stores/${storeId}/products/${created.data.id}`, { ...body, stock: 9, status: "active" });
  assert.equal(updated.data.stock, 9);

  assert.equal(
    (await owner.post(`/api/stores/${storeId}/products`, { ...body, imageUrl: "javascript:alert(1)" })).status,
    400,
    "zararlı görsel adresi reddedilir"
  );

  const deleted = await owner.delete(`/api/stores/${storeId}/products/${created.data.id}`);
  assert.equal(deleted.data.archived, false, "hiç satılmamış ürün silinir");
  assert.equal((await owner.delete(`/api/stores/${storeId}/products/${created.data.id}`)).status, 404);
});

test("satılmış ürün silinmez, arşivlenir", opts, async () => {
  const owner = new Client(app.base);
  await owner.signIn("oyuncu@donanex.test", DEMO_PASSWORD);
  const storeId = (await owner.get("/api/me")).data.stores[0].id;

  const created = await owner.post(`/api/stores/${storeId}/products`, {
    name: "Satılmış Ürün",
    description: "Sipariş sonrası arşivlenir.",
    price: "99.00",
    stock: 5,
    imageUrl: "/images/urunler/ssd.png",
    status: "active"
  });

  await placeGuestOrder(new Client(app.base), created.data.id);

  const deleted = await owner.delete(`/api/stores/${storeId}/products/${created.data.id}`);
  assert.equal(deleted.data.archived, true, "sipariş geçmişi korunur");
  assert.equal((await anon.get("/api/products?q=Satılmış Ürün")).data.total, 0, "arşivli ürün vitrinde yok");
  const denetim = await app.pool.query("SELECT actor_user_id FROM audit_log WHERE action = 'product.archived' AND resource_id = $1", [created.data.id]);
  assert.equal(denetim.rows.length, 1, "silme isteğiyle arşivleme işlem kaydına düşer");
  assert.ok(denetim.rows[0].actor_user_id, "yapan kişi kayıtlı");
});

test("vitrin kategori sayısı askıdaki mağazanın ürünlerini saymaz", opts, async () => {
  const admin = new Client(app.base);
  assert.ok((await admin.signIn(ADMIN_EMAIL, ADMIN_PASSWORD)).ok);
  const { rows } = await app.pool.query(
    `SELECT p.store_id, p.category_id, COUNT(*)::int AS n FROM products p
     JOIN stores s ON s.id = p.store_id AND s.status = 'active' JOIN categories c ON c.id = p.category_id AND c.status = 'active'
     WHERE p.status = 'active' GROUP BY 1, 2 ORDER BY n DESC LIMIT 1`
  );
  const { store_id: magaza, category_id: kategori, n } = rows[0];
  const sayi = async () => (await anon.get("/api/categories")).data.items.find((k: Row) => k.id === kategori).productCount as number;
  const durum = async (status: string) =>
    assert.equal((await admin.request("PATCH", `/api/admin/stores/${magaza}/status`, { status, reason: "Sayım testi" })).status, 200, status);
  const once = await sayi();
  await durum("suspended");
  try {
    assert.equal(await sayi(), once - n);
  } finally {
    await durum("active");
  }
  assert.equal(await sayi(), once);
});

test("CSV toplu içe aktarma hep ya da hiç çalışır", opts, async () => {
  const owner = new Client(app.base);
  await owner.signIn("komponent@donanex.test", DEMO_PASSWORD);
  const storeId = (await owner.get("/api/me")).data.stores[0].id;
  const before = (await owner.get(`/api/stores/${storeId}/products`)).data.total;

  const broken = await owner.post(`/api/stores/${storeId}/products/bulk`, {
    products: [{ name: "Geçerli", price: 10 }, { name: "", price: 5 }]
  });
  assert.equal(broken.status, 400);
  assert.match(broken.data.message, /3\. satır/, "hatalı satır numarası bildirilir");
  assert.equal((await owner.get(`/api/stores/${storeId}/products`)).data.total, before, "hiçbiri eklenmez");

  const ok = await owner.post(`/api/stores/${storeId}/products/bulk`, {
    products: [{ name: "CSV Ürün 1", price: 10 }, { name: "CSV Ürün 2", price: 20, stock: 4 }]
  });
  assert.equal(ok.data.count, 2);
  assert.equal((await owner.get(`/api/stores/${storeId}/products`)).data.total, before + 2);
});

test("mağaza siparişi hazırlar, kargolar ve müşteri bilgilendirilir", opts, async () => {
  const owner = new Client(app.base);
  await owner.signIn("oyuncu@donanex.test", DEMO_PASSWORD);
  const storeId = (await owner.get("/api/me")).data.stores[0].id;

  const products = (await owner.get(`/api/stores/${storeId}/products?status=active`)).data.items;
  const product = products.find((item: Row) => item.stock > 0);

  const guest = new Client(app.base);
  const order = await placeGuestOrder(guest, product.id);
  await guest.post(`/api/orders/${order.data.orderId}/payment`, {
    outcome: "success",
    trackingCode: order.data.trackingCode
  });

  const list = await owner.get(`/api/stores/${storeId}/orders?q=${order.data.orderNumber}`);
  assert.equal(list.data.total, 1);
  const packageId = list.data.items[0].packageId;

  assert.equal((await owner.patch(`/api/stores/${storeId}/orders/${packageId}/status`, { status: "delivered" })).status, 409, "basamak atlanamaz");
  assert.equal((await owner.patch(`/api/stores/${storeId}/orders/${packageId}/status`, { status: "preparing" })).status, 200);

  const shipping = await owner.patch(`/api/stores/${storeId}/orders/${packageId}/shipping`, {
    carrier: "Yurtiçi Kargo",
    trackingNumber: "YK-123",
    trackingUrl: "https://kargo.test/YK-123"
  });
  assert.equal(shipping.data.trackingNumber, "YK-123");
  assert.equal(
    (await owner.patch(`/api/stores/${storeId}/orders/${packageId}/shipping`, { trackingUrl: "javascript:alert(1)" })).status,
    400
  );

  await owner.patch(`/api/stores/${storeId}/orders/${packageId}/status`, { status: "shipped" });

  const tracked = await anon.post("/api/orders/track", {
    orderNumber: order.data.orderNumber,
    trackingCode: order.data.trackingCode
  });
  assert.equal(tracked.data.packages[0].status, "shipped");
  assert.equal(tracked.data.packages[0].trackingNumber, "YK-123");
  assert.equal(tracked.data.packages[0].trackingUrl, "https://kargo.test/YK-123", "elle girilen bağlantı korunur");

  // Bağlantı boş bırakılırsa firma ve takip numarasından üretilir ve müşteriye görünür.
  const uretilen = await owner.patch(`/api/stores/${storeId}/orders/${packageId}/shipping`, { carrier: "Aras Kargo", trackingNumber: "AR-77123" });
  assert.equal(uretilen.status, 200, JSON.stringify(uretilen.data));
  const izle = await anon.post("/api/orders/track", { orderNumber: order.data.orderNumber, trackingCode: order.data.trackingCode });
  assert.equal(izle.data.packages[0].trackingUrl, "https://kargotakip.araskargo.com.tr/mainpage.aspx?code=AR-77123");
});

test("kargo bilgisi yalnızca ödenmiş ve yolculuğu bitmemiş pakette değişir", opts, async () => {
  const owner = new Client(app.base);
  await owner.signIn("oyuncu@donanex.test", DEMO_PASSWORD);
  const storeId = (await owner.get("/api/me")).data.stores[0].id;
  const product = (await owner.get(`/api/stores/${storeId}/products?status=active`)).data.items.find((u: Row) => u.stock > 2);
  const siparis = async (ode: boolean) => {
    const guest = new Client(app.base);
    const { data } = await placeGuestOrder(guest, product.id);
    if (ode) await guest.post(`/api/orders/${data.orderId}/payment`, { outcome: "success", trackingCode: data.trackingCode });
    return data.orderNumber as string;
  };
  const yol = (no: string) => `/api/stores/${storeId}/orders/${no}`;
  const kargola = async (no: string, trackingNumber: string) => (await owner.patch(`${yol(no)}/shipping`, { carrier: "UPS", trackingNumber })).status;
  const ilerlet = async (no: string, status: string) => assert.equal((await owner.patch(`${yol(no)}/status`, { status })).status, 200, status);

  assert.equal(await kargola(await siparis(false), "ILK-1"), 409, "ödenmemiş sipariş");

  const teslim = await siparis(true);
  assert.equal(await kargola(teslim, "ILK-1"), 200);
  await ilerlet(teslim, "preparing");
  await ilerlet(teslim, "shipped");
  assert.equal(await kargola(teslim, "DUZELTME-2"), 200, "yoldaki paketin numarası düzeltilebilir");
  await ilerlet(teslim, "delivered");
  assert.equal(await kargola(teslim, "SONRADAN-3"), 409, "teslim edilmiş paket");
  assert.equal((await owner.get(yol(teslim))).data.trackingNumber, "DUZELTME-2");
  await ilerlet(teslim, "refunded");
  assert.equal(await kargola(teslim, "SONRADAN-3"), 409, "iade edilmiş paket");

  const iptal = await siparis(true);
  await ilerlet(iptal, "cancelled");
  assert.equal(await kargola(iptal, "SONRADAN-3"), 409, "iptal edilmiş paket");
});

/*
 * Panel hatası: sipariş ayrıntısı adresi okunur sipariş numarasını taşıyor
 * ("…/siparisler/PZ-2026-001007") ve düğmeler de bu numarayı gönderiyordu;
 * durum ve kargo uçları yalnızca UUID kabul ettiği için "Hazırlanıyor",
 * "İptal edildi" ve kargo kaydı "Paket numarası geçersiz" ile düşüyordu.
 */
test("mağaza paneli paketi sipariş numarasıyla hazırlar, kargolar ve iptal eder", opts, async () => {
  const owner = new Client(app.base);
  await owner.signIn("oyuncu@donanex.test", DEMO_PASSWORD);
  const storeId = (await owner.get("/api/me")).data.stores[0].id;
  const product = (await owner.get(`/api/stores/${storeId}/products?status=active`)).data.items.find((u: Row) => u.stock > 1);

  const odenmis = async () => {
    const guest = new Client(app.base);
    const order = await placeGuestOrder(guest, product.id);
    await guest.post(`/api/orders/${order.data.orderId}/payment`, { outcome: "success", trackingCode: order.data.trackingCode });
    return order.data;
  };

  // Hazırlanıyor + kargo bilgisi: sipariş numarasıyla.
  const bir = await odenmis();
  const hazir = await owner.patch(`/api/stores/${storeId}/orders/${bir.orderNumber}/status`, { status: "preparing" });
  assert.equal(hazir.status, 200, JSON.stringify(hazir.data));
  const kargo = await owner.patch(`/api/stores/${storeId}/orders/${bir.orderNumber.toLowerCase()}/shipping`, {
    carrier: "Aras Kargo",
    trackingNumber: "AR-77"
  });
  assert.equal(kargo.status, 200, JSON.stringify(kargo.data));
  const ayrinti = (await owner.get(`/api/stores/${storeId}/orders/${bir.orderNumber}`)).data;
  assert.equal(ayrinti.status, "preparing");
  assert.equal(ayrinti.trackingNumber, "AR-77");

  // İptal: sipariş numarasıyla; stok iade edilir, ikinci iptal bir şey değiştirmez.
  const stokOnce = (await owner.get(`/api/stores/${storeId}/products?pageSize=100`)).data.items.find((u: Row) => u.id === product.id).stock;
  const iki = await odenmis();
  const iptal = await owner.patch(`/api/stores/${storeId}/orders/${iki.orderNumber}/status`, { status: "cancelled" });
  assert.equal(iptal.status, 200, JSON.stringify(iptal.data));
  assert.equal((await owner.patch(`/api/stores/${storeId}/orders/${iki.orderNumber}/status`, { status: "cancelled" })).status, 200);
  const stokSonra = (await owner.get(`/api/stores/${storeId}/products?pageSize=100`)).data.items.find((u: Row) => u.id === product.id).stock;
  assert.equal(stokSonra, stokOnce, "iptal edilen paketin stoğu bir kez geri döndü");
  assert.equal((await owner.patch(`/api/stores/${storeId}/orders/${iki.orderNumber}/status`, { status: "preparing" })).status, 409, "iptalden geri dönülmez");

  // Başka mağaza aynı numarayla bu pakete dokunamaz.
  const baska = new Client(app.base);
  await baska.signIn("teknoloji@donanex.test", DEMO_PASSWORD);
  const baskaId = (await baska.get("/api/me")).data.stores[0].id;
  assert.equal((await baska.patch(`/api/stores/${baskaId}/orders/${bir.orderNumber}/status`, { status: "shipped" })).status, 404);
  assert.equal((await baska.patch(`/api/stores/${storeId}/orders/${bir.orderNumber}/status`, { status: "shipped" })).status, 403);
  assert.equal((await owner.patch(`/api/stores/${storeId}/orders/rastgele-bir-sey/status`, { status: "preparing" })).status, 400);
});

/* ---------------------------------------------------- passkey (WebAuthn) */

/** Yeni kullanıcı açar, girer ve sanal cihazla bir passkey kaydeder. */
async function passkeyliKullanici(cihaz = new SanalPasskeyCihazi()) {
  const email = `passkey${Date.now()}${Math.round(Math.random() * 1e6)}@example.com`;
  const parola = "PasskeyTest2026";
  const istemci = new Client(app.base);
  assert.equal((await istemci.post("/api/auth/register", { fullName: "Passkey Deneme", email, password: parola })).status, 201);
  assert.ok((await istemci.signIn(email, parola)).ok);
  const origin = { Origin: app.base };

  const secenek = await istemci.post("/api/me/passkeys/options", {}, origin);
  assert.equal(secenek.status, 200, JSON.stringify(secenek.data));
  assert.equal(secenek.data.authenticatorSelection.userVerification, "required", "biyometri/PIN zorunlu");
  assert.equal(secenek.data.attestation, "none", "cihaz modeli istenmiyor");
  const kayit = await istemci.post("/api/me/passkeys", { response: cihaz.kayitYaniti(secenek.data, app.base), name: "Test Cihazı" }, origin);
  return { istemci, email, parola, cihaz, kayit, origin };
}

/** Giriş akışını başlatır (OAuth authorize), bekleyen istek kimliğini döner. */
async function girisIstegi(istemci: Client) {
  const yanit = await istemci.get(
    `/oauth/authorize?response_type=code&client_id=donanex-web&redirect_uri=${encodeURIComponent(REDIRECT_URI)}` +
      `&scope=openid&state=pk&code_challenge=${"c".repeat(43)}&code_challenge_method=S256&prompt=login`
  );
  return new URL(header(yanit, "location"), app.base).searchParams.get("auth") as string;
}

async function passkeyIleGir(cihaz: SanalPasskeyCihazi, ayar: { origin?: string; sayac?: number } = {}) {
  const istemci = new Client(app.base);
  const authRequestId = await girisIstegi(istemci);
  const secenek = await istemci.post("/api/auth/passkey/options", {}, { Origin: app.base });
  assert.equal(secenek.status, 200, JSON.stringify(secenek.data));
  const response = cihaz.girisYaniti(secenek.data.options, ayar.origin ?? app.base, { sayac: ayar.sayac });
  const sonuc = await istemci.post(
    "/api/auth/passkey/verify",
    { ceremonyId: secenek.data.ceremonyId, response, authRequestId },
    { Origin: app.base }
  );
  return { istemci, sonuc, ceremonyId: secenek.data.ceremonyId, response };
}

test("passkey: kayıt, listeleme ve e-posta kodu sorulmadan giriş", opts, async () => {
  const { istemci, email, kayit, cihaz } = await passkeyliKullanici();
  assert.equal(kayit.status, 201, JSON.stringify(kayit.data));
  assert.equal(kayit.data.name, "Test Cihazı");

  const liste = (await istemci.get("/api/me/passkeys")).data.items as Row[];
  assert.equal(liste.length, 1);
  assert.equal(liste[0].name, "Test Cihazı");
  assert.equal(liste[0].publicKey, undefined, "açık anahtar bile dışarı verilmez");
  assert.ok(await app.outbox.waitFor((m) => m.to === email && m.subject.includes("passkey eklendi")), "hesap sahibine e-posta gider");

  const sira = Client.mailbox?.messages.length ?? 0;
  const { istemci: yeni, sonuc, ceremonyId, response } = await passkeyIleGir(cihaz);
  assert.equal(sonuc.status, 200, JSON.stringify(sonuc.data));
  assert.match(sonuc.data.redirectTo, /[?&]code=/, "bekleyen yetkilendirme tamamlanır");
  assert.ok(yeni.cookies.dnx_sso, "oturum açılır");
  await new Promise((r) => setTimeout(r, 300));
  assert.equal(Client.mailbox?.messages.slice(sira).filter((m) => m.to === email).length, 0, "e-posta kodu gönderilmez");

  // Aynı tören yanıtı ikinci kez kullanılamaz (tekrar saldırısı).
  const tekrar = await new Client(app.base).post(
    "/api/auth/passkey/verify",
    { ceremonyId, response },
    { Origin: app.base }
  );
  assert.equal(tekrar.status, 401);
});

test("passkey güvenliği: yanlış site, sayaç geri gidişi, doğrulamasız cihaz, başkasının passkey'i, askıya alınmış hesap", opts, async () => {
  const { istemci, cihaz, email, origin } = await passkeyliKullanici();

  // Tören yalnızca sitenin kendi adresinden başlar.
  assert.notEqual((await new Client(app.base).post("/api/auth/passkey/options", {}, { Origin: "https://evil.test" })).status, 200);
  assert.equal((await istemci.post("/api/me/passkeys/options", {}, {})).status, 400, "Origin yoksa kayıt başlamaz");

  // Cihaz başka bir sitenin adına imzaladıysa (oltalama) giriş olmaz.
  assert.equal((await passkeyIleGir(cihaz, { origin: "https://evil.test" })).sonuc.status, 401);

  // Doğru giriş, sonra sayacı geri alan (kopyalanmış) anahtar reddedilir.
  assert.equal((await passkeyIleGir(cihaz, { sayac: 10 })).sonuc.status, 200);
  assert.equal((await passkeyIleGir(cihaz, { sayac: 5 })).sonuc.status, 401, "sayaç geri gidemez");

  // Parmak izi/PIN yapmayan cihaz kaydedilemez.
  const dogrulamasiz = await istemci.post("/api/me/passkeys/options", {}, origin);
  const uvsiz = new SanalPasskeyCihazi({ kullaniciDogrular: false });
  assert.equal(
    (await istemci.post("/api/me/passkeys", { response: uvsiz.kayitYaniti(dogrulamasiz.data, app.base) }, origin)).status,
    400
  );

  // Başkası bu passkey'i yeniden adlandıramaz, silemez (var olup olmadığı da söylenmez).
  const passkeyId = (await istemci.get("/api/me/passkeys")).data.items[0].id;
  const baska = new Client(app.base);
  assert.ok((await baska.signIn("musteri@donanex.test", DEMO_PASSWORD)).ok);
  assert.equal((await baska.patch(`/api/me/passkeys/${passkeyId}`, { name: "Ele geçirildi" })).status, 404);
  assert.equal((await baska.delete(`/api/me/passkeys/${passkeyId}`)).status, 404);
  assert.equal((await istemci.patch(`/api/me/passkeys/${passkeyId}`, { name: "Yeni Ad" })).data.name, "Yeni Ad");

  // Askıya alınan hesap passkey'le de giremez.
  const admin = new Client(app.base);
  assert.ok((await admin.signIn(ADMIN_EMAIL, ADMIN_PASSWORD)).ok);
  const userId = (await admin.get(`/api/admin/users?q=${encodeURIComponent(email)}`)).data.items[0].id;
  await admin.patch(`/api/admin/users/${userId}/status`, { status: "suspended" });
  assert.equal((await passkeyIleGir(cihaz, { sayac: 20 })).sonuc.status, 403);
  await admin.patch(`/api/admin/users/${userId}/status`, { status: "active" });

  // Silinen passkey'le giriş olmaz; sahibine e-posta gider.
  assert.equal((await istemci.delete(`/api/me/passkeys/${passkeyId}`)).status, 200);
  assert.ok(await app.outbox.waitFor((m) => m.to === email && m.subject.includes("passkey silindi")));
  const silinmis = (await passkeyIleGir(cihaz, { sayac: 30 })).sonuc;
  assert.equal(silinmis.status, 401);
  assert.ok(JSON.stringify(silinmis.data).includes("bu sitede kayıtlı değil"), JSON.stringify(silinmis.data));

  // Hiç kaydedilmemiş cihaz da aynı açık mesajı alır.
  const yabanci = (await passkeyIleGir(new SanalPasskeyCihazi())).sonuc;
  assert.equal(yabanci.status, 401);
  assert.ok(JSON.stringify(yabanci.data).includes("bu sitede kayıtlı değil"), JSON.stringify(yabanci.data));
});

test("parola sıfırlama passkey'leri siler; passkey'le giriş artık olmaz, parola değiştirme silmez", opts, async () => {
  const { istemci, email, cihaz } = await passkeyliKullanici();
  assert.equal(((await istemci.get("/api/me/passkeys")).data.items as Row[]).length, 1);

  // Mevcut parolayla değiştirme: passkey kalır.
  assert.equal((await istemci.put("/api/me/password", { currentPassword: "PasskeyTest2026", newPassword: "PasskeyTest2027" })).status, 200);
  // Değiştirme eski oturumları düşürür; yeni oturumla bakılır.
  const yeniOturum = new Client(app.base);
  assert.ok((await yeniOturum.signIn(email, "PasskeyTest2027")).ok);
  assert.equal(((await yeniOturum.get("/api/me/passkeys")).data.items as Row[]).length, 1, "değiştirme passkey'e dokunmaz");

  // E-postayla sıfırlama: passkey silinir ve kullanıcıya söylenir.
  await new Client(app.base).post("/api/auth/password/forgot", { email });
  const mail = await app.outbox.waitFor((m) => m.to === email && m.subject.includes("sıfırlama"));
  const token = mail!.text.match(/#token=([a-f0-9]{64})/)![1];
  const sifirla = await new Client(app.base).post("/api/auth/password/reset", { token, password: "PasskeyYeni2028" });
  assert.equal(sifirla.status, 200, JSON.stringify(sifirla.data));
  assert.equal(sifirla.data.passkeysRemoved, 1);
  assert.match(sifirla.data.message, /passkey/);

  assert.equal((await passkeyIleGir(cihaz, { sayac: 50 })).sonuc.status, 401, "silinen passkey'le giriş olmaz");
  assert.ok((await new Client(app.base).signIn(email, "PasskeyYeni2028")).ok, "yeni parolayla giriş olur");
});

/* ---------------------------------------------------- güvenlik merkezi */

test("güvenlik merkezi: oturumlar, uzaktan kapatma (erişim jetonu hemen düşer), puan, olaylar", opts, async () => {
  const email = `guvenlik${Date.now()}@example.com`;
  const parola = "GuvenlikTest2026";
  const masaustu = new Client(app.base);
  assert.equal((await masaustu.post("/api/auth/register", { fullName: "Güvenlik Deneme", email, password: parola })).status, 201);
  assert.ok((await masaustu.signIn(email, parola)).ok);

  // İkinci cihaz: başka tarayıcı bilgisiyle giriş → yeni cihaz e-postası.
  const telefon = new Client(app.base);
  const ua = { "User-Agent": "Mozilla/5.0 (iPhone; CPU iPhone OS 18_0 like Mac OS X) Safari/604.1" };
  const sira = Client.mailbox?.messages.length ?? 0;
  const authRequestId = await girisIstegi(telefon);
  const adim = await telefon.post("/api/auth/sign-in", { email, password: parola, authRequestId }, ua);
  const kod = await telefon.loginCode(email, sira);
  const dogru = await telefon.post("/api/auth/sign-in/verify", { challengeId: adim.data.challengeId, code: kod, authRequestId }, ua);
  assert.equal(dogru.status, 200, JSON.stringify(dogru.data));
  assert.ok(
    await app.outbox.waitFor((m) => m.to === email && m.subject.includes("yeni bir cihazdan"), 5000, sira),
    "yeni cihazdan giriş e-postası"
  );
  // Telefonun erişim jetonunu al (kod → jeton).
  const telefonKod = new URL(dogru.data.redirectTo).searchParams.get("code");
  assert.ok(telefonKod);

  // Masaüstünden genel bakış: iki oturum, biri "bu cihaz".
  const bakis = (await masaustu.get("/api/me/security")).data;
  assert.equal(bakis.sessions.length, 2, JSON.stringify(bakis.sessions));
  assert.equal(bakis.sessions.filter((s: Row) => s.current).length, 1, "bu cihaz işaretli");
  assert.equal(typeof bakis.score, "number");
  assert.ok(bakis.checks.find((c: Row) => c.key === "passkey" && !c.passed), "passkey önerisi");
  assert.ok(bakis.events.some((e: Row) => e.action === "user.signed_in"), "giriş olayları listede");

  // Başkası bu oturumu kapatamaz.
  const digerOturum = bakis.sessions.find((s: Row) => !s.current);
  const yabanci = new Client(app.base);
  assert.ok((await yabanci.signIn("musteri@donanex.test", DEMO_PASSWORD)).ok);
  assert.equal((await yabanci.delete(`/api/me/sessions/${digerOturum.id}`)).status, 404);

  // Uzaktan kapatma: o oturumun erişim jetonu HEMEN reddedilir.
  const ikinci = new Client(app.base);
  assert.ok((await ikinci.signIn(email, parola)).ok);
  assert.equal((await ikinci.get("/api/me")).status, 200);
  const ikinciOturum = (await masaustu.get("/api/me/security")).data.sessions.find((s: Row) => !s.current && s.id !== digerOturum.id);
  assert.equal((await masaustu.delete(`/api/me/sessions/${ikinciOturum.id}`)).status, 200);
  assert.equal((await ikinci.get("/api/me")).status, 401, "kapatılan oturumun jetonu anında geçersiz");
  const yenile = await ikinci.form("/oauth/token", { grant_type: "refresh_token", client_id: "donanex-web" });
  assert.notEqual(yenile.status, 200, "yenileme jetonu da iptal");

  // Diğerlerini kapat: masaüstü oturumda kalır.
  const kapat = await masaustu.post("/api/me/sessions/revoke-others", {});
  assert.equal(kapat.status, 200);
  assert.ok(kapat.data.revoked >= 1);
  assert.equal((await masaustu.get("/api/me")).status, 200, "bu cihaz oturumda kalır");
  assert.equal((await masaustu.get("/api/me/security")).data.sessions.length, 1);

  // Hatırlanan cihazları unutturma ve olay kaydı.
  assert.equal((await masaustu.delete("/api/me/trusted-devices")).status, 200);
  const olaylar = (await masaustu.get("/api/me/security")).data.events.map((e: Row) => e.action);
  for (const beklenen of ["user.session_revoked", "user.other_sessions_revoked", "user.trusted_devices_forgotten"]) {
    assert.ok(olaylar.includes(beklenen), `${beklenen} kaydedildi`);
  }
  assert.equal((await new Client(app.base).get("/api/me/security")).status, 401, "giriş gerekir");
});

test("e-posta doğrulama bağlantısı ayarlardan yeniden gönderilir; eskisi geçersiz olur", opts, async () => {
  const email = `dogrula${Date.now()}@example.com`;
  const parola = "DogrulaTest2026";
  const istemci = new Client(app.base);
  assert.equal((await istemci.post("/api/auth/register", { fullName: "Doğrulama Deneme", email, password: parola })).status, 201);
  const ilk = await app.outbox.waitFor((m) => m.to === email && m.subject.includes("hoş geldiniz"));
  assert.ok(ilk, "kayıt e-postası");
  const eskiJeton = ilk.text.match(/#token=([a-f0-9]{64})/)![1];
  assert.ok((await istemci.signIn(email, parola)).ok);
  assert.equal((await istemci.get("/api/me")).data.emailVerified, false);

  assert.equal((await new Client(app.base).post("/api/me/email/verification", {})).status, 401, "giriş gerekir");

  const sira = app.outbox.messages.length;
  const gonder = await istemci.post("/api/me/email/verification", {});
  assert.equal(gonder.status, 200, JSON.stringify(gonder.data));
  assert.equal(gonder.data.sent, true);
  const yeni = await app.outbox.waitFor((m) => m.to === email && m.subject === "E-posta adresinizi doğrulayın", 5000, sira);
  assert.ok(yeni, "yeni doğrulama e-postası");
  const yeniJeton = yeni.text.match(/#token=([a-f0-9]{64})/)![1];
  assert.notEqual(yeniJeton, eskiJeton);

  assert.equal((await anon.post("/api/auth/email/verify", { token: eskiJeton })).status, 400, "eski bağlantı geçersiz");
  assert.equal((await anon.post("/api/auth/email/verify", { token: yeniJeton })).status, 200);
  assert.equal((await istemci.get("/api/me")).data.emailVerified, true);

  // Doğrulanmış adrese bir şey gönderilmez.
  const sonra = app.outbox.messages.length;
  const tekrar = await istemci.post("/api/me/email/verification", {});
  assert.equal(tekrar.status, 200);
  assert.equal(tekrar.data.alreadyVerified, true);
  assert.equal(tekrar.data.sent, false);
  await new Promise((r) => setTimeout(r, 300));
  assert.equal(app.outbox.messages.slice(sonra).filter((m) => m.to === email).length, 0);
});

/* ---------------------------------------------------- müşteri hesabı */

test("müşteri profilini, adresini ve siparişlerini yönetir", opts, async () => {
  const email = `hesap${Date.now()}@example.com`;
  const client = new Client(app.base);
  await client.post("/api/auth/register", { fullName: "Hesap Testi", email, password: "HesapTest2026" });
  assert.ok((await client.signIn(email, "HesapTest2026")).ok);

  assert.equal((await client.put("/api/me/profile", { fullName: "Yeni Ad" })).data.fullName, "Yeni Ad");

  const address = await client.post("/api/me/addresses", {
    title: "Ev",
    fullName: "Hesap Testi",
    phone: "0555 999 88 77",
    city: "İzmir",
    district: "Konak",
    line: "Adres satırı"
  });
  assert.equal(address.status, 201);
  assert.equal((await client.get("/api/me/addresses")).data.items.length, 1);
  assert.equal((await client.delete(`/api/me/addresses/${address.data.id}`)).status, 204);

  // Başkasının adresi silinemez.
  const other = new Client(app.base);
  await other.signIn("musteri@donanex.test", DEMO_PASSWORD);
  const otherAddress = await other.post("/api/me/addresses", {
    title: "Ev",
    fullName: "Müşteri",
    phone: "0555 111 22 33",
    city: "İstanbul",
    district: "Kadıköy",
    line: "Adres"
  });
  assert.equal((await client.delete(`/api/me/addresses/${otherAddress.data.id}`)).status, 404);
});

test("müşteri yalnızca kendi siparişini görür ve iptal eder", opts, async () => {
  const product = await firstProduct(2);

  const buyer = new Client(app.base);
  await buyer.signIn("musteri@donanex.test", DEMO_PASSWORD);
  await buyer.post("/api/cart/items", { productId: product.id, quantity: 1 });
  const order = await buyer.post("/api/orders", checkout());

  const other = new Client(app.base);
  await other.signIn("ahmet@donanex.test", DEMO_PASSWORD);

  assert.equal((await other.get(`/api/me/orders/${order.data.orderId}`)).status, 404, "başkasının siparişi görünmez");
  assert.equal((await other.post(`/api/me/orders/${order.data.orderId}/cancel`)).status, 404);

  const mine = await buyer.get(`/api/me/orders/${order.data.orderId}`);
  assert.equal(mine.status, 200);
  assert.equal(mine.data.packages[0].items.length, 1);

  const before = await stockOf(product.id);
  assert.equal((await buyer.post(`/api/me/orders/${order.data.orderId}/cancel`)).status, 200);
  assert.equal(await stockOf(product.id), before + 1, "iptal stoğu iade eder");
});

test("parola değişimi diğer oturumları kapatır", opts, async () => {
  const email = `parola${Date.now()}@example.com`;
  await anon.post("/api/auth/register", { fullName: "Parola Testi", email, password: "EskiParola1" });

  const phone = new Client(app.base);
  const laptop = new Client(app.base);
  assert.ok((await phone.signIn(email, "EskiParola1")).ok);
  assert.ok((await laptop.signIn(email, "EskiParola1")).ok);

  assert.equal((await phone.put("/api/me/password", { currentPassword: "yanlis", newPassword: "YeniParola1" })).status, 401);
  assert.equal((await phone.put("/api/me/password", { currentPassword: "EskiParola1", newPassword: "kisa" })).status, 400);
  assert.equal((await phone.put("/api/me/password", { currentPassword: "EskiParola1", newPassword: "YeniParola1" })).status, 200);

  // Diğer cihazın erişim jetonu oturum sürümü arttığı için geçersizdir.
  assert.equal((await laptop.get("/api/me")).status, 401);
  assert.equal((await new Client(app.base).signIn(email, "EskiParola1")).ok, false);
  assert.equal((await new Client(app.base).signIn(email, "YeniParola1")).ok, true);
});

test("parola sıfırlama tek kullanımlıktır ve hesap varlığını ele vermez", opts, async () => {
  const email = `sifirla${Date.now()}@example.com`;
  await anon.post("/api/auth/register", { fullName: "Sıfırlama", email, password: "EskiParola9" });

  const known = await anon.post("/api/auth/password/forgot", { email });
  const unknown = await anon.post("/api/auth/password/forgot", { email: "kayitsiz@example.com" });
  assert.deepEqual(known.data, unknown.data, "yanıt e-postanın kayıtlı olduğunu söylemez");

  const mail = await app.outbox.waitFor((message) => message.to === email && message.subject.includes("Parola"));
  assert.ok(mail, "sıfırlama e-postası gönderilir");
  assert.ok(!app.outbox.messages.some((message) => message.to === "kayitsiz@example.com"));

  const token = mail.text.match(/#token=([a-f0-9]{64})/)![1];
  assert.ok(mail.text.includes("/parola-sifirla#token="), "jeton adres parçasında taşınır");

  const stored = await app.pool.query("SELECT token_hash FROM verification_tokens WHERE purpose = 'password_reset'");
  assert.ok(stored.rows.every((row) => row.token_hash !== token), "açık jeton veritabanında tutulmaz");

  assert.equal((await anon.post("/api/auth/password/reset", { token: "0".repeat(64), password: "YeniSifre12" })).status, 400);
  assert.equal((await anon.post("/api/auth/password/reset", { token, password: "kisa" })).status, 400);
  assert.equal((await anon.post("/api/auth/password/reset", { token, password: "YeniSifre12" })).status, 200);
  assert.equal((await anon.post("/api/auth/password/reset", { token, password: "BaskaSifre12" })).status, 400, "tek kullanımlık");

  assert.equal((await new Client(app.base).signIn(email, "YeniSifre12")).ok, true);
});

/* ------------------------------------------------ hesap başına giriş sınırı */

const hataliGiris = async (email: string, kez: number) => {
  const durumlar: number[] = [];
  for (let i = 0; i < kez; i++) {
    durumlar.push((await new Client(app.base).post("/api/auth/sign-in", { email, password: "Yanlis12345" })).status);
  }
  return durumlar;
};

test("hesap sınırı: art arda hatalı girişten sonra doğru parola da bekler; parola sıfırlamak açar", opts, async () => {
  const email = `bekle${Date.now()}@example.com`;
  await new Client(app.base).post("/api/auth/register", { fullName: "Bekleme", email, password: "BeklemeParola1" });

  assert.deepEqual(await hataliGiris(email, 6), [401, 401, 401, 401, 401, 401]);

  const yanit = await new Client(app.base).post("/api/auth/sign-in", { email, password: "BeklemeParola1" });
  assert.equal(yanit.status, 429);
  assert.equal(yanit.data.error, "too_many_attempts");
  assert.ok(Number(header(yanit, "retry-after")) > 0, "ne kadar bekleneceği bildirilir");

  // Büyük harfle yazmak sınırı atlatmaz.
  assert.deepEqual(await hataliGiris(email.toUpperCase(), 1), [429]);

  await new Client(app.base).post("/api/auth/password/forgot", { email });
  const mail = await app.outbox.waitFor((m) => m.to === email && m.subject.includes("Parola"));
  const token = mail!.text.match(/#token=([a-f0-9]{64})/)![1];
  assert.equal((await new Client(app.base).post("/api/auth/password/reset", { token, password: "YeniBekleme12" })).status, 200);
  assert.equal((await new Client(app.base).post("/api/auth/sign-in", { email, password: "YeniBekleme12" })).status, 200);
});

test("hesap sınırı: kayıtsız adres de aynı davranır; eşzamanlı denemeler sınırı aşamaz", opts, async () => {
  const email = `yok${Date.now()}@example.com`;
  const yanitlar = await Promise.all(
    Array.from({ length: 16 }, () => new Client(app.base).post("/api/auth/sign-in", { email, password: "Yanlis12345" }))
  );
  assert.equal(yanitlar.filter((y) => y.status === 401).length, 6);
  assert.equal(yanitlar.filter((y) => y.status === 429).length, 10);
});

test("hesap sınırı: güvenilen cihazdaki sahibi beklemez", opts, async () => {
  const email = `sahip${Date.now()}@example.com`;
  await new Client(app.base).post("/api/auth/register", { fullName: "Sahip", email, password: "SahipParola1" });
  const tarayici = new Client(app.base);
  const { yanit, sira } = await parolaAdimi(tarayici, email, "SahipParola1");
  const code = await tarayici.loginCode(email, sira);
  await tarayici.post("/api/auth/sign-in/verify", { challengeId: yanit.data.challengeId, code, rememberDevice: true });

  // Saldırgan bekletmeyi tetikler.
  await hataliGiris(email, 7);

  assert.equal((await tarayici.post("/api/auth/sign-in", { email, password: "SahipParola1" })).status, 200);
});

/* ------------------------------------------------------- mağaza başvurusu */

test("başvuru onaylanınca mağaza sahibi yetkisi verilir", opts, async () => {
  const email = `satici${Date.now()}@example.com`;
  const applicant = new Client(app.base);
  await applicant.post("/api/auth/register", { fullName: "Aday Satıcı", email, password: "AdaySatici1" });
  await applicant.signIn(email, "AdaySatici1");

  const application = await applicant.post("/api/me/store-application", {
    name: `Test Mağaza ${Date.now()}`,
    description: "Entegrasyon testinde açıldı.",
    contactEmail: email,
    phone: "0555 444 33 22"
  });
  assert.equal(application.status, 201);
  const storeId = application.data.store.id;
  assert.equal(application.data.store.status, "pending");

  // Onaydan önce ne panel ne de ürün ekleme açıktır.
  assert.equal((await applicant.get(`/api/stores/${storeId}/products`)).status, 403);
  assert.equal((await anon.get(`/api/storefront/stores/${application.data.store.slug}`)).status, 404);

  const admin = new Client(app.base);
  assert.ok((await admin.signIn(ADMIN_EMAIL, ADMIN_PASSWORD)).ok);
  assert.equal((await admin.patch(`/api/admin/stores/${storeId}/status`, { status: "active" })).status, 200);

  // Yetki önbelleği temizlendiği için yeni rol hemen geçerli olur.
  const refreshed = new Client(app.base);
  await refreshed.signIn(email, "AdaySatici1");
  const me = await refreshed.get("/api/me");
  assert.ok(me.data.stores.some((store: Row) => store.id === storeId), "mağaza panelde görünür");
  assert.equal((await refreshed.get(`/api/stores/${storeId}/products`)).status, 200);

  const approval = await app.outbox.waitFor((message) => message.subject.includes("onaylandı"));
  assert.ok(approval, "onay e-postası gönderilir");
});

/* ------------------------------------------------------ yönetim paneli */

test("sistem yöneticisi panoyu, mağazaları ve kullanıcıları yönetir", opts, async () => {
  const admin = new Client(app.base);
  assert.ok((await admin.signIn(ADMIN_EMAIL, ADMIN_PASSWORD)).ok);

  const dashboard = await admin.get("/api/admin/dashboard");
  assert.equal(dashboard.status, 200);
  assert.ok(dashboard.data.activeStores >= 4);
  assert.equal(dashboard.data.last14Days.length, 14);

  /*
   * Panonun ÇİZİLEBİLMESİ için gereken alanların hepsi burada sayılıyor.
   *
   * Sebebi dürüst bir sınır: yönetim paneline tarayıcıyla girip gözle bakmak
   * her zaman mümkün olmuyor (yönetici parolası ilk kurulumda üretiliyor ve
   * kimsede durmuyor). Bu yüzden "arayüzün okuduğu her alan geliyor mu"
   * sorusunu teste bağladık — bir alan adı değişirse ya da düşerse, pano
   * sessizce boş kutular göstermek yerine burada kırılır.
   */
  for (const alan of [
    "activeUsers",
    "activeStores",
    "pendingStores",
    "activeProducts",
    "totalOrders",
    "pendingPayment",
    "openTickets"
  ]) {
    assert.equal(typeof dashboard.data[alan], "number", `${alan} sayı olarak gelmeli`);
  }
  assert.equal(typeof dashboard.data.paidVolume?.cents, "number", "paidVolume para nesnesi olmalı");

  for (const gun of dashboard.data.last14Days) {
    assert.match(gun.date, /^\d{4}-\d{2}-\d{2}$/, "gün tarihi YYYY-AA-GG olmalı");
    assert.equal(typeof gun.orders, "number");
    assert.ok(Number.isFinite(Number(gun.revenueCents)), `${gun.date}: ciro sayıya çevrilemiyor`);
  }

  // Panodaki "Son siparişler" listesi bu uçtan besleniyor ve şu alanları okuyor.
  const sonSiparisler = await admin.get("/api/admin/orders?pageSize=6");
  assert.ok(sonSiparisler.data.items.length > 0, "panoda gösterilecek sipariş olmalı");
  for (const siparis of sonSiparisler.data.items) {
    for (const alan of ["id", "orderNumber", "customerName", "placedAt", "status"]) {
      assert.ok(siparis[alan], `sipariş listesinde ${alan} eksik`);
    }
    assert.equal(typeof siparis.total?.cents, "number", "sipariş tutarı para nesnesi olmalı");
  }

  assert.ok((await admin.get("/api/admin/stores")).data.total >= 4);
  assert.ok((await admin.get("/api/admin/users")).data.total >= 5);
  assert.ok((await admin.get("/api/admin/orders")).data.total > 0);
  assert.equal((await admin.get("/api/admin/tickets")).status, 200);

  const orders = await admin.get("/api/admin/orders?pageSize=1");
  const detail = await admin.get(`/api/admin/orders/${orders.data.items[0].id}`);
  assert.equal(detail.status, 200);
  assert.ok(Array.isArray(detail.data.payments));
});

test("yönetici hesabı askıya alır ve son yöneticiyi koruyan kural çalışır", opts, async () => {
  const admin = new Client(app.base);
  await admin.signIn(ADMIN_EMAIL, ADMIN_PASSWORD);

  const email = `askiya${Date.now()}@example.com`;
  const victim = new Client(app.base);
  await victim.post("/api/auth/register", { fullName: "Askıya Alınacak", email, password: "AskiTest2026" });
  await victim.signIn(email, "AskiTest2026");
  assert.equal((await victim.get("/api/me")).status, 200);

  const users = await admin.get(`/api/admin/users?q=${encodeURIComponent(email)}`);
  const userId = users.data.items[0].id;

  assert.equal((await admin.patch(`/api/admin/users/${userId}/status`, { status: "suspended" })).status, 200);
  assert.equal((await victim.get("/api/me")).status, 403, "askıya alınan kullanıcı erişemez");
  assert.equal((await new Client(app.base).signIn(email, "AskiTest2026")).ok, false);

  await admin.patch(`/api/admin/users/${userId}/status`, { status: "active" });
  assert.equal((await new Client(app.base).signIn(email, "AskiTest2026")).ok, true);

  // Kendi hesabını askıya alamaz, son yöneticinin rolünü kaldıramaz.
  const self = (await admin.get(`/api/admin/users?q=${encodeURIComponent(ADMIN_EMAIL)}`)).data.items[0];
  assert.equal((await admin.patch(`/api/admin/users/${self.id}/status`, { status: "suspended" })).status, 409);
  assert.equal(
    (await admin.post(`/api/admin/users/${self.id}/roles`, { roleCode: "SYSTEM_ADMIN", revoke: true })).status,
    409
  );

  // Askıdaki ikinci yönetici sayılmaz: rol yine kaldırılamaz.
  const rol = (id: string, revoke: boolean) => admin.post(`/api/admin/users/${id}/roles`, { roleCode: "SYSTEM_ADMIN", revoke });
  assert.equal((await rol(userId, false)).status, 200);
  assert.equal((await admin.patch(`/api/admin/users/${userId}/status`, { status: "suspended" })).status, 200);
  assert.equal((await rol(self.id, true)).status, 409, "askıdaki yönetici yerine geçmez");
  assert.equal((await rol(userId, true)).status, 200, "askıdaki yöneticinin rolü kaldırılabilir");
  assert.equal((await admin.patch(`/api/admin/users/${userId}/status`, { status: "active" })).status, 200);

  // Son etkin yönetici hesabını da silemez; askıdaki yönetici sayılmaz.
  const sil = (kisi: Client, parola: string) =>
    kisi.post("/api/me/delete-account", { currentPassword: parola, confirm: "HESABIMI SİL" });
  const engel = await sil(admin, ADMIN_PASSWORD);
  assert.equal(engel.status, 409, JSON.stringify(engel.data));
  assert.match(engel.data.message, /son yönetici/);
  assert.equal((await admin.post(`/api/admin/users/${userId}/roles`, { roleCode: "SYSTEM_ADMIN" })).status, 200);
  assert.equal((await admin.patch(`/api/admin/users/${userId}/status`, { status: "suspended" })).status, 200);
  assert.equal((await sil(admin, ADMIN_PASSWORD)).status, 409, "askıdaki yönetici yerine geçmez");
  // Başka etkin yönetici varken silinebilir.
  assert.equal((await admin.patch(`/api/admin/users/${userId}/status`, { status: "active" })).status, 200);
  const ikinci = new Client(app.base);
  assert.ok((await ikinci.signIn(email, "AskiTest2026")).ok);
  assert.equal((await sil(ikinci, "AskiTest2026")).status, 200);
  assert.equal((await admin.get("/api/admin/dashboard")).status, 200, "kalan yönetici çalışmayı sürdürür");
});

test("iki yönetici aynı anda birbirini askıya alınca biri etkin kalır", opts, async () => {
  const admin = new Client(app.base);
  await admin.signIn(ADMIN_EMAIL, ADMIN_PASSWORD);
  const email = `ikinci${Date.now()}@example.com`;
  const ikinci = new Client(app.base);
  await ikinci.post("/api/auth/register", { fullName: "İkinci Yönetici", email, password: "AskiTest2026" });
  const kimlik = async (e: string) => (await admin.get(`/api/admin/users?q=${encodeURIComponent(e)}`)).data.items[0].id as string;
  const [ilkId, ikinciId] = [await kimlik(ADMIN_EMAIL), await kimlik(email)];
  assert.equal((await admin.post(`/api/admin/users/${ikinciId}/roles`, { roleCode: "SYSTEM_ADMIN" })).status, 200);
  await ikinci.signIn(email, "AskiTest2026");

  // Kilit elde tutulur: iki istek de karar noktasında bekler, sonra art arda ilerler.
  const kilit = await app.pool.connect();
  try {
    await kilit.query("BEGIN");
    await kilit.query("SELECT 1 FROM user_roles WHERE role_code = 'SYSTEM_ADMIN' FOR UPDATE");
    const istekler = Promise.all([
      admin.patch(`/api/admin/users/${ikinciId}/status`, { status: "suspended" }),
      ikinci.patch(`/api/admin/users/${ilkId}/status`, { status: "suspended" })
    ]);
    await new Promise((r) => setTimeout(r, 1000));
    await kilit.query("COMMIT");
    assert.deepEqual((await istekler).map((y) => y.status).sort(), [200, 409]);
  } finally {
    kilit.release();
    // Sonraki testler ilk yöneticiyi kullanır.
    await app.pool.query("UPDATE users SET status = 'active' WHERE id = $1", [ilkId]);
    await app.pool.query("DELETE FROM user_roles WHERE user_id = $1 AND role_code = 'SYSTEM_ADMIN'", [ikinciId]);
  }
});

test("askıya alınan mağazanın ürünleri vitrinden düşer", opts, async () => {
  const admin = new Client(app.base);
  await admin.signIn(ADMIN_EMAIL, ADMIN_PASSWORD);

  const stores = await admin.get("/api/admin/stores?status=active");
  const store = stores.data.items.find((item: Row) => item.productCount > 0);
  const before = (await anon.get(`/api/products?store=${store.slug}`)).data.total;
  assert.ok(before > 0);

  await admin.patch(`/api/admin/stores/${store.id}/status`, { status: "suspended" });
  assert.equal((await anon.get(`/api/products?store=${store.slug}`)).data.total, 0);
  assert.equal((await anon.get(`/api/storefront/stores/${store.slug}`)).status, 404);

  await admin.patch(`/api/admin/stores/${store.id}/status`, { status: "active" });
  assert.equal((await anon.get(`/api/products?store=${store.slug}`)).data.total, before, "geri alınır");
});

/* ------------------------------------------------------------- destek */

test("destek talebi kayıtsız açılır; yanıt yalnızca metin varsa e-posta gönderir", opts, async () => {
  const email = `destek${Date.now()}@example.com`;
  const created = await anon.post("/api/support/tickets", {
    fullName: "Destek Testi",
    email,
    subject: "Kargo sorusu",
    message: "<img src=x onerror=alert(1)> Siparişim ne zaman çıkar?"
  });
  assert.equal(created.status, 201);
  assert.match(created.data.reference, /^DT-\d{6}$/);

  const admin = new Client(app.base);
  await admin.signIn(ADMIN_EMAIL, ADMIN_PASSWORD);
  const ticketId = created.data.id;

  const statusOnly = await admin.put(`/api/admin/tickets/${ticketId}`, { status: "in_progress" });
  assert.equal(statusOnly.data.emailQueued, false, "durum değişikliği e-posta göndermez");

  const replied = await admin.put(`/api/admin/tickets/${ticketId}`, {
    status: "answered",
    body: "Siparişiniz yarın kargoya verilecek."
  });
  assert.equal(replied.data.emailQueued, true);

  const mail = await app.outbox.waitFor((message) => message.to === email && message.subject.includes("yanıt"));
  assert.ok(mail);
  assert.equal((await anon.post("/api/support/tickets", { fullName: "A", email: "gecersiz", subject: "s", message: "m" })).status, 400);
});

/* -------------------------------------------------------- dayanıklılık */

test("bozuk istekler 500 üretmez ve iç ayrıntı sızdırmaz", opts, async () => {
  const broken = await fetch(`${app.base}/api/auth/sign-in`, {
    method: "POST",
    headers: { "Content-Type": "application/json" },
    body: "{bozuk"
  });
  assert.equal(broken.status, 400);

  const huge = await anon.post("/api/support/tickets", {
    fullName: "A",
    email: "a@b.co",
    subject: "s",
    message: "x".repeat(200_000)
  });
  assert.equal(huge.status, 413);

  assert.equal((await anon.get("/api/boyle-bir-uc-yok")).status, 404);
  assert.equal((await anon.get("/api/me/orders/not-a-uuid")).status, 401);

  const serverError = await anon.get("/api/products?page=abc&pageSize=-5");
  assert.equal(serverError.status, 200, "bozuk sayfalama varsayılana düşer");
});

test("CSRF: yabancı Origin ve cross-site istekler reddedilir", opts, async () => {
  const body = { fullName: "A", email: "a@b.co", subject: "s", message: "m" };

  assert.equal((await anon.post("/api/support/tickets", body, { Origin: "https://kotu.test" })).status, 403);
  assert.equal((await anon.post("/api/support/tickets", body, { "Sec-Fetch-Site": "cross-site" })).status, 403);
  assert.equal((await anon.post("/api/support/tickets", body, { Origin: app.base })).status, 201, "aynı kaynak geçer");
  assert.equal((await anon.get("/api/products", { Origin: "https://kotu.test" })).status, 200, "okuma engellenmez");
});

test("mağaza görsel yükleme ucu da medya yükleme sınırına bağlıdır", opts, async () => {
  const limited = new Client(app.limitedBase);
  assert.ok((await limited.signIn("teknoloji@donanex.test", DEMO_PASSWORD)).ok);
  const storeId = (await limited.get("/api/me")).data.stores[0].id as string;
  const durumlar: number[] = [];
  // Reddedilen gövde de sayılır; gerçek görsel işlemeye gerek yok.
  for (let i = 0; i < 62; i++) {
    durumlar.push((await limited.upload(`/api/stores/${storeId}/gorseller`, Buffer.from("x"), "text/plain")).status);
  }
  assert.ok(durumlar.includes(429), `son durumlar: ${durumlar.slice(-3)}`);
});

test("boş karakter ve aşırı büyük sayı sunucu hatası vermez", opts, async () => {
  const buyuk = "999999999999999999999";
  for (const yol of ["/api/products?q=%00", "/api/products?category=%00", "/api/products/%00/%00", "/api/brands/%00"]) {
    const { status } = await anon.get(yol);
    assert.ok(status >= 400 && status < 500, `${yol}: ${status}`);
  }
  for (const yol of [`/api/products?page=${buyuk}`, `/api/products?minPrice=${buyuk}`, `/api/products?maxPrice=${buyuk}`]) {
    assert.equal((await anon.get(yol)).status, 200, yol);
  }
});

test("hız sınırı hatalı girişleri durdurur", opts, async () => {
  const limited = new Client(app.limitedBase);
  const statuses = [];

  for (let attempt = 0; attempt < 13; attempt++) {
    const response = await limited.post("/api/auth/sign-in", {
      // Her denemede başka adres: hesap başına bekleme devreye girmesin, IP sınırı sınansın.
      email: `ip-siniri-${attempt}@donanex.test`,
      password: "YanlisParola1"
    });
    statuses.push(response.status);
  }

  assert.ok(statuses.includes(429), "bir noktada sınıra takılmalı");
  assert.equal(statuses[0], 401, "ilk denemeler normal hata döner");
});

test("her yanıt istek numarası taşır", opts, async () => {
  const response = await anon.get("/api/products");
  assert.match(header(response, "x-request-id"), /[0-9a-f-]{36}/);
});

/* ------------------------------------------------------------------ */
/* Ürün görseli yükleme                                                */
/* ------------------------------------------------------------------ */

// 1x1 saydam PNG — gerçek sihirli sayıyı taşıyan en küçük geçerli dosya.
const GECERLI_PNG = Buffer.from(
  "iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAYAAAAfFcSJAAAADUlEQVR42mNk+M9QDwADhgGAWjR9awAAAABJRU5ErkJggg==",
  "base64"
);

test("yüklenen görsel saklanır, sunulur ve ürüne bağlanabilir", opts, async () => {
  const owner = new Client(app.base);
  assert.ok((await owner.signIn("teknoloji@donanex.test", DEMO_PASSWORD)).ok);
  const storeId = (await owner.get("/api/me")).data.stores[0].id;

  const yukleme = await owner.upload(`/api/stores/${storeId}/gorseller`, GECERLI_PNG, "image/webp");
  assert.equal(yukleme.status, 201);
  assert.match(
    yukleme.data.imageUrl,
    /^\/yuklenen\/[0-9a-f]{32}\.webp$/,
    "dosya adı sunucuda üretilir; kullanıcıdan gelen hiçbir şey yola girmez"
  );

  // Görsel oturum olmadan da açılabilmeli: vitrinde <img src> ile çağrılıyor.
  const gorsel = await fetch(`${app.base}${yukleme.data.imageUrl}`);
  assert.equal(gorsel.status, 200);
  assert.equal(gorsel.headers.get("content-type"), "image/webp");
  assert.equal(gorsel.headers.get("x-content-type-options"), "nosniff");

  const urun = await owner.post(`/api/stores/${storeId}/products`, {
    name: "Görselli Test Ürünü",
    description: "Yüklenen görselle oluşturuldu.",
    price: "1234.50",
    stock: 3,
    imageUrl: yukleme.data.imageUrl
  });
  assert.equal(urun.status, 201, "yüklenen adres ürün kaydında kabul edilir");
});

test("görsel yükleme sahte dosyayı ve yabancı mağazayı reddeder", opts, async () => {
  const owner = new Client(app.base);
  assert.ok((await owner.signIn("teknoloji@donanex.test", DEMO_PASSWORD)).ok);
  const storeId = (await owner.get("/api/me")).data.stores[0].id;

  // "image/png" diyor ama içerik HTML: sihirli sayı tutmadığı için reddedilir.
  const sahte = await owner.upload(
    `/api/stores/${storeId}/gorseller`,
    Buffer.from("<script>alert(1)</script>", "utf8"),
    "image/png"
  );
  assert.equal(sahte.status, 400, "içerik türü baytlardan doğrulanır, başlıktan değil");

  // İzin verilmeyen tür kapıda durdurulur.
  const metin = await owner.upload(`/api/stores/${storeId}/gorseller`, Buffer.from("merhaba"), "text/plain");
  assert.equal(metin.status, 415);

  // Başka mağazanın numarasıyla yükleme yapılamaz.
  const yabanci = (await anon.get("/api/storefront/stores")).data.items.find((store: Row) => store.id !== storeId);
  const izinsiz = await owner.upload(`/api/stores/${yabanci.id}/gorseller`, GECERLI_PNG, "image/png");
  assert.equal(izinsiz.status, 403);

  // Uydurma dosya adı diske hiç gitmez.
  const yok = await fetch(`${app.base}/yuklenen/..%2F..%2Fetc%2Fpasswd`);
  assert.equal(yok.status, 404);
});

/* -------------------------------------------------------------- bildirimler */

/**
 * Bildirim bekler.
 *
 * Bildirim İSTEĞİN İÇİNDE yazılmıyor: olay outbox'a düşüyor, aktarıcı onu
 * tüketiciye veriyor ve bildirim ancak orada yazılıyor. Yani sipariş yanıtı
 * döndüğünde bildirim henüz yoktur — e-postada olduğu gibi beklemek gerekir.
 */
async function bildirimBekle(
  client: Client,
  yol: string,
  kosul: (bildirim: Row) => boolean,
  timeoutMs = 5000
): Promise<{ bildirim: Row | null; sayfa: Row }> {
  const bitis = Date.now() + timeoutMs;
  let sayfa: Row = {};
  while (Date.now() < bitis) {
    sayfa = (await client.get(yol)).data;
    const bulunan = (sayfa.items ?? []).find(kosul);
    if (bulunan) return { bildirim: bulunan, sayfa };
    await new Promise((resolve) => setTimeout(resolve, 50));
  }
  return { bildirim: null, sayfa };
}

test("sipariş ve ödeme müşteriye bildirim düşürür, okundu işareti sayacı azaltır", opts, async () => {
  const product = await firstProduct(2);

  const buyer = new Client(app.base);
  assert.ok((await buyer.signIn("musteri@donanex.test", DEMO_PASSWORD)).ok);

  // Önceki testlerden kalan bildirimler sayacı bulandırmasın.
  await buyer.post("/api/me/notifications/read-all");

  await buyer.post("/api/cart/items", { productId: product.id, quantity: 1 });
  const order = await buyer.post("/api/orders", checkout());
  assert.equal(order.status, 201, JSON.stringify(order.data));

  /*
   * Koşul SİPARİŞ NUMARASINI da içeriyor, yalnızca türü değil: bu demo
   * müşterisi önceki testlerde de sipariş verdiği için kutuda eski
   * "order.placed" satırları var ve tür tek başına eskisini yakalıyordu.
   */
  const buSiparis = (kind: string) => (b: Row) =>
    b.kind === kind && String(b.body).includes(order.data.orderNumber);

  const verildi = await bildirimBekle(buyer, "/api/me/notifications", buSiparis("order.placed"));
  assert.ok(verildi.bildirim, "sipariş bildirimi yazılır");
  // Bağlantı sipariş NUMARASINI taşıyor: bildirime tıklayan kullanıcı adres
  // çubuğunda okunur bir şey görsün ve bağlantıyı paylaşabilsin.
  assert.equal(
    verildi.bildirim.url,
    `/hesabim/siparisler/${order.data.orderNumber}`,
    "bildirim sipariş detayına gider"
  );
  assert.equal(verildi.bildirim.readAt, null, "yeni bildirim okunmamış gelir");

  await buyer.post(`/api/orders/${order.data.orderId}/payment`, { outcome: "success" });
  const odendi = await bildirimBekle(buyer, "/api/me/notifications", buSiparis("order.paid"));
  assert.ok(odendi.bildirim, "ödeme bildirimi yazılır");
  assert.ok(odendi.sayfa.unread >= 2, "okunmamış sayacı listeyle birlikte döner");

  // Aynı bildirimi e-posta da anlatıyor: iki kanal aynı olaydan besleniyor.
  assert.ok(
    await app.outbox.waitFor((mail) => mail.subject.includes(order.data.orderNumber)),
    "aynı olay e-posta da üretir"
  );

  const sayacOnce = (await buyer.get("/api/me/notifications/unread-count")).data.unread;
  assert.equal((await buyer.post(`/api/me/notifications/${odendi.bildirim.id}/read`)).status, 200);
  const sayacSonra = (await buyer.get("/api/me/notifications/unread-count")).data.unread;
  assert.equal(sayacSonra, sayacOnce - 1, "okundu işareti sayacı bir azaltır");

  // İkinci kez işaretlemek hata değil; sayaç da düşmez.
  assert.equal((await buyer.post(`/api/me/notifications/${odendi.bildirim.id}/read`)).status, 200);
  assert.equal((await buyer.get("/api/me/notifications/unread-count")).data.unread, sayacSonra);

  const tumu = await buyer.post("/api/me/notifications/read-all");
  assert.equal(tumu.status, 200);
  assert.ok(tumu.data.marked > 0);
  assert.equal((await buyer.get("/api/me/notifications/unread-count")).data.unread, 0);
  // Boşa basmak da hata değil.
  assert.equal((await buyer.post("/api/me/notifications/read-all")).data.marked, 0);
});

test("ödeme alınınca mağazanın kutusuna düşer, müşterininkine karışmaz", opts, async () => {
  const magazaci = new Client(app.base);
  assert.ok((await magazaci.signIn("teknoloji@donanex.test", DEMO_PASSWORD)).ok);
  const storeId = (await magazaci.get("/api/me")).data.stores?.[0]?.id;
  assert.ok(storeId, "mağaza sahibinin paneli olmalı");

  // O mağazanın bir ürünü: paket mutlaka bu mağazaya düşsün.
  const urunler = (await magazaci.get(`/api/stores/${storeId}/products?pageSize=60`)).data.items ?? [];
  const urun = urunler.find((item: Row) => item.stock >= 1 && item.status === "active");
  assert.ok(urun, "satışta ürünü olmalı");

  await magazaci.post(`/api/stores/${storeId}/notifications/read-all`);

  const buyer = new Client(app.base);
  assert.ok((await buyer.signIn("ahmet@donanex.test", DEMO_PASSWORD)).ok);
  await buyer.post("/api/cart/items", { productId: urun.id, quantity: 1 });
  const order = await buyer.post("/api/orders", checkout());
  assert.equal(order.status, 201, JSON.stringify(order.data));

  // Koşul bu siparişin numarasına bakıyor: kutuda önceki testlerden kalan
  // satırlar var ve tür tek başına eskisini yakalıyor.
  const buSiparis = (kind: string) => (b: Row) =>
    b.kind === kind && String(b.body).includes(order.data.orderNumber);

  // Sipariş verildiğinde mağazaya HENÜZ bildirim gitmiyor: ödeme bekleniyor.
  const siparisBildirimi = await bildirimBekle(buyer, "/api/me/notifications", buSiparis("order.placed"), 3000);
  assert.ok(siparisBildirimi.bildirim, "müşteri sipariş bildirimini alır");
  const magazaKutusu = (await magazaci.get(`/api/stores/${storeId}/notifications`)).data;
  assert.equal(
    (magazaKutusu.items ?? []).some(buSiparis("order.paid")),
    false,
    "ödeme gelmeden mağaza bildirimi yazılmaz"
  );

  await buyer.post(`/api/orders/${order.data.orderId}/payment`, { outcome: "success" });

  const magazaya = await bildirimBekle(magazaci, `/api/stores/${storeId}/notifications`, buSiparis("order.paid"));
  assert.ok(magazaya.bildirim, "ödeme alınınca mağaza haber alır");
  // Geri çağrının İÇİNDE kullanılacak: TypeScript kapanış içinde daraltmayı
  // (narrowing) koruyamıyor, bu yüzden değer yerel bir sabite alınıyor.
  const magazaBildirimi = magazaya.bildirim;
  assert.match(String(magazaBildirimi.title), /Yeni sipariş/);
  assert.match(String(magazaBildirimi.url), new RegExp(`^/magaza/${storeId}/siparisler/`));

  // Mağazanın kutusu müşterinin kutusu değil.
  const magazacininKisisel = (await magazaci.get("/api/me/notifications")).data.items ?? [];
  assert.equal(
    magazacininKisisel.some((b: Row) => b.id === magazaBildirimi.id),
    false,
    "mağaza bildirimi kişisel kutuda görünmez"
  );
});

test("bildirim kutusu sahibinden başkasına kapalıdır", opts, async () => {
  const magazaci = new Client(app.base);
  assert.ok((await magazaci.signIn("teknoloji@donanex.test", DEMO_PASSWORD)).ok);
  const storeId = (await magazaci.get("/api/me")).data.stores?.[0]?.id;

  const buyer = new Client(app.base);
  assert.ok((await buyer.signIn("musteri@donanex.test", DEMO_PASSWORD)).ok);

  // Müşteri ne mağazanın ne yönetimin kutusunu okuyabilir.
  assert.equal((await buyer.get(`/api/stores/${storeId}/notifications`)).status, 403);
  assert.equal((await buyer.get("/api/admin/notifications")).status, 403);
  // Mağaza sahibi de yönetimin kutusunu okuyamaz: izin mağaza kapsamında.
  assert.equal((await magazaci.get("/api/admin/notifications")).status, 403);

  // Giriş yapılmamışsa hiçbiri açılmaz.
  assert.equal((await anon.get("/api/me/notifications")).status, 401);

  // Başkasının bildirimi okundu işaretlenemez ve varlığı ele verilmez.
  const { bildirim } = await bildirimBekle(magazaci, "/api/me/notifications", () => true, 1000);
  if (bildirim) {
    assert.equal((await buyer.post(`/api/me/notifications/${bildirim.id}/read`)).status, 404);
  }
});

test("yönetim kutusu mağaza başvurusunu toplar", opts, async () => {
  const admin = new Client(app.base);
  assert.ok((await admin.signIn(ADMIN_EMAIL, ADMIN_PASSWORD)).ok);
  await admin.post("/api/admin/notifications/read-all");

  const email = `bildirim${Date.now()}@example.com`;
  const aday = new Client(app.base);
  await aday.post("/api/auth/register", { fullName: "Bildirim Adayı", email, password: "AdaySatici1" });
  assert.ok((await aday.signIn(email, "AdaySatici1")).ok);

  const magazaAdi = `Bildirim Mağaza ${Date.now()}`;
  const basvuru = await aday.post("/api/me/store-application", {
    name: magazaAdi,
    description: "Bildirim testinde açıldı.",
    contactEmail: email,
    phone: "0555 111 22 33"
  });
  assert.equal(basvuru.status, 201, JSON.stringify(basvuru.data));

  const yonetime = await bildirimBekle(
    admin,
    "/api/admin/notifications",
    (b) => b.kind === "store.applied" && String(b.body).includes(magazaAdi)
  );
  assert.ok(yonetime.bildirim, "başvuru yönetimin kutusuna düşer");
  assert.equal(yonetime.bildirim.url, "/yonetim/magazalar");

  // Aynı olay başvuru sahibine de ayrı bir bildirim yazar.
  const adaya = await bildirimBekle(aday, "/api/me/notifications", (b) => b.kind === "store.applied");
  assert.ok(adaya.bildirim, "başvuru sahibi de haber alır");
  assert.notEqual(adaya.bildirim.id, yonetime.bildirim.id, "iki ayrı kutu, iki ayrı satır");
});

test("askıya alınan mağazanın sahibine e-posta ve bildirim gider", opts, async () => {
  const admin = new Client(app.base);
  assert.ok((await admin.signIn(ADMIN_EMAIL, ADMIN_PASSWORD)).ok);

  const email = `askida${Date.now()}@example.com`;
  const sahip = new Client(app.base);
  await sahip.post("/api/auth/register", { fullName: "Askıdaki Satıcı", email, password: "AdaySatici1" });
  assert.ok((await sahip.signIn(email, "AdaySatici1")).ok);
  const basvuru = await sahip.post("/api/me/store-application", {
    name: `Askı Mağaza ${Date.now()}`,
    description: "Askıya alma testinde açıldı.",
    contactEmail: email,
    phone: "0555 111 22 44"
  });
  assert.equal(basvuru.status, 201, JSON.stringify(basvuru.data));

  const durum = `/api/admin/stores/${basvuru.data.store.id}/status`;
  assert.equal((await admin.patch(durum, { status: "active" })).status, 200);
  assert.equal((await admin.patch(durum, { status: "suspended" })).status, 200);

  assert.ok(
    await app.outbox.waitFor((m) => m.to === email && m.subject === "Mağazanız askıya alındı"),
    "sahibine e-posta gider"
  );
  const { bildirim } = await bildirimBekle(sahip, "/api/me/notifications", (b) => b.kind === "store.suspended");
  assert.equal(bildirim?.url, "/destek");
});

test("süresinde ödenmeyen sipariş iptal olunca müşteri haber alır, mağaza almaz", opts, async () => {
  const urun = await firstProduct(1);
  const alici = new Client(app.base);
  assert.ok((await alici.signIn("musteri@donanex.test", DEMO_PASSWORD)).ok);
  await alici.post("/api/cart/items", { productId: urun.id, quantity: 1 });
  const siparis = await alici.post("/api/orders", checkout());
  assert.equal(siparis.status, 201, JSON.stringify(siparis.data));
  const { orderId, orderNumber } = siparis.data;

  // Yalnız bu sipariş eskitilir; öteki testlerin bekleyen siparişlerine dokunulmaz.
  await app.pool.query("UPDATE orders SET placed_at = NOW() - INTERVAL '400 days' WHERE id = $1", [orderId]);
  const sonuc = await app.commands.execute<Row>(new ExpireUnpaidOrdersCommand({ olderThanMinutes: 399 * 24 * 60 }));
  assert.equal(sonuc.expired, 1);

  const posta = await app.outbox.waitFor((m) => m.subject === `Siparişiniz iptal edildi — ${orderNumber}`);
  assert.equal(posta?.to, "misafir@example.com", "sipariş formundaki adrese gider");
  assert.match(String(posta?.text), /süresinde tamamlanmadığı için/);
  const { bildirim } = await bildirimBekle(
    alici,
    "/api/me/notifications",
    (b) => b.kind === "order.cancelled" && String(b.body).includes(orderNumber)
  );
  assert.match(String(bildirim?.body), /süresinde tamamlanmadığı için/);

  const magazaya = await app.pool.query("SELECT 1 FROM notifications WHERE scope = 'store' AND body LIKE $1", [`%${orderNumber}%`]);
  assert.equal(magazaya.rowCount, 0);
});

test("mağaza listesi sayfa sayfa eksiksiz gezilir", opts, async () => {
  const hepsi = (await anon.get("/api/storefront/stores?pageSize=100")).data;
  assert.ok(hepsi.total >= 4);
  assert.equal(hepsi.items.length, hepsi.total);

  const gezilen: string[] = [];
  for (let sayfa = 1; ; sayfa++) {
    const { data } = await anon.get(`/api/storefront/stores?pageSize=2&page=${sayfa}`);
    assert.equal(data.total, hepsi.total);
    assert.equal(data.page, sayfa);
    gezilen.push(...data.items.map((m: Row) => m.id));
    if (sayfa >= data.pages) break;
  }
  assert.deepEqual(gezilen, hepsi.items.map((m: Row) => m.id));

  const arama = (await anon.get(`/api/storefront/stores?q=${encodeURIComponent(hepsi.items[0].name)}`)).data;
  assert.ok(arama.total >= 1 && arama.items.some((m: Row) => m.id === hepsi.items[0].id));
});

test("aynı olay iki kez teslim edilse bildirim bir kez yazılır", opts, async () => {
  // Kuyruk en-az-bir-kez teslim ediyor: tüketici aynı olayı iki kez görebilir.
  // Burada o durum doğrudan kurgulanıyor, çünkü testte gerçek kuyruk yok.
  const kullanici = (await app.pool.query("SELECT id FROM users WHERE email = $1", ["musteri@donanex.test"])).rows[0];
  assert.ok(kullanici, "demo müşterisi olmalı");

  const olayId = `tekrar-${Date.now()}`;
  const taslak = {
    scope: "user" as const,
    scopeId: kullanici.id,
    kind: "order.paid",
    title: "Tekilleştirme denemesi",
    body: "Bu bildirim bir kez yazılmalı.",
    url: "/hesabim/siparisler"
  };

  const ilk = await app.commands.execute<{ items: Row[] }>(
    new RecordNotificationsCommand({ sourceEventId: olayId, drafts: [taslak] })
  );
  const ikinci = await app.commands.execute<{ items: Row[] }>(
    new RecordNotificationsCommand({ sourceEventId: olayId, drafts: [taslak] })
  );

  assert.equal(ilk.items.length, 1, "ilk teslim yazar");
  assert.equal(ikinci.items.length, 0, "ikinci teslim hiçbir şey yazmaz");

  const sayim = await app.pool.query("SELECT COUNT(*)::int AS n FROM notifications WHERE source_event_id = $1", [
    olayId
  ]);
  assert.equal(sayim.rows[0].n, 1);
});

test("mağaza panosu on dört günlük seriyi takvim boyunca verir", opts, async () => {
  const magazaci = new Client(app.base);
  assert.ok((await magazaci.signIn("teknoloji@donanex.test", DEMO_PASSWORD)).ok);
  const storeId = (await magazaci.get("/api/me")).data.stores?.[0]?.id;
  assert.ok(storeId, "mağaza sahibinin paneli olmalı");

  const pano = await magazaci.get(`/api/stores/${storeId}/dashboard`);
  assert.equal(pano.status, 200);

  const seri = pano.data.last14Days;
  assert.equal(seri.length, 14, "sipariş alınmayan günler de seride yer alır");

  /*
   * Takvim sürekliliği: seri bugünde biter ve günler ardışıktır. Boş günler
   * elenseydi grafik takvim boyunca değil "hareket olan günler" boyunca
   * uzardı — iki sakin hafta, yoğun bir hafta gibi görünürdü.
   */
  const gun = 24 * 60 * 60 * 1000;
  for (let i = 1; i < seri.length; i += 1) {
    const fark = Date.parse(`${seri[i].date}T00:00:00Z`) - Date.parse(`${seri[i - 1].date}T00:00:00Z`);
    assert.equal(fark, gun, `${seri[i - 1].date} ile ${seri[i].date} arasında boşluk var`);
  }

  // Ciro kuruş cinsinden ve sayıya çevrilebilir olmalı (sürücü BIGINT'i
  // metin veriyor; arayüz Number() ile çeviriyor).
  for (const nokta of seri) {
    assert.equal(typeof nokta.orders, "number");
    assert.ok(Number.isFinite(Number(nokta.revenueCents)), `${nokta.date}: ciro sayıya çevrilemiyor`);
  }

  // Serideki toplam ciro, panonun toplam cirosunu AŞAMAZ: seri son on dört
  // günü, toplam ise bütün zamanı kapsıyor.
  const seriToplam = seri.reduce((toplam: number, nokta: Row) => toplam + Number(nokta.revenueCents), 0);
  assert.ok(seriToplam <= pano.data.revenue.cents, "son 14 günün cirosu toplam ciroyu aşamaz");

  // Başka mağazanın panosu kapalı kalmaya devam ediyor.
  const yabanci = (await anon.get("/api/storefront/stores")).data.items.find((store: Row) => store.id !== storeId);
  assert.equal((await magazaci.get(`/api/stores/${yabanci.id}/dashboard`)).status, 403);
});

/* ------------------------------------------------- okunur sipariş adresleri */

test("sipariş detayı hem kimlikle hem sipariş numarasıyla açılır", opts, async () => {
  const product = await firstProduct(2);

  const buyer = new Client(app.base);
  assert.ok((await buyer.signIn("musteri@donanex.test", DEMO_PASSWORD)).ok);
  await buyer.post("/api/cart/items", { productId: product.id, quantity: 1 });
  const order = await buyer.post("/api/orders", checkout());
  assert.equal(order.status, 201, JSON.stringify(order.data));

  const kimlikle = await buyer.get(`/api/me/orders/${order.data.orderId}`);
  const numarayla = await buyer.get(`/api/me/orders/${order.data.orderNumber}`);

  assert.equal(kimlikle.status, 200);
  assert.equal(numarayla.status, 200, JSON.stringify(numarayla.data));
  assert.equal(numarayla.data.id, kimlikle.data.id, "iki adres aynı siparişi açar");

  /*
   * Küçük harfli numara da çalışmalı: kullanıcı adresi elle yazdığında
   * büyük/küçük harf yüzünden "bulunamadı" görmemeli.
   */
  const kucukHarf = await buyer.get(`/api/me/orders/${String(order.data.orderNumber).toLowerCase()}`);
  assert.equal(kucukHarf.status, 200);
  assert.equal(kucukHarf.data.id, kimlikle.data.id);

  /*
   * Numara tahmin edilebilir (sıralı). Bu yüzden sahiplik denetimi
   * DEĞİŞMEDİ: başkasının numarasını bilmek siparişi açmaya yetmiyor ve
   * yanıt "yok" ile "senin değil" arasında ayrım yapmıyor.
   */
  const baskasi = new Client(app.base);
  assert.ok((await baskasi.signIn("ahmet@donanex.test", DEMO_PASSWORD)).ok);
  assert.equal((await baskasi.get(`/api/me/orders/${order.data.orderNumber}`)).status, 404);

  // Serbest metin sorguya hiç ulaşmıyor: biçim denetimi önce çalışıyor.
  for (const gecersiz of ["abc", "PZ-2026-1005", "..%2F..%2Fetc%2Fpasswd"]) {
    assert.equal(
      (await buyer.get(`/api/me/orders/${gecersiz}`)).status,
      400,
      `${gecersiz} reddedilmeliydi`
    );
  }
});

test("yönetim ve mağaza panelleri de sipariş numarasıyla açılır", opts, async () => {
  const magazaci = new Client(app.base);
  assert.ok((await magazaci.signIn("teknoloji@donanex.test", DEMO_PASSWORD)).ok);
  const magaza = (await magazaci.get("/api/me")).data.stores?.[0];
  assert.ok(magaza?.id && magaza?.slug, "mağazanın kimliği ve kısa adı olmalı");

  const liste = await magazaci.get(`/api/stores/${magaza.id}/orders?pageSize=1`);
  const paket = liste.data.items[0];
  assert.ok(paket, "mağazanın en az bir paketi olmalı");

  // Paket kimliğiyle ve siparişin numarasıyla aynı paket açılıyor: bir
  // siparişin bir mağazada yalnızca BİR paketi olabilir.
  const kimlikle = await magazaci.get(`/api/stores/${magaza.id}/orders/${paket.packageId}`);
  const numarayla = await magazaci.get(`/api/stores/${magaza.id}/orders/${paket.orderNumber}`);
  assert.equal(numarayla.status, 200, JSON.stringify(numarayla.data));
  assert.equal(numarayla.data.packageId, kimlikle.data.packageId);

  // Mağaza kapsamı korunuyor: numara bilinse bile başka mağazanın paketi açılmaz.
  const yabanci = (await anon.get("/api/storefront/stores")).data.items.find((s: Row) => s.id !== magaza.id);
  assert.equal((await magazaci.get(`/api/stores/${yabanci.id}/orders/${paket.orderNumber}`)).status, 403);

  const admin = new Client(app.base);
  assert.ok((await admin.signIn(ADMIN_EMAIL, ADMIN_PASSWORD)).ok);
  const yonetim = await admin.get(`/api/admin/orders/${paket.orderNumber}`);
  assert.equal(yonetim.status, 200, JSON.stringify(yonetim.data));
  assert.equal(yonetim.data.orderNumber, paket.orderNumber);
});

/* ------------------------------------------- talep önceliği ve tam metin arama */

/** Sorgu dizesi; boş değerler atlanır. */
function qs(params: Record<string, unknown>): string {
  const arama = new URLSearchParams();
  for (const [ad, deger] of Object.entries(params)) {
    if (deger !== null && deger !== undefined && deger !== "") arama.set(ad, String(deger));
  }
  const metin = arama.toString();
  return metin ? `?${metin}` : "";
}

test("destek talepleri aranır, önceliklenir ve öncelik sırasına girer", opts, async () => {
  const magazaci = new Client(app.base);
  assert.ok((await magazaci.signIn("teknoloji@donanex.test", DEMO_PASSWORD)).ok);
  const storeId = (await magazaci.get("/api/me")).data.stores?.[0]?.id;
  assert.ok(storeId, "mağaza sahibinin paneli olmalı");

  const damga = Date.now();
  const ac = async (subject: string, message: string) => {
    const yanit = await anon.post("/api/support/tickets", {
      email: `talep${damga}@example.com`,
      fullName: "Talep Testi",
      subject,
      message,
      storeId
    });
    assert.equal(yanit.status, 201, JSON.stringify(yanit.data));
    return yanit.data.reference as string;
  };

  const kargo = await ac(`Kargom gecikti ${damga}`, "Siparişim bir haftadır yola çıkmadı.");
  const fatura = await ac(`Fatura sorunu ${damga}`, "Faturamda yanlış adres yazıyor.");
  const iade = await ac(`İade talebi ${damga}`, "Ürünü iade etmek istiyorum, kutusu açılmadı.");

  const bul = async (sorgu: string) => {
    const yanit = await magazaci.get(`/api/stores/${storeId}/tickets${qs({ q: sorgu, pageSize: 50 })}`);
    assert.equal(yanit.status, 200, JSON.stringify(yanit.data));
    return yanit.data;
  };

  /*
   * TAM METİN ARAMA, ILIKE değil: arama "kargolar" yazıyor, talepte "Kargom"
   * geçiyor. Harf dizisi olarak eşleşmiyorlar; Türkçe kök bulucu ikisini de
   * "kargo" köküne indirdiği için bulunuyor. ILIKE ile bu talep bulunamazdı.
   */
  const kokArama = await bul("kargolar");
  assert.ok(
    kokArama.items.some((t: Row) => t.reference === kargo),
    "kök bulucu 'kargolar' ile 'Kargom' taleplerini eşleştirmeli"
  );
  assert.ok(
    !kokArama.items.some((t: Row) => t.reference === fatura),
    "ilgisiz talep arama sonucuna girmemeli"
  );

  /*
   * Birden çok kelime VE ile birleşiyor: ikisi de geçmeyen talep gelmiyor.
   * Bu, arama kutusunun beklenen davranışı — yazdıkça sonuç daralır.
   */
  assert.equal((await bul(`kargolar fatura`)).total, 0, "iki kelime de geçmeli");

  /*
   * KÖK BULUCUNUN SINIRI, bilerek sınanıyor: PostgreSQL'in Türkçe kök
   * bulucusu isimlerde iyi ("kargom" ve "kargolar" aynı köke iner) ama fiil
   * çekimlerinde değil — "gecikti" ile "gecikiyor" ayrı kelime sayılıyor.
   * Burada bunu kayıt altına alıyoruz ki ileride biri "arama bozuk" diye
   * uğraşmasın; bu bir hata değil, kullanılan kök bulucunun kapsamı.
   */
  assert.equal((await bul("gecikiyor")).total, 0, "fiil çekimi köke inmiyor (bilinen sınır)");
  assert.ok((await bul("gecikti")).items.some((t: Row) => t.reference === kargo));

  // Mesaj metni de aranıyor, yalnızca konu değil.
  const mesajArama = await bul("kutusu açılmadı");
  assert.ok(mesajArama.items.some((t: Row) => t.reference === iade), "mesaj içinde de aranır");

  // Talep numarası yazıldığında doğrudan o talebe gidiliyor.
  const numaraArama = await bul(fatura);
  assert.equal(numaraArama.total, 1);
  assert.equal(numaraArama.items[0].reference, fatura);

  /*
   * Bozuk arama metni SORGUYU DÜŞÜRMEMELİ. websearch_to_tsquery serbest metni
   * olduğu gibi kabul ediyor; to_tsquery kullanılsaydı arama kutusuna yazarken
   * oluşan yarım ifadeler 500 üretirdi.
   */
  for (const bozuk of ["kargo &", '"', "( ) | &&", "!!!"]) {
    assert.equal((await bul(bozuk)).total >= 0, true, `${bozuk} sorguyu düşürmemeli`);
  }

  /* ----- öncelik ----- */

  const kimlikBul = async (reference: string) => {
    const liste = await magazaci.get(`/api/stores/${storeId}/tickets${qs({ q: reference })}`);
    return liste.data.items[0].id as string;
  };

  // Yeni talep "normal" başlar: açan kişi aciliyetini kendi seçemiyor.
  const kargoId = await kimlikBul(kargo);
  const ilkHal = await magazaci.get(`/api/stores/${storeId}/tickets/${kargoId}`);
  assert.equal(ilkHal.data.priority, "normal");

  assert.equal(
    (await magazaci.put(`/api/stores/${storeId}/tickets/${kargoId}`, { status: "in_progress", priority: "urgent" }))
      .status,
    200
  );
  const iadeId = await kimlikBul(iade);
  assert.equal(
    (await magazaci.put(`/api/stores/${storeId}/tickets/${iadeId}`, { status: "in_progress", priority: "high" }))
      .status,
    200
  );

  /*
   * Öncelik GÖNDERİLMEDİĞİNDE korunuyor. Varsayılan "normal" olsaydı, yalnızca
   * durum güncelleyen bir istek acil bir talebi sessizce normale düşürürdü.
   */
  assert.equal(
    (await magazaci.put(`/api/stores/${storeId}/tickets/${kargoId}`, { status: "answered" })).status,
    200
  );
  assert.equal((await magazaci.get(`/api/stores/${storeId}/tickets/${kargoId}`)).data.priority, "urgent");

  // Süzme
  const acilOlanlar = await magazaci.get(`/api/stores/${storeId}/tickets${qs({ priority: "urgent", pageSize: 50 })}`);
  assert.ok(acilOlanlar.data.items.every((t: Row) => t.priority === "urgent"));
  assert.ok(acilOlanlar.data.items.some((t: Row) => t.reference === kargo));

  // Tanınmayan süzgeç sessizce yok sayılmıyor, hata veriyor: yazım hatası olan
  // bir süzgeç "süzülmemiş liste" gibi görünmemeli.
  assert.equal((await magazaci.get(`/api/stores/${storeId}/tickets?priority=acil`)).status, 400);
  assert.equal((await magazaci.get(`/api/stores/${storeId}/tickets?status=yok`)).status, 400);

  const siralama = async () => {
    const liste = await magazaci.get(`/api/stores/${storeId}/tickets${qs({ pageSize: 50 })}`);
    return liste.data.items.map((t: Row) => t.reference) as string[];
  };

  /*
   * DURUM ÖNCELİĞİN ÖNÜNDE. Bu noktada "fatura" açık ve normal, "kargo" ise
   * acil ama yanıtlanmış. Yanıtlanmış bir talep, sırada bekleyen bir talebin
   * önüne geçmemeli: acil olması onu yeniden sıraya sokmaz.
   */
  const durumSirasi = await siralama();
  assert.ok(
    durumSirasi.indexOf(fatura) < durumSirasi.indexOf(kargo),
    "açık talep, yanıtlanmış acil talebin önünde olmalı"
  );

  /*
   * ÜÇÜ DE AYNI DURUMDAYKEN sıra önceliğe göre: acil, yüksek, normal.
   * Öncelik metin olduğu için alfabetik sırası yanlış olurdu
   * (high < normal < urgent); sıralama CASE ile sayıya çeviriyor.
   */
  for (const kimlik of [await kimlikBul(kargo), await kimlikBul(fatura)]) {
    assert.equal(
      (await magazaci.put(`/api/stores/${storeId}/tickets/${kimlik}`, { status: "in_progress" })).status,
      200
    );
  }

  const oncelikSirasi = await siralama();
  assert.ok(oncelikSirasi.indexOf(kargo) < oncelikSirasi.indexOf(iade), "acil, yüksekten önce gelmeli");
  assert.ok(oncelikSirasi.indexOf(iade) < oncelikSirasi.indexOf(fatura), "yüksek, normalden önce gelmeli");
});

/* ------------------------------------------------------------ talep ekleri */

/** En küçük geçerli PNG (1x1, şeffaf). Gerçek imza: ilk 8 bayt PNG başlığı. */
const PNG_1X1 = Buffer.from(
  "iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAQAAAC1HAwCAAAAC0lEQVR42mNkYAAAAAYAAjCB0C8AAAAASUVORK5CYII=",
  "base64"
);
const KUCUK_PDF = Buffer.from("%PDF-1.4\n1 0 obj<<>>endobj\ntrailer<<>>\n%%EOF\n", "ascii");

/** Ham gövdeli ek yükleme; dosya adı başlıkta, URL kodlu. */
async function ekYukle(client: Client, yol: string, icerik: Buffer, tur: string, ad: string) {
  const cookie = Object.entries(client.cookies)
    .map(([k, v]) => `${k}=${v}`)
    .join("; ");
  const yanit = await fetch(`${client.base}${yol}`, {
    method: "POST",
    headers: {
      "Content-Type": tur,
      "X-Dosya-Adi": encodeURIComponent(ad),
      ...(cookie ? { Cookie: cookie } : {}),
      ...(client.accessToken ? { Authorization: `Bearer ${client.accessToken}` } : {})
    },
    body: icerik
  });
  const metin = await yanit.text();
  let data: Row = {};
  try {
    data = JSON.parse(metin);
  } catch {
    data = { raw: metin.slice(0, 200) };
  }
  return { status: yanit.status, data };
}

async function ekIndir(client: Client, yol: string) {
  const yanit = await fetch(`${client.base}${yol}`, {
    headers: client.accessToken ? { Authorization: `Bearer ${client.accessToken}` } : {}
  });
  return { status: yanit.status, headers: yanit.headers, body: Buffer.from(await yanit.arrayBuffer()) };
}

test("talebe ek yüklenir, yalnızca talebe erişen indirir", opts, async () => {
  const magazaci = new Client(app.base);
  assert.ok((await magazaci.signIn("teknoloji@donanex.test", DEMO_PASSWORD)).ok);
  const storeId = (await magazaci.get("/api/me")).data.stores?.[0]?.id;

  const musteri = new Client(app.base);
  assert.ok((await musteri.signIn("musteri@donanex.test", DEMO_PASSWORD)).ok);

  const acilan = await musteri.post("/api/support/tickets", {
    email: "musteri@donanex.test",
    fullName: "Ayşe Yılmaz",
    subject: `Ek denemesi ${Date.now()}`,
    message: "Ekran görüntüsü ekliyorum.",
    storeId
  });
  assert.equal(acilan.status, 201, JSON.stringify(acilan.data));
  const ticketId = acilan.data.id;

  // Türkçe ad başlıkta kodlu taşınıyor ve bozulmadan geri geliyor.
  const ek = await ekYukle(musteri, `/api/me/tickets/${ticketId}/ekler`, PNG_1X1, "image/png", "Ekran_Görüntüsü.png");
  assert.equal(ek.status, 201, JSON.stringify(ek.data));
  assert.equal(ek.data.originalName, "Ekran_Görüntüsü.png");
  assert.equal(ek.data.contentType, "image/png");
  assert.equal(ek.data.isStaff, false);
  assert.equal(ek.data.fileName, undefined, "diskteki ad istemciye ASLA gönderilmez");

  // Mağaza aynı talebe PDF ekleyebiliyor; ek "ekip" olarak işaretleniyor.
  const pdf = await ekYukle(
    magazaci,
    `/api/stores/${storeId}/tickets/${ticketId}/ekler`,
    KUCUK_PDF,
    "application/pdf",
    "Fatura.pdf"
  );
  assert.equal(pdf.status, 201, JSON.stringify(pdf.data));
  assert.equal(pdf.data.isStaff, true);

  // Talep ayrıntısı iki eki de listeliyor, diskteki adı göstermeden.
  const ayrinti = await musteri.get(`/api/me/tickets/${ticketId}`);
  assert.equal(ayrinti.data.attachments.length, 2);
  assert.ok(ayrinti.data.attachments.every((a: Row) => a.fileName === undefined));

  // İndirme: içerik birebir, başlıklar güvenli.
  const indirilen = await ekIndir(musteri, `/api/me/tickets/${ticketId}/ekler/${ek.data.id}`);
  assert.equal(indirilen.status, 200);
  assert.ok(indirilen.body.equals(PNG_1X1), "indirilen dosya yüklenenle aynı");
  assert.match(String(indirilen.headers.get("content-disposition")), /^attachment;/, "tarayıcıda açılmaz, indirilir");
  assert.match(String(indirilen.headers.get("content-disposition")), /filename\*=UTF-8''Ekran_G%C3%B6r%C3%BCnt%C3%BCs%C3%BC\.png/);
  assert.equal(indirilen.headers.get("x-content-type-options"), "nosniff");
  assert.match(String(indirilen.headers.get("cache-control")), /no-store/);

  /*
   * ERİŞİM: talebi göremeyen eki de göremez. Başka bir müşteri ek kimliğini
   * bilse bile 404 alıyor; "yok" ile "senin değil" aynı yanıt.
   */
  const yabanci = new Client(app.base);
  assert.ok((await yabanci.signIn("ahmet@donanex.test", DEMO_PASSWORD)).ok);
  assert.equal((await ekIndir(yabanci, `/api/me/tickets/${ticketId}/ekler/${ek.data.id}`)).status, 404);
  assert.equal(
    (await ekYukle(yabanci, `/api/me/tickets/${ticketId}/ekler`, PNG_1X1, "image/png", "x.png")).status,
    404,
    "başkasının talebine ek yüklenemez"
  );
  assert.equal((await ekIndir(anon, `/api/me/tickets/${ticketId}/ekler/${ek.data.id}`)).status, 401);

  // Ekler "/yuklenen" altından herkese açık sunulmuyor: o uç ek klasörüne ulaşamıyor.
  const herkeseAcik = await fetch(`${app.base}/yuklenen/..%2Fekler%2F${ek.data.id}.png`);
  assert.equal(herkeseAcik.status, 404);

  // Yönetim her talebin ekine ulaşabiliyor (sistem geneli izin).
  const admin = new Client(app.base);
  assert.ok((await admin.signIn(ADMIN_EMAIL, ADMIN_PASSWORD)).ok);
  const yonetim = await ekIndir(admin, `/api/admin/tickets/${ticketId}/ekler/${pdf.data.id}`);
  assert.equal(yonetim.status, 200);
  assert.ok(yonetim.body.equals(KUCUK_PDF));

  // Başka mağaza bu talebin ekine ulaşamıyor.
  const baskaMagaza = (await anon.get("/api/storefront/stores")).data.items.find((s: Row) => s.id !== storeId);
  assert.equal((await ekIndir(magazaci, `/api/stores/${baskaMagaza.id}/tickets/${ticketId}/ekler/${ek.data.id}`)).status, 403);
});

test("ek türü baytlardan doğrulanır, boyut ve sayı sınırlıdır", opts, async () => {
  const musteri = new Client(app.base);
  assert.ok((await musteri.signIn("musteri@donanex.test", DEMO_PASSWORD)).ok);

  const acilan = await musteri.post("/api/support/tickets", {
    email: "musteri@donanex.test",
    fullName: "Ayşe Yılmaz",
    subject: `Sınır denemesi ${Date.now()}`,
    message: "Sınırları deniyorum."
  });
  const yol = `/api/me/tickets/${acilan.data.id}/ekler`;

  // "image/png" diyor ama içerik HTML: imza tutmadığı için reddediliyor.
  const sahte = await ekYukle(musteri, yol, Buffer.from("<script>alert(1)</script>"), "image/png", "zararsiz.png");
  assert.equal(sahte.status, 400, "tür istemcinin beyanından değil baytlardan okunur");

  // İzin verilmeyen tür kapıda duruyor.
  assert.equal((await ekYukle(musteri, yol, Buffer.from("merhaba"), "text/html", "a.html")).status, 415);

  // 5 MB'ı aşan dosya: anlaşılır bir 400 (nginx/Express'in kuru 413'ü değil).
  const buyuk = Buffer.concat([PNG_1X1, Buffer.alloc(5 * 1024 * 1024)]);
  assert.equal((await ekYukle(musteri, yol, buyuk, "image/png", "buyuk.png")).status, 400);

  // Dosya adındaki yol parçaları ve kontrol karakterleri temizleniyor.
  const yollu = await ekYukle(musteri, yol, PNG_1X1, "image/png", "..\\..\\Windows\\gizli\r\n.png");
  assert.equal(yollu.status, 201);
  assert.equal(yollu.data.originalName, "gizli.png");

  // Sayı sınırı: toplam 5. Biri zaten yüklendi, 4 tane daha sığar, 6.sı sığmaz.
  for (let i = 0; i < 4; i += 1) {
    assert.equal((await ekYukle(musteri, yol, PNG_1X1, "image/png", `ek${i}.png`)).status, 201);
  }
  const fazla = await ekYukle(musteri, yol, PNG_1X1, "image/png", "fazla.png");
  assert.equal(fazla.status, 409);
  assert.match(String(fazla.data.message), /en fazla 5/);

  // Reddedilen yüklemeler diskte sahipsiz dosya bırakmıyor.
  const kayit = await app.pool.query("SELECT COUNT(*)::int AS n FROM support_attachments WHERE ticket_id = $1", [
    acilan.data.id
  ]);
  assert.equal(kayit.rows[0].n, 5);
});

test("kapatılmış talebe müşteri ek ekleyemez", opts, async () => {
  const magazaci = new Client(app.base);
  assert.ok((await magazaci.signIn("teknoloji@donanex.test", DEMO_PASSWORD)).ok);
  const storeId = (await magazaci.get("/api/me")).data.stores?.[0]?.id;

  const musteri = new Client(app.base);
  assert.ok((await musteri.signIn("musteri@donanex.test", DEMO_PASSWORD)).ok);
  const acilan = await musteri.post("/api/support/tickets", {
    email: "musteri@donanex.test",
    fullName: "Ayşe Yılmaz",
    subject: `Kapanan talep ${Date.now()}`,
    message: "Kapanacak.",
    storeId
  });

  await magazaci.put(`/api/stores/${storeId}/tickets/${acilan.data.id}`, { status: "closed" });
  const yanit = await ekYukle(musteri, `/api/me/tickets/${acilan.data.id}/ekler`, PNG_1X1, "image/png", "geç.png");
  assert.equal(yanit.status, 409);
});

/* ================================================= vitrin, öneri, yorum, soru */

/** Mağaza sahibi ve kendi mağaza kimliği. */
async function magazaciGir() {
  const magazaci = new Client(app.base);
  assert.ok((await magazaci.signIn("teknoloji@donanex.test", DEMO_PASSWORD)).ok);
  const storeId = (await magazaci.get("/api/me")).data.stores?.[0]?.id as string;
  assert.ok(storeId, "mağaza sahibinin paneli olmalı");
  return { magazaci, storeId };
}

/** Testin kendi ürünü: fiyatı, stoğu ve stok kodu testin denetiminde. */
async function denemeUrunu(fiyat = "100.00", stok = 10) {
  const { magazaci, storeId } = await magazaciGir();
  const sku = `SKU-${Date.now()}-${Math.round(Math.random() * 1e6)}`;
  const govde = {
    name: `Sipariş Deneme ${sku}`,
    description: "Sipariş testi ürünü.",
    price: fiyat,
    stock: stok,
    sku,
    imageUrl: "/images/urunler/ssd.png",
    status: "active"
  };
  const urun = await magazaci.post(`/api/stores/${storeId}/products`, govde);
  assert.equal(urun.status, 201, JSON.stringify(urun.data));
  const stokOku = async () =>
    (await magazaci.get(`/api/stores/${storeId}/products?pageSize=100&q=${encodeURIComponent(sku)}`)).data.items[0].stock as number;
  return { magazaci, storeId, urun: urun.data, govde, sku, stokOku };
}

/** Her biri kendi sepetinde aynı üründen bir adet tutan ayrı misafirler. */
async function sepetliMisafirler(sayi: number, productId: string) {
  return Promise.all(
    Array.from({ length: sayi }, async (_, sira) => {
      const misafir = new Client(app.base);
      assert.equal((await misafir.post("/api/cart/items", { productId, quantity: 1 })).status, 201);
      const contact = { email: `yaris-${sira}-${Date.now()}@example.com`, fullName: "Yarış Alıcı", phone: "0555 000 11 22" };
      return { misafir, contact };
    })
  );
}

test("son stok: eşzamanlı alıcılar stoktan fazlasını alamaz", opts, async () => {
  const { urun, stokOku } = await denemeUrunu("100.00", 3);
  const alicilar = await sepetliMisafirler(10, urun.id);
  const yanitlar = await Promise.all(alicilar.map(({ misafir, contact }) => misafir.post("/api/orders", checkout({ contact }))));
  assert.equal(yanitlar.filter((y) => y.status === 201).length, 3, String(yanitlar.map((y) => y.status)));
  assert.ok(yanitlar.every((y) => y.status === 201 || y.status === 409), String(yanitlar.map((y) => y.status)));
  assert.equal(await stokOku(), 0);
});

test("kupon: tek haklı kupon eşzamanlı siparişlerde bir kez kullanılır", opts, async () => {
  const { magazaci, storeId, urun } = await denemeUrunu("100.00", 20);
  const kod = `TEK${Date.now().toString(36).toUpperCase()}`;
  const acilan = await magazaci.post(`/api/stores/${storeId}/coupons`, { code: kod, kind: "percent", percent: 10, usageLimit: 1 });
  assert.equal(acilan.status, 201, JSON.stringify(acilan.data));
  const alicilar = await sepetliMisafirler(8, urun.id);
  const yanitlar = await Promise.all(
    alicilar.map(({ misafir, contact }) => misafir.post("/api/orders", checkout({ contact, couponCode: kod })))
  );
  assert.equal(yanitlar.filter((y) => y.status === 201).length, 1, String(yanitlar.map((y) => y.status)));
  const kayit = await app.pool.query(
    "SELECT COUNT(*)::int AS n FROM coupon_redemptions r JOIN coupons c ON c.id = r.coupon_id WHERE c.code = $1",
    [kod]
  );
  assert.equal(kayit.rows[0].n, 1);
});

test("müşteri başka müşterinin siparişini göremez ve iptal edemez", opts, async () => {
  const { urun } = await denemeUrunu("100.00", 5);
  const sahibi = new Client(app.base);
  assert.ok((await sahibi.signIn("musteri@donanex.test", DEMO_PASSWORD)).ok);
  const yabanci = new Client(app.base);
  assert.ok((await yabanci.signIn("ahmet@donanex.test", DEMO_PASSWORD)).ok);
  await sahibi.delete("/api/cart");
  await sahibi.post("/api/cart/items", { productId: urun.id, quantity: 1 });
  const siparis = await sahibi.post("/api/orders", checkout());
  assert.equal(siparis.status, 201, JSON.stringify(siparis.data));

  for (const kimlik of [siparis.data.orderId, siparis.data.orderNumber]) {
    assert.equal((await yabanci.get(`/api/me/orders/${kimlik}`)).status, 404);
  }
  assert.equal((await yabanci.post(`/api/me/orders/${siparis.data.orderId}/cancel`)).status, 404);
  assert.equal((await yabanci.post(`/api/orders/${siparis.data.orderId}/payment`, { outcome: "success" })).status, 404);
  const liste = await yabanci.get("/api/me/orders?pageSize=60");
  assert.ok(!liste.data.items.some((o: { id: string }) => o.id === siparis.data.orderId));
});

test("çift tıklama: aynı sepetten eşzamanlı iki istek tek sipariş açar, stok bir kez düşer", opts, async () => {
  const { urun, stokOku } = await denemeUrunu("100.00", 10);
  const misafir = new Client(app.base);
  await misafir.post("/api/cart/items", { productId: urun.id, quantity: 2 });

  const [a, b] = await Promise.all([misafir.post("/api/orders", checkout()), misafir.post("/api/orders", checkout())]);
  const durumlar = [a.status, b.status].sort();
  assert.equal(durumlar.filter((d) => d === 201).length, 1, `tek sipariş açılmalı: ${durumlar}`);
  assert.ok(durumlar.some((d) => d === 400 || d === 409), "ikinci istek reddedilir");
  assert.equal(await stokOku(), 8, "stok yalnızca bir kez düştü");
});

test("Idempotency-Key: aynı deneme tekrarlanınca ilk siparişin yanıtı döner, yeni sipariş açılmaz", opts, async () => {
  const { urun, stokOku } = await denemeUrunu("50.00", 10);
  const misafir = new Client(app.base);
  await misafir.post("/api/cart/items", { productId: urun.id, quantity: 1 });
  const anahtar = { "Idempotency-Key": `deneme-${crypto.randomUUID()}` };

  const ilk = await misafir.post("/api/orders", checkout(), anahtar);
  assert.equal(ilk.status, 201, JSON.stringify(ilk.data));
  const tekrar = await misafir.post("/api/orders", checkout(), anahtar);
  assert.equal(tekrar.status, 201, "tekrar ilk yanıtı alır");
  assert.equal(tekrar.data.orderId, ilk.data.orderId);
  assert.equal(tekrar.data.orderNumber, ilk.data.orderNumber);
  assert.equal(await stokOku(), 9, "ikinci sipariş açılmadı");

  // Başka bir alıcı (başka e-posta) aynı anahtarla başkasının siparişini alamaz.
  const baska = new Client(app.base);
  await baska.post("/api/cart/items", { productId: urun.id, quantity: 1 });
  const baskaYanit = await baska.post(
    "/api/orders",
    checkout({ contact: { email: "baska-alici@example.com", fullName: "Başka Alıcı", phone: "0555 000 33 44" } }),
    anahtar
  );
  assert.equal(baskaYanit.status, 201);
  assert.notEqual(baskaYanit.data.orderId, ilk.data.orderId, "anahtar alıcıya bağlı");

  assert.equal((await new Client(app.base).post("/api/orders", checkout(), { "Idempotency-Key": "kisa" })).status, 400);
});

test("fiyat değiştiyse sipariş açılmaz, yeni toplam döner; onaylanınca açılır", opts, async () => {
  const { magazaci, storeId, urun, govde } = await denemeUrunu("100.00", 10);
  const misafir = new Client(app.base);
  await misafir.post("/api/cart/items", { productId: urun.id, quantity: 2 });
  const ekrandaki = (await misafir.get("/api/cart")).data.subtotal.cents;
  assert.equal(ekrandaki, 20000);

  // Alıcı ödeme sayfasındayken mağaza fiyatı değiştiriyor.
  const zam = await magazaci.put(`/api/stores/${storeId}/products/${urun.id}`, { ...govde, price: "120.00" });
  assert.equal(zam.status, 200, JSON.stringify(zam.data));

  const eski = await misafir.post("/api/orders", checkout({ expectedTotalCents: ekrandaki }));
  assert.equal(eski.status, 409, JSON.stringify(eski.data));
  assert.equal(eski.data.details?.reason, "price_changed");
  assert.equal(eski.data.details?.totalCents, 24000, "yeni toplam bildirilir");

  const yeni = await misafir.post("/api/orders", checkout({ expectedTotalCents: 24000 }));
  assert.equal(yeni.status, 201, JSON.stringify(yeni.data));
  assert.equal(yeni.data.total.cents, 24000);

  // Alan göndermeyen (eski) istemciler etkilenmez; geçersiz değer reddedilir.
  const eskiIstemci = new Client(app.base);
  await eskiIstemci.post("/api/cart/items", { productId: urun.id, quantity: 1 });
  assert.equal((await eskiIstemci.post("/api/orders", checkout({ expectedTotalCents: "yuz" }))).status, 400);
  assert.equal((await eskiIstemci.post("/api/orders", checkout())).status, 201);
});

test("sipariş satırı stok kodunu o anki haliyle saklar; ürün değişse de geçmiş sipariş değişmez", opts, async () => {
  const { magazaci, storeId, urun, govde, sku } = await denemeUrunu("75.00", 5);
  const alici = new Client(app.base);
  assert.ok((await alici.signIn("ahmet@donanex.test", DEMO_PASSWORD)).ok);
  await alici.post("/api/cart/items", { productId: urun.id, quantity: 1 });
  const siparis = await alici.post("/api/orders", checkout());
  assert.equal(siparis.status, 201, JSON.stringify(siparis.data));

  await magazaci.put(`/api/stores/${storeId}/products/${urun.id}`, { ...govde, name: "Yeni Ad", sku: `${sku}-YENI`, price: "999.00" });

  const detay = (await alici.get(`/api/me/orders/${siparis.data.orderNumber}`)).data;
  const kalem = detay.packages.flatMap((p: Row) => p.items).find((i: Row) => i.productId === urun.id);
  assert.equal(kalem.sku, sku, "stok kodu sipariş anındaki");
  assert.equal(kalem.name, govde.name, "ad sipariş anındaki");
  assert.equal(kalem.unitPrice.cents, 7500, "fiyat sipariş anındaki");
});

test("son gelenler: taslaktan yayına alınan ürün şeridin başına gelir", opts, async () => {
  const { magazaci, storeId } = await magazaciGir();
  const ad = `Son Gelen Deneme ${Date.now()}`;

  // Taslak oluştur: vitrinde görünmemeli.
  const taslak = await magazaci.post(`/api/stores/${storeId}/products`, {
    name: ad,
    description: "Yayın tarihi denemesi.",
    price: "199.90",
    stock: 5,
    imageUrl: "/images/urun-gorseli-yok.svg",
    status: "draft"
  });
  assert.equal(taslak.status, 201, JSON.stringify(taslak.data));
  let vitrin = await anon.get("/api/products?pageSize=6");
  assert.ok(!vitrin.data.items.some((u: Row) => u.name === ad), "taslak vitrinde görünmez");

  /*
   * Yayına al: oluşturulma tarihi eski kalsa da şeridin BAŞINA gelmeli.
   * Eskiden sıralama created_at'e bakıyordu ve taslaktan çıkan ürün
   * şeride hiç giremiyordu.
   */
  const yayin = await magazaci.patch(`/api/stores/${storeId}/products/${taslak.data.id}/status`, { status: "active" });
  assert.equal(yayin.status, 200, JSON.stringify(yayin.data));
  vitrin = await anon.get("/api/products?pageSize=6");
  assert.equal(vitrin.data.items[0].name, ad, "yeni yayına alınan ürün ilk sırada");
  assert.ok(vitrin.data.items[0].publishedAt, "yayın tarihi listede geliyor");

  /*
   * Taslağa alıp yeniden yayınlamak ürünü TEKRAR başa taşımaz: yayın tarihi
   * yalnızca ilk sefer yazılıyor. Yoksa mağaza ürünlerini kapatıp açarak ana
   * sayfanın üstüne itebilirdi.
   */
  const ilkTarih = vitrin.data.items[0].publishedAt;
  await magazaci.patch(`/api/stores/${storeId}/products/${taslak.data.id}/status`, { status: "draft" });
  await magazaci.patch(`/api/stores/${storeId}/products/${taslak.data.id}/status`, { status: "active" });
  const tekrar = (await anon.get("/api/products?pageSize=60")).data.items.find((u: Row) => u.name === ad);
  assert.equal(tekrar.publishedAt, ilkTarih, "yeniden yayın tarihi değiştirmez");
});

test("ürün formundan yeni kategori: bul ya da oluştur", opts, async () => {
  const { magazaci, storeId } = await magazaciGir();
  const ad = `Bellek ${Date.now()}`;

  const ilk = await magazaci.post(`/api/stores/${storeId}/categories`, { name: ad });
  assert.equal(ilk.status, 201, JSON.stringify(ilk.data));
  assert.equal(ilk.data.created, true);

  // Aynı ad, farklı büyük/küçük harf: yeni kategori AÇILMAZ, mevcut döner.
  const ikinci = await magazaci.post(`/api/stores/${storeId}/categories`, { name: ad.toUpperCase() });
  assert.equal(ikinci.status, 200);
  assert.equal(ikinci.data.created, false);
  assert.equal(ikinci.data.category.id, ilk.data.category.id);

  // Müşteri kategori açamaz; başka mağaza adına da açılamaz.
  const musteri = new Client(app.base);
  assert.ok((await musteri.signIn("musteri@donanex.test", DEMO_PASSWORD)).ok);
  assert.equal((await musteri.post(`/api/stores/${storeId}/categories`, { name: "Sahte" })).status, 403);
  assert.equal((await magazaci.post(`/api/stores/${storeId}/categories`, { name: "" })).status, 400);
});

test("ürün formundan yeni marka: bul ya da oluştur, ürünle marka sayfasına çıkar", opts, async () => {
  const { magazaci, storeId } = await magazaciGir();
  const ad = `Marka${Date.now()}`;

  const ilk = await magazaci.post(`/api/stores/${storeId}/brands`, { name: ad });
  assert.equal(ilk.status, 201, JSON.stringify(ilk.data));
  assert.equal(ilk.data.created, true);
  assert.equal(ilk.data.brand.verified, false, "mağazanın açtığı marka onaysız başlar");

  // Aynı ad, farklı büyük/küçük harf: yeni marka AÇILMAZ, mevcut döner.
  const ikinci = await magazaci.post(`/api/stores/${storeId}/brands`, { name: ad.toUpperCase() });
  assert.equal(ikinci.status, 200);
  assert.equal(ikinci.data.brand.id, ilk.data.brand.id);

  // Ürünü olmayan marka vitrinde yok, ürün formunun listesinde var.
  const vitrin = (await anon.get("/api/brands")).data.items as Row[];
  assert.ok(!vitrin.some((m) => m.id === ilk.data.brand.id), "boş marka vitrine çıkmaz");
  const form = (await anon.get("/api/brands?tumu=1")).data.items as Row[];
  assert.ok(form.some((m) => m.id === ilk.data.brand.id), "ürün formu bütün markaları görür");

  // Bu markayla yayınlanan ürün marka sayfasında ve vitrin listesinde görünür.
  const urun = await magazaci.post(`/api/stores/${storeId}/products`, {
    name: `${ad} Bellek`,
    description: "Marka testi.",
    price: "999.00",
    stock: 3,
    imageUrl: "/images/urunler/ssd.png",
    status: "active",
    brandId: ilk.data.brand.id
  });
  assert.equal(urun.status, 201, JSON.stringify(urun.data));
  const sayfa = await anon.get(`/api/brands/${ilk.data.brand.slug}`);
  assert.equal(sayfa.status, 200);
  assert.equal(sayfa.data.productCount, 1);
  assert.ok((await anon.get("/api/brands")).data.items.some((m: Row) => m.id === ilk.data.brand.id));

  // CSV ile içe aktarma: var olan marka (farklı yazımla) kullanılır, olmayan açılır, boş olan markasız kalır.
  const yeniAd = `Csv${Date.now()}`;
  const aktar = await magazaci.post(`/api/stores/${storeId}/products/bulk`, {
    products: [
      { name: `${ad} CSV 1`, price: "10.00", brand: ad.toLowerCase() },
      { name: `${ad} CSV 2`, price: "10.00", brand: yeniAd },
      { name: `${ad} CSV 3`, price: "10.00", brand: yeniAd.toUpperCase() },
      { name: `${ad} CSV 4`, price: "10.00" }
    ]
  });
  assert.equal(aktar.status, 201, JSON.stringify(aktar.data));
  const tumMarkalar = (await anon.get("/api/brands?tumu=1")).data.items as Row[];
  assert.equal(tumMarkalar.filter((m) => m.slug === ilk.data.brand.slug).length, 1, "var olan marka yeniden açılmadı");
  assert.equal(
    tumMarkalar.filter((m) => String(m.name).toLowerCase() === yeniAd.toLowerCase()).length,
    1,
    "yeni marka bir kez açıldı"
  );
  const panel = (await magazaci.get(`/api/stores/${storeId}/products?pageSize=100&q=${encodeURIComponent(`${ad} CSV`)}`))
    .data.items as Row[];
  const markasi = (no: number) => panel.find((u) => u.name === `${ad} CSV ${no}`)?.brandId ?? null;
  assert.equal(markasi(1), ilk.data.brand.id);
  assert.ok(markasi(2) && markasi(2) === markasi(3), "aynı yeni marka iki satırda tek kayıt");
  assert.equal(markasi(4), null, "marka boşsa ürün markasız");

  // Müşteri marka açamaz; boş ad reddedilir.
  const musteri = new Client(app.base);
  assert.ok((await musteri.signIn("musteri@donanex.test", DEMO_PASSWORD)).ok);
  assert.equal((await musteri.post(`/api/stores/${storeId}/brands`, { name: "Sahte" })).status, 403);
  assert.equal((await magazaci.post(`/api/stores/${storeId}/brands`, { name: "  " })).status, 400);
});

test("öneriler tamamlayıcı: mouse alana mouse önerilmez", opts, async () => {
  const urunler = (await anon.get("/api/products?pageSize=60")).data.items as Row[];
  const mouse = urunler.find((u) => u.categorySlug === "mouse");
  assert.ok(mouse, "demo verisinde mouse olmalı");

  const oneri = await anon.get(`/api/oneriler?urun=${mouse.id}&adet=12`);
  assert.equal(oneri.status, 200);
  assert.equal(oneri.data.basis, "tamamlayici");
  assert.ok(oneri.data.items.length > 0, "öneri boş olmamalı");
  assert.ok(
    oneri.data.items.every((u: Row) => u.categorySlug !== "mouse"),
    "sepetteki ürünün kategorisinden öneri gelmez"
  );
  assert.ok(!oneri.data.items.some((u: Row) => u.id === mouse.id), "ürünün kendisi önerilmez");
  assert.ok(oneri.data.items.every((u: Row) => u.stock > 0), "stokta olmayan ürün önerilmez");
  // İlk öneriler tamamlayıcı kategorilerden: klavye, kulaklık, monitör…
  assert.ok(["mousepad", "klavye", "kulaklik", "monitor"].includes(oneri.data.items[0].categorySlug));

  // Boş sepet: genel liste, farklı kategorilerden.
  const genel = await anon.get("/api/oneriler?adet=8");
  assert.equal(genel.data.basis, "genel");
  assert.ok(new Set(genel.data.items.map((u: Row) => u.categorySlug)).size > 1, "tek kategori listeyi doldurmaz");

  // Bozuk kimlik sessizce atlanıyor, hata vermiyor.
  assert.equal((await anon.get("/api/oneriler?urun=bozuk")).status, 200);
});

test("yorum: tek kişi tek yorum, satın alma rozeti, fotoğraf sınırı", opts, async () => {
  const deneme = await denemeUrunu("100.00", 10);
  const urun = deneme.urun as Row;
  const yol = `/api/urunler/${urun.id}/yorumlar`;

  // Giriş yapmadan yorum yazılamaz.
  assert.equal((await anon.post(yol, { rating: 5, body: "Harika bir ürün gerçekten." })).status, 401);

  const { musteri } = await teslimliMusteri(deneme, "Ahmet Çınar");

  assert.equal((await musteri.post(yol, { rating: 6, body: "Puan sınır dışı deneme." })).status, 400);
  assert.equal((await musteri.post(yol, { rating: 4, body: "kısa" })).status, 400, "en az 10 karakter");

  const ilk = await musteri.post(yol, { rating: 4, body: "Fiyatına göre gayet iyi bir ürün." });
  assert.equal(ilk.status, 201, JSON.stringify(ilk.data));
  assert.equal(ilk.data.authorName, "Ahmet Ç.", "ad kısaltılarak gösterilir");
  assert.equal(ilk.data.userId, undefined, "hesap numarası dışarı verilmez");

  // İkinci gönderim YENİ yorum açmaz, mevcutu günceller.
  const ikinci = await musteri.post(yol, { rating: 5, body: "Bir hafta kullandım, fikrim değişti: mükemmel." });
  assert.equal(ikinci.status, 200);
  assert.equal(ikinci.data.id, ilk.data.id);

  const liste = await anon.get(yol);
  const benim = liste.data.items.filter((y: Row) => y.authorName === "Ahmet Ç.");
  assert.equal(benim.length, 1, "kişi başına tek yorum");
  assert.equal(liste.data.summary.count >= 1, true);
  assert.ok(liste.data.summary.distribution.length === 5);

  // Listedeki kart aynı puanı taşır (yıldızlar bu alanlardan çizilir).
  const karttaki = (await anon.get(`/api/products?q=${encodeURIComponent(String(urun.name))}&pageSize=60`)).data.items.find((u: Row) => u.id === urun.id);
  assert.equal(karttaki.ratingCount, 1);
  assert.equal(karttaki.ratingAverage, 5);

  // Fotoğraf: en fazla 3; başkasının yorumuna eklenemez.
  const fotoYolu = `${yol}/${ilk.data.id}/fotograflar`;
  const yukle = (client: Client) =>
    fetch(`${app.base}${fotoYolu}`, {
      method: "POST",
      headers: { "Content-Type": "image/png", Authorization: `Bearer ${client.accessToken}` },
      body: PNG_1X1
    });
  for (let i = 0; i < 3; i += 1) assert.equal((await yukle(musteri)).status, 201);
  assert.equal((await yukle(musteri)).status, 409, "dördüncü fotoğraf reddedilir");

  const baskasi = new Client(app.base);
  assert.ok((await baskasi.signIn("musteri@donanex.test", DEMO_PASSWORD)).ok);
  assert.equal((await yukle(baskasi)).status, 404, "başkasının yorumuna fotoğraf eklenemez");

  // Fotoğraflar yorumla birlikte, herkese açık adresle geliyor.
  const sonra = (await anon.get(`${yol}?pageSize=30`)).data.items.find((y: Row) => y.id === ilk.data.id);
  assert.equal(sonra.photos.length, 3);
  assert.match(sonra.photos[0].imageUrl, /^\/yuklenen\/[0-9a-f]{32}\.png$/);

  // Mağaza kendi ürününe yorum yazamaz.
  const { magazaci, storeId } = await magazaciGir();
  const kendi = (await anon.get("/api/products?pageSize=60")).data.items.find((u: Row) => u.storeId === storeId);
  assert.equal(
    (await magazaci.post(`/api/urunler/${kendi.id}/yorumlar`, { rating: 5, body: "Kendi ürünümüz harika!!" })).status,
    409
  );
});

/** Kayıtlı yeni müşteri: ürünü alır, öder; teslim=true ise mağaza paketi teslim edilene dek ilerletir. */
async function teslimliMusteri(deneme: Awaited<ReturnType<typeof denemeUrunu>>, fullName = "Yorum Deneme", teslim = true) {
  const email = `yorum${Date.now()}${Math.round(Math.random() * 1e6)}@example.com`;
  const musteri = new Client(app.base);
  assert.equal((await musteri.post("/api/auth/register", { fullName, email, password: "YorumTest2026" })).status, 201);
  assert.ok((await musteri.signIn(email, "YorumTest2026")).ok);
  await musteri.post("/api/cart/items", { productId: deneme.urun.id, quantity: 1 });
  const siparis = await musteri.post("/api/orders", checkout({ contact: { email, fullName, phone: "0555 000 11 22" } }));
  assert.equal(siparis.status, 201, JSON.stringify(siparis.data));
  await musteri.post(`/api/orders/${siparis.data.orderId}/payment`, { outcome: "success" });
  const no = siparis.data.orderNumber as string;
  const paketYolu = `/api/stores/${deneme.storeId}/orders/${no}`;
  if (teslim) {
    for (const status of ["preparing", "shipped", "delivered"]) {
      assert.equal((await deneme.magazaci.patch(`${paketYolu}/status`, { status })).status, 200);
    }
  }
  return { musteri, email, no, paketYolu };
}

test("yorum hakkı: sipariş yoksa, ödeme bekliyorsa ya da teslim edilmediyse yorum reddedilir; teslimden sonra rozet", opts, async () => {
  const deneme = await denemeUrunu("100.00", 10);
  const yol = `/api/urunler/${deneme.urun.id}/yorumlar`;
  const govde = { rating: 5, body: "Teslim aldım, çok memnunum." };

  // Hiç siparişi olmayan kişi: API reddeder, "yorum-hakki" nedeni söyler.
  const yeni = new Client(app.base);
  const e1 = `yorumsuz${Date.now()}@example.com`;
  assert.equal((await yeni.post("/api/auth/register", { fullName: "Siparişsiz Kişi", email: e1, password: "YorumTest2026" })).status, 201);
  assert.ok((await yeni.signIn(e1, "YorumTest2026")).ok);
  assert.equal((await yeni.post(yol, govde)).status, 403);
  const hak0 = await yeni.get(`/api/urunler/${deneme.urun.id}/yorum-hakki`);
  assert.equal(hak0.data.canReview, false);
  assert.equal(hak0.data.reason, "no_purchase");
  assert.match(hak0.data.message, /teslim edilmiş bir siparişiniz olmalı/);
  assert.equal((await anon.get(`/api/urunler/${deneme.urun.id}/yorum-hakki`)).status, 401);

  // Ödeme bekleyen sipariş hak vermez.
  await yeni.post("/api/cart/items", { productId: deneme.urun.id, quantity: 1 });
  const bekleyen = await yeni.post("/api/orders", checkout({ contact: { email: e1, fullName: "Siparişsiz Kişi", phone: "0555 000 33 44" } }));
  assert.equal(bekleyen.status, 201, JSON.stringify(bekleyen.data));
  assert.equal((await yeni.post(yol, govde)).status, 403, "ödenmemiş sipariş");
  assert.equal((await yeni.get(`/api/urunler/${deneme.urun.id}/yorum-hakki`)).data.reason, "no_purchase");

  // Ödenmiş, teslim edilmemiş: hak yok, neden "teslim bekleniyor".
  const { musteri, paketYolu } = await teslimliMusteri(deneme, "Teslim Bekleyen", false);
  assert.equal((await musteri.post(yol, govde)).status, 403);
  assert.equal((await musteri.get(`/api/urunler/${deneme.urun.id}/yorum-hakki`)).data.reason, "not_delivered");

  // Teslim edilince: hak doğar. İstemcinin gönderdiği kimlik ve rozet alanları yok sayılır.
  for (const status of ["preparing", "shipped", "delivered"]) {
    assert.equal((await deneme.magazaci.patch(`${paketYolu}/status`, { status })).status, 200);
  }
  assert.equal((await musteri.get(`/api/urunler/${deneme.urun.id}/yorum-hakki`)).data.canReview, true);
  const yorum = await musteri.post(yol, { ...govde, verifiedPurchase: false, userId: "x", orderItemId: "x", storeId: "x" });
  assert.equal(yorum.status, 201, JSON.stringify(yorum.data));
  assert.equal(yorum.data.verifiedPurchase, true, "rozet yalnızca sunucudaki sipariş kanıtından gelir");

  // Yorum yazıldıktan sonra düzenleme açık; hak tüketildi ama yorum güncellenebilir.
  const hakSonra = await musteri.get(`/api/urunler/${deneme.urun.id}/yorum-hakki`);
  assert.equal(hakSonra.data.hasReview, true);
  assert.deepEqual(hakSonra.data.review, { rating: govde.rating, body: govde.body }, "kendi yorumu forma gelir");
  assert.equal((await yeni.get(`/api/urunler/${deneme.urun.id}/yorum-hakki`)).data.review, undefined, "başkasının yorumu sızmaz");
  assert.equal((await musteri.post(yol, { rating: 4, body: "Biraz düşündüm, dört yıldız." })).status, 200);

  // Başkasının siparişi yetmez: aynı ürüne siparişi olmayan kişi yine reddedilir.
  assert.equal((await yeni.post(yol, govde)).status, 403);

  // Satın alınmamış başka ürüne yorum hakkı doğmaz (aynı mağaza, aynı müşteri).
  const baskaUrun = await denemeUrunu("80.00", 5);
  assert.equal((await musteri.post(`/api/urunler/${baskaUrun.urun.id}/yorumlar`, govde)).status, 403);
});

test("yorum hakkı: eşzamanlı çift gönderim tek yorum bırakır", opts, async () => {
  const deneme = await denemeUrunu("100.00", 10);
  const yol = `/api/urunler/${deneme.urun.id}/yorumlar`;
  const { musteri } = await teslimliMusteri(deneme, "Çift Tık");
  // Kilitsiz, geç kalan istek hak sorgusunu birincinin commit'inden sonra çalıştırıp 403 alırdı.
  const yanitlar = await Promise.all(
    Array.from({ length: 8 }, () => musteri.post(yol, { rating: 5, body: "Aynı anda sekiz kez gönderildi." }))
  );
  const durumlar = yanitlar.map((y) => y.status).sort();
  assert.deepEqual(durumlar, [200, 200, 200, 200, 200, 200, 200, 201], JSON.stringify(durumlar));
  const liste = (await anon.get(yol)).data;
  assert.equal(liste.summary.count, 1, "tek kayıt");
});

test("yorum hakkı: aynı kişinin gönderimleri (kişi, ürün) kilidinde sıraya girer; kilit açılınca tamamlanır", opts, async () => {
  // Eşzamanlılık testi yarışa bağlı kalmasın diye kilit elle tutuluyor: kilitsiz kod beklemeden ilerlerdi.
  const deneme = await denemeUrunu("100.00", 10);
  const yol = `/api/urunler/${deneme.urun.id}/yorumlar`;
  const { musteri } = await teslimliMusteri(deneme, "Kilit Deneme");
  const kullaniciId = (await musteri.get("/api/me")).data.id as string;

  const tutan = await app.pool.connect();
  try {
    await tutan.query("BEGIN");
    await tutan.query("SELECT pg_advisory_xact_lock(hashtextextended($1, 0))", [reviewSlotKey(kullaniciId, deneme.urun.id)]);
    let bitti = false;
    const gonderim = musteri.post(yol, { rating: 5, body: "Kilit tutulurken gönderildi." }).then((y) => {
      bitti = true;
      return y;
    });
    await new Promise((r) => setTimeout(r, 700));
    assert.equal(bitti, false, "kilit tutulurken gönderim ilerlememeli");
    await tutan.query("COMMIT");
    const y = await gonderim;
    assert.equal(y.status, 201, JSON.stringify(y.data));
  } finally {
    await tutan.query("ROLLBACK").catch(() => {});
    tutan.release();
  }
  assert.equal((await anon.get(yol)).data.summary.count, 1);
});

test("soru-cevap: müşteri sorar, yalnızca satıcı yanıtlar, soran haber alır", opts, async () => {
  const { magazaci, storeId } = await magazaciGir();
  const urun = (await anon.get("/api/products?pageSize=60")).data.items.find((u: Row) => u.storeId === storeId) as Row;
  const yol = `/api/urunler/${urun.id}/sorular`;

  assert.equal((await anon.post(yol, { body: "Garantisi kaç yıl?" })).status, 401);

  const musteri = new Client(app.base);
  assert.ok((await musteri.signIn("musteri@donanex.test", DEMO_PASSWORD)).ok);
  const metin = `Garantisi kaç yıl? ${Date.now()}`;
  const soru = await musteri.post(yol, { body: metin });
  assert.equal(soru.status, 201, JSON.stringify(soru.data));

  // Mağazanın kutusuna "yeni ürün sorusu" düşüyor.
  const magazaBildirimi = await bildirimBekle(
    magazaci,
    `/api/stores/${storeId}/notifications`,
    (b) => b.kind === "product.question_asked" && String(b.body).includes(metin)
  );
  assert.ok(magazaBildirimi.bildirim, "mağaza soru bildirimini alır");

  // Başka bir müşteri ya da başka mağazanın satıcısı yanıtlayamaz.
  const yanitYolu = `${yol}/${soru.data.id}/yanit`;
  const digerMusteri = new Client(app.base);
  assert.ok((await digerMusteri.signIn("ahmet@donanex.test", DEMO_PASSWORD)).ok);
  assert.equal((await digerMusteri.post(yanitYolu, { body: "İki yıl." })).status, 403);
  const rakip = new Client(app.base);
  assert.ok((await rakip.signIn("oyuncu@donanex.test", DEMO_PASSWORD)).ok);
  assert.equal((await rakip.post(yanitYolu, { body: "Bizde daha ucuz." })).status, 403);

  const yanit = await magazaci.post(yanitYolu, { body: "Ürün iki yıl üretici garantilidir." });
  assert.equal(yanit.status, 201, JSON.stringify(yanit.data));
  assert.equal(yanit.data.authorName, urun.storeName, "yanıtın altında mağazanın adı görünür");

  // Herkese açık listede soru yanıtıyla birlikte; soranın hesap numarası yok.
  const liste = await anon.get(yol);
  const kayit = liste.data.items.find((q: Row) => q.id === soru.data.id);
  assert.equal(kayit.answers.length, 1);
  assert.equal(kayit.userId, undefined);

  // Soran hem bildirim hem e-posta alıyor.
  const bildirim = await bildirimBekle(musteri, "/api/me/notifications", (b) => b.kind === "product.question_answered");
  assert.ok(bildirim.bildirim, "soru sahibi yanıt bildirimini alır");
  assert.match(String(bildirim.bildirim.url), /#sorular$/);
  assert.ok(await app.outbox.waitFor((m) => m.subject.startsWith("Sorunuz yanıtlandı")), "e-posta da gider");
});

test("bildirim tercihleri: kapatılan konu ne e-posta ne site içi gider, zorunlu bildirim gelir, dökümde yer alır", opts, async () => {
  const { magazaci, urun } = await denemeUrunu("100.00", 10);
  const yol = "/api/me/notification-preferences";
  assert.equal((await anon.get(yol)).status, 401);
  assert.equal((await anon.put(yol, { topics: [] })).status, 401);

  const email = `tercih${Date.now()}@example.com`;
  const musteri = new Client(app.base);
  assert.equal((await musteri.post("/api/auth/register", { fullName: "Tercih Deneme", email, password: "TercihTest2026" })).status, 201);
  assert.ok((await musteri.signIn(email, "TercihTest2026")).ok);

  // Başlangıçta her şey açık.
  const ilk = (await musteri.get(yol)).data.topics as Row[];
  assert.equal(ilk.length, 3);
  assert.ok(ilk.every((t) => t.email && t.inApp));
  assert.equal((await musteri.put(yol, { topics: [{ topic: "feedback", email: false, inApp: false }] })).status, 400);

  const secim = ilk.map((t) => (t.topic === "feedback" ? { ...t, email: false, inApp: false } : t));
  const kayit = await musteri.put(yol, { topics: secim });
  assert.equal(kayit.status, 200, JSON.stringify(kayit.data));
  assert.deepEqual((await musteri.get(yol)).data.topics, secim);

  const soruYolu = `/api/urunler/${urun.id}/sorular`;
  const soru = await musteri.post(soruYolu, { body: `Kutu içeriğinde kablo var mı? ${Date.now()}` });
  assert.equal(soru.status, 201, JSON.stringify(soru.data));
  assert.equal((await magazaci.post(`${soruYolu}/${soru.data.id}/yanit`, { body: "Evet, kutuda kablo var." })).status, 201);

  // Sipariş bildirimi kapatılamaz. Olaylar sırayla işlendiği için bu geldiğinde
  // yukarıdaki yanıt olayı da işlenmiştir.
  await musteri.post("/api/cart/items", { productId: urun.id, quantity: 1 });
  const siparis = await musteri.post("/api/orders", checkout({ contact: { email, fullName: "Tercih Deneme", phone: "0555 000 11 22" } }));
  assert.equal(siparis.status, 201, JSON.stringify(siparis.data));
  const zorunlu = await bildirimBekle(musteri, "/api/me/notifications", (b) => b.kind === "order.placed");
  assert.ok(zorunlu.bildirim, "zorunlu bildirim gelir");

  const kutu = (await musteri.get("/api/me/notifications")).data.items as Row[];
  assert.ok(!kutu.some((b) => b.kind === "product.question_answered"), "kapatılan konu kutuya düşmez");
  assert.ok(
    !app.outbox.messages.some((m) => m.to === email && m.subject.startsWith("Sorunuz yanıtlandı")),
    "kapatılan konunun e-postası gitmez"
  );

  const dokum = (await musteri.get("/api/me/data-export")).data;
  assert.deepEqual(dokum.notificationMutes, [
    { topic: "feedback", channel: "email" },
    { topic: "feedback", channel: "in_app" }
  ]);
});

/* ================================================= iade (cayma) akışı */

test("iade: teslimden sonra talep, ret, onay, kalem kalem stoğa kabul, para iadesi, paket iade edildi", opts, async () => {
  const a = await denemeUrunu("100.00", 10);
  const b = await denemeUrunu("50.00", 10);
  const { magazaci, storeId } = a;

  const email = `iade${Date.now()}@example.com`;
  const musteri = new Client(app.base);
  assert.equal((await musteri.post("/api/auth/register", { fullName: "İade Deneme", email, password: "IadeTest2026" })).status, 201);
  assert.ok((await musteri.signIn(email, "IadeTest2026")).ok);

  await musteri.post("/api/cart/items", { productId: a.urun.id, quantity: 2 });
  await musteri.post("/api/cart/items", { productId: b.urun.id, quantity: 1 });
  const iletisim = { email, fullName: "İade Deneme", phone: "0555 000 77 88" };
  const siparis = await musteri.post("/api/orders", checkout({ contact: iletisim }));
  assert.equal(siparis.status, 201, JSON.stringify(siparis.data));
  await musteri.post(`/api/orders/${siparis.data.orderId}/payment`, { outcome: "success" });
  const no = siparis.data.orderNumber as string;
  const paketYolu = `/api/stores/${storeId}/orders/${no}`;
  const paketId = (await magazaci.get(paketYolu)).data.packageId as string;
  const stokA = await a.stokOku();
  const stokB = await b.stokOku();

  // Teslim edilmeden talep açılamaz.
  const kalem = (urun: Row, quantity: number) => ({ productId: urun.id, quantity });
  const erken = await musteri.post("/api/me/returns", { packageId: paketId, reason: "defective", items: [kalem(a.urun, 1)] });
  assert.equal(erken.status, 409, JSON.stringify(erken.data));

  for (const status of ["preparing", "shipped", "delivered"]) {
    assert.equal((await magazaci.patch(`${paketYolu}/status`, { status })).status, 200);
  }
  const detay = (await musteri.get(`/api/me/orders/${no}`)).data;
  assert.ok(detay.packages[0].returnableUntil, "son iade tarihi gösterilir");
  assert.deepEqual(detay.packages[0].returns, []);

  // Başkası bu paket için talep açamaz.
  const yabanci = new Client(app.base);
  assert.ok((await yabanci.signIn("musteri@donanex.test", DEMO_PASSWORD)).ok);
  assert.equal((await yabanci.post("/api/me/returns", { packageId: paketId, reason: "defective", items: [kalem(a.urun, 1)] })).status, 404);

  // Doğrulama: fazla adet, "diğer" açıklamasız.
  assert.equal((await musteri.post("/api/me/returns", { packageId: paketId, reason: "defective", items: [kalem(a.urun, 3)] })).status, 409);
  assert.equal((await musteri.post("/api/me/returns", { packageId: paketId, reason: "other", items: [kalem(a.urun, 1)] })).status, 400);

  // 1) Talep, ret (gerekçe zorunlu). Reddedilen adet yeniden istenebilir.
  const sira1 = app.outbox.messages.length;
  const ilk = await musteri.post("/api/me/returns", { packageId: paketId, reason: "changed_mind", items: [kalem(a.urun, 1)] });
  assert.equal(ilk.status, 201, JSON.stringify(ilk.data));
  assert.match(ilk.data.reference, /^IA-\d{4}-\d{6}$/);
  assert.ok(await app.outbox.waitFor((m) => m.to === email && m.subject.includes(ilk.data.reference), 5000, sira1), "talep e-postası");
  assert.equal(
    (await musteri.post("/api/me/returns", { packageId: paketId, reason: "defective", items: [kalem(b.urun, 1)] })).status,
    409,
    "pakette aynı anda tek açık talep"
  );
  const kararYolu = (ref: string) => `/api/stores/${storeId}/returns/${ref}`;
  assert.equal((await magazaci.post(`${kararYolu(ilk.data.reference)}/complete`, { items: [] })).status, 409, "onaysız tamamlanmaz");
  assert.equal((await magazaci.post(`${kararYolu(ilk.data.reference)}/decision`, { decision: "reject" })).status, 400, "ret gerekçesiz olmaz");
  const ret = await magazaci.post(`${kararYolu(ilk.data.reference)}/decision`, { decision: "reject", note: "Ambalaj açılmış." });
  assert.equal(ret.status, 200, JSON.stringify(ret.data));
  assert.ok(await app.outbox.waitFor((m) => m.to === email && m.subject.startsWith("İade talebiniz reddedildi"), 5000, sira1));
  assert.equal((await musteri.post(`${kararYolu(ilk.data.reference)}/decision`, { decision: "approve" })).status, 403, "müşteri karar veremez");

  // 2) Talep, onay; elle "iade edildi" engellenir; tamamla (yeniden satılabilir).
  const ikinci = await musteri.post("/api/me/returns", { packageId: paketId, reason: "defective", note: "Açılmıyor.", items: [kalem(a.urun, 1)] });
  assert.equal(ikinci.status, 201, JSON.stringify(ikinci.data));
  const liste = (await magazaci.get(`/api/stores/${storeId}/returns?status=requested`)).data;
  assert.ok(liste.items.some((r: Row) => r.reference === ikinci.data.reference), "mağaza listesinde");
  assert.equal((await magazaci.get(kararYolu(ikinci.data.reference))).data.items[0].quantity, 1);
  assert.equal((await magazaci.post(`${kararYolu(ikinci.data.reference)}/decision`, { decision: "approve" })).status, 200);
  assert.equal((await magazaci.patch(`${paketYolu}/status`, { status: "refunded" })).status, 409, "açık talep varken elle iade yok");
  const tamam = await magazaci.post(`${kararYolu(ikinci.data.reference)}/complete`, {
    items: [{ productId: a.urun.id, condition: "resaleable" }]
  });
  assert.equal(tamam.status, 200, JSON.stringify(tamam.data));
  assert.equal(Number(tamam.data.refundCents), 10000);
  assert.equal(tamam.data.packageStatus, "delivered", "paketin kalanı müşteride");
  assert.equal(await a.stokOku(), stokA + 1, "yeniden satılabilir ürün stoğa döndü");
  assert.ok(await app.outbox.waitFor((m) => m.to === email && m.subject.startsWith("İadeniz tamamlandı"), 5000, sira1));

  // Cayma süresi dolduysa talep açılamaz.
  await app.pool.query("UPDATE order_packages SET delivered_at = NOW() - INTERVAL '15 days' WHERE id = $1", [paketId]);
  const gec = await musteri.post("/api/me/returns", { packageId: paketId, reason: "defective", items: [kalem(b.urun, 1)] });
  assert.equal(gec.status, 409);
  assert.match(String(gec.data.message), /süresi doldu/);
  await app.pool.query("UPDATE order_packages SET delivered_at = NOW() WHERE id = $1", [paketId]);

  // 3) Kalan her şey: biri hasarlı, stoğa girmez; paket "iade edildi" olur.
  const ucuncu = await musteri.post("/api/me/returns", {
    packageId: paketId,
    reason: "damaged_in_shipping",
    items: [kalem(a.urun, 1), kalem(b.urun, 1)]
  });
  assert.equal(ucuncu.status, 201, JSON.stringify(ucuncu.data));
  await magazaci.post(`${kararYolu(ucuncu.data.reference)}/decision`, { decision: "approve" });
  const eksik = await magazaci.post(`${kararYolu(ucuncu.data.reference)}/complete`, { items: [{ productId: a.urun.id, condition: "damaged" }] });
  assert.equal(eksik.status, 400, "her kalem işaretlenmeli");
  const son = await magazaci.post(`${kararYolu(ucuncu.data.reference)}/complete`, {
    items: [
      { productId: a.urun.id, condition: "damaged" },
      { productId: b.urun.id, condition: "resaleable" }
    ]
  });
  assert.equal(son.status, 200, JSON.stringify(son.data));
  assert.equal(son.data.packageStatus, "refunded");
  assert.equal(await a.stokOku(), stokA + 1, "hasarlı ürün stoğa girmedi");
  assert.equal(await b.stokOku(), stokB + 1);

  const sonDetay = (await musteri.get(`/api/me/orders/${no}`)).data;
  assert.equal(sonDetay.packages[0].status, "refunded");
  assert.equal(sonDetay.packages[0].refunded.cents, 25000, "iki iade: 100 + (100 + 50)");
  assert.equal(sonDetay.packages[0].returns.length, 3);
  const iadeler = await app.pool.query("SELECT kind, amount_cents FROM refunds WHERE package_id = $1 ORDER BY created_at", [paketId]);
  assert.deepEqual(
    iadeler.rows.map((r) => [r.kind, Number(r.amount_cents)]),
    [
      ["return", 10000],
      ["return", 15000]
    ]
  );
  assert.equal((await musteri.post("/api/me/returns", { packageId: paketId, reason: "defective", items: [kalem(b.urun, 1)] })).status, 409);
  assert.equal((await musteri.get("/api/me/returns")).data.total, 3);
});

test("garanti: talep, ret, kabul; onarım / değişim (stoktan düşer) / para iadesi; süre ve iade kuralları", opts, async () => {
  const a = await denemeUrunu("200.00", 10);
  const b = await denemeUrunu("40.00", 1);
  const { magazaci, storeId } = a;

  const email = `garanti${Date.now()}@example.com`;
  const musteri = new Client(app.base);
  assert.equal((await musteri.post("/api/auth/register", { fullName: "Garanti Deneme", email, password: "GarantiTest2026" })).status, 201);
  assert.ok((await musteri.signIn(email, "GarantiTest2026")).ok);
  await musteri.post("/api/cart/items", { productId: a.urun.id, quantity: 3 });
  await musteri.post("/api/cart/items", { productId: b.urun.id, quantity: 1 });
  const siparis = await musteri.post("/api/orders", checkout({ contact: { email, fullName: "Garanti Deneme", phone: "0555 000 88 99" } }));
  assert.equal(siparis.status, 201, JSON.stringify(siparis.data));
  await musteri.post(`/api/orders/${siparis.data.orderId}/payment`, { outcome: "success" });
  const no = siparis.data.orderNumber as string;
  const paketYolu = `/api/stores/${storeId}/orders/${no}`;
  const paketId = (await magazaci.get(paketYolu)).data.packageId as string;
  const talepAc = (govde: Row) => musteri.post("/api/me/warranty-claims", { packageId: paketId, ...govde });
  const ariza = "Ürün bir süre sonra açılmıyor, ışık yanmıyor.";

  assert.equal((await talepAc({ productId: a.urun.id, description: ariza })).status, 409, "teslimden önce olmaz");
  for (const status of ["preparing", "shipped", "delivered"]) await magazaci.patch(`${paketYolu}/status`, { status });
  assert.ok((await musteri.get(`/api/me/orders/${no}`)).data.packages[0].warrantyUntil, "garanti bitişi gösterilir");

  assert.equal((await talepAc({ productId: a.urun.id, description: "bozuk" })).status, 400, "açıklama kısa");
  assert.equal((await talepAc({ productId: a.urun.id, quantity: 4, description: ariza })).status, 409, "satın alınandan fazla");

  // Süre dolduysa talep açılamaz (teslim 2 yıl + 1 gün önce).
  await app.pool.query("UPDATE order_packages SET delivered_at = NOW() - INTERVAL '2 years 1 day' WHERE id = $1", [paketId]);
  const gec = await talepAc({ productId: a.urun.id, description: ariza });
  assert.equal(gec.status, 409);
  assert.match(String(gec.data.message), /Garanti süresi doldu/);
  await app.pool.query("UPDATE order_packages SET delivered_at = NOW() - INTERVAL '200 days' WHERE id = $1", [paketId]);

  // 1) Talep, aynı üründe ikinci açık talep olmaz; ret gerekçeli.
  const sira = app.outbox.messages.length;
  const ilk = await talepAc({ productId: a.urun.id, description: ariza });
  assert.equal(ilk.status, 201, JSON.stringify(ilk.data));
  assert.match(ilk.data.reference, /^GT-\d{4}-\d{6}$/);
  assert.equal((await talepAc({ productId: a.urun.id, quantity: 3, description: ariza })).status, 409, "açık talepteki adet düşülür");
  const yol = (ref: string) => `/api/stores/${storeId}/warranty-claims/${ref}`;
  assert.equal((await magazaci.post(`${yol(ilk.data.reference)}/resolve`, { resolution: "replaced" })).status, 409, "kabulsüz sonuç yok");
  assert.equal((await magazaci.post(`${yol(ilk.data.reference)}/decision`, { decision: "reject" })).status, 400);
  assert.equal(
    (await magazaci.post(`${yol(ilk.data.reference)}/decision`, { decision: "reject", note: "Sıvı teması, garanti dışı." })).status,
    200
  );
  assert.ok(await app.outbox.waitFor((m) => m.to === email && m.subject.startsWith("Garanti talebiniz reddedildi"), 5000, sira));
  assert.equal((await musteri.post(`${yol(ilk.data.reference)}/decision`, { decision: "approve" })).status, 403, "müşteri karar veremez");

  // 2) Kabul + onarım (not zorunlu): stok değişmez, para iadesi yok.
  const stokA = await a.stokOku();
  const onarim = await talepAc({ productId: a.urun.id, description: ariza });
  await magazaci.post(`${yol(onarim.data.reference)}/decision`, { decision: "approve" });
  assert.equal((await magazaci.post(`${yol(onarim.data.reference)}/resolve`, { resolution: "repaired" })).status, 400, "onarım notu zorunlu");
  const onarildi = await magazaci.post(`${yol(onarim.data.reference)}/resolve`, { resolution: "repaired", note: "Güç kartı değişti." });
  assert.equal(onarildi.status, 200, JSON.stringify(onarildi.data));
  assert.equal(await a.stokOku(), stokA);
  assert.ok(await app.outbox.waitFor((m) => m.to === email && m.subject.startsWith("Garanti talebiniz sonuçlandı"), 5000, sira));

  // 3) Değişim: yeni ürün stoktan düşer; stok yetmezse 409.
  const degisim = await talepAc({ productId: a.urun.id, quantity: 2, description: ariza });
  await magazaci.post(`${yol(degisim.data.reference)}/decision`, { decision: "approve" });
  assert.equal((await magazaci.post(`${yol(degisim.data.reference)}/resolve`, { resolution: "replaced" })).status, 200);
  assert.equal(await a.stokOku(), stokA - 2, "değişim ürünü stoktan düştü");

  const stoksuz = await talepAc({ productId: b.urun.id, description: ariza });
  await magazaci.post(`${yol(stoksuz.data.reference)}/decision`, { decision: "approve", note: "Kargoyla gönderin." });
  assert.equal(await b.stokOku(), 0);
  const yetmez = await magazaci.post(`${yol(stoksuz.data.reference)}/resolve`, { resolution: "replaced" });
  assert.equal(yetmez.status, 409);
  assert.match(String(yetmez.data.message), /stok yok/);

  // 4) Para iadesi: satın alma fiyatından, değiştirilemez kayıt.
  const iade = await magazaci.post(`${yol(stoksuz.data.reference)}/resolve`, { resolution: "refunded" });
  assert.equal(iade.status, 200, JSON.stringify(iade.data));
  assert.equal(Number(iade.data.refundCents), 4000);
  const kayit = await app.pool.query("SELECT kind, amount_cents, warranty_claim_id FROM refunds WHERE package_id = $1", [paketId]);
  assert.deepEqual(
    kayit.rows.map((r) => [r.kind, Number(r.amount_cents), r.warranty_claim_id]),
    [["warranty", 4000, stoksuz.data.id]]
  );

  // Parası iade edilen adet için ne yeni garanti talebi ne cayma iadesi açılabilir (çift iade).
  assert.equal((await talepAc({ productId: b.urun.id, description: ariza })).status, 409, "iade edilen adet yeniden garanti istemez");
  await app.pool.query("UPDATE order_packages SET delivered_at = NOW() - INTERVAL '2 days' WHERE id = $1", [paketId]);
  const cayma = (productId: string) =>
    musteri.post("/api/me/returns", { packageId: paketId, reason: "changed_mind", items: [{ productId, quantity: 1 }] });
  const caymaB = await cayma(b.urun.id);
  assert.equal(caymaB.status, 409, "iade edilen adet yeniden iade edilemez: " + JSON.stringify(caymaB.data));
  // Açık garanti talebindeki adet için de cayma iadesi açılamaz (ikisi birden para iadesiyle kapanabilirdi).
  const acikA = await talepAc({ productId: a.urun.id, quantity: 3, description: ariza });
  assert.equal(acikA.status, 201, JSON.stringify(acikA.data));
  const caymaA = await cayma(a.urun.id);
  assert.equal(caymaA.status, 409, "açık garanti talebindeki adet iade edilemez: " + JSON.stringify(caymaA.data));

  // Listeler ve sipariş detayı.
  const liste = (await magazaci.get(`/api/stores/${storeId}/warranty-claims?status=resolved`)).data;
  assert.equal(liste.items.filter((r: Row) => r.orderNumber === no).length, 3);
  const detay = (await musteri.get(`/api/me/orders/${no}`)).data.packages[0];
  assert.equal(detay.warrantyClaims.length, 5);
  assert.equal(detay.refunded.cents, 4000);
  assert.equal((await musteri.get("/api/me/warranty-claims")).data.total, 5);
  assert.equal((await new Client(app.base).get("/api/me/warranty-claims")).status, 401);
});

test("yönetici güvenlik panosu: hatalı girişler kaydedilir, hedef hesap ve olaylar görünür, oturumlar uzaktan kapatılır", opts, async () => {
  const email = `hedef${Date.now()}@example.com`;
  const parola = "HedefTest2026";
  const hedef = new Client(app.base);
  assert.equal((await hedef.post("/api/auth/register", { fullName: "Hedef Hesap", email, password: parola })).status, 201);
  assert.ok((await hedef.signIn(email, parola)).ok);
  const hedefId = (await hedef.get("/api/me")).data.id as string;

  // Üç hatalı parola + kayıtsız bir adres: ikisi de kayda düşer, kayıtsız adres maskeli.
  const saldirgan = new Client(app.base);
  for (let i = 0; i < 3; i++) {
    const istek = await girisIstegi(saldirgan);
    assert.equal((await saldirgan.post("/api/auth/sign-in", { email, password: `Yanlis${i}Parola`, authRequestId: istek })).status, 401);
  }
  const kayitsiz = `yok${Date.now()}@example.com`;
  await saldirgan.post("/api/auth/sign-in", { email: kayitsiz, password: "Yanlis9Parola", authRequestId: await girisIstegi(saldirgan) });

  // Kullanıcı kendi güvenlik geçmişinde hatalı denemeleri görür.
  const kendi = (await hedef.get("/api/me/security")).data.events.map((e: Row) => e.action);
  assert.ok(kendi.includes("user.signin_failed"), "kullanıcının geçmişinde");

  // Yetki: müşteri ve mağaza sahibi göremez.
  assert.equal((await hedef.get("/api/admin/security")).status, 403);
  const { magazaci } = await magazaciGir();
  assert.equal((await magazaci.get("/api/admin/security/events")).status, 403);

  const admin = new Client(app.base);
  assert.ok((await admin.signIn(ADMIN_EMAIL, ADMIN_PASSWORD)).ok);
  const pano = await admin.get("/api/admin/security");
  assert.equal(pano.status, 200, JSON.stringify(pano.data));
  assert.ok(pano.data.failedSignIns24h >= 4);
  assert.equal(typeof pano.data.activeSessions, "number");
  const hedefSatiri = pano.data.targetedAccounts.find((a: Row) => a.id === hedefId);
  assert.ok(hedefSatiri && hedefSatiri.failures >= 3, "hedef alınan hesap listede");
  assert.ok(pano.data.sourceIps.length >= 1, "kaynak IP listesi");

  const olaylar = await admin.get(`/api/admin/security/events?userId=${hedefId}&failures=1`);
  assert.equal(olaylar.status, 200);
  assert.equal(olaylar.data.total, 3);
  assert.ok(olaylar.data.items.every((e: Row) => e.action === "user.signin_failed" && e.email === email));
  const maskeli = (await admin.get(`/api/admin/security/events?action=user.signin_failed&q=${encodeURIComponent(kayitsiz.slice(0, 2))}`)).data;
  const kayitsizOlay = maskeli.items.find((e: Row) => !e.userId);
  assert.ok(kayitsizOlay, "kayıtsız adres denemesi de listede");
  assert.ok(!JSON.stringify(kayitsizOlay).includes(kayitsiz), "kayıtsız adres açık yazılmaz");
  assert.equal((await admin.get("/api/admin/security/events?action=DROP%20TABLE")).status, 400);
  assert.equal((await admin.get("/api/admin/security/events?ip=1.2.3.4'--")).status, 400);

  // Oturumları uzaktan kapat: hedefin jetonu hemen düşer; hesap askıya alınmaz.
  assert.equal((await hedef.get("/api/me")).status, 200);
  const kapat = await admin.post(`/api/admin/users/${hedefId}/sessions/revoke`, {});
  assert.equal(kapat.status, 200, JSON.stringify(kapat.data));
  assert.ok(kapat.data.revoked >= 1);
  assert.equal((await hedef.get("/api/me")).status, 401, "erişim jetonu anında geçersiz");
  assert.ok((await new Client(app.base).signIn(email, parola)).ok, "hesap askıda değil, yeniden girilebilir");
  const adminId = (await admin.get("/api/me")).data.id;
  assert.equal((await admin.post(`/api/admin/users/${adminId}/sessions/revoke`, {})).status, 409, "kendi oturumlarını buradan kapatamaz");
  assert.equal((await hedef.post(`/api/admin/users/${adminId}/sessions/revoke`, {})).status, 401);
  const yonetimOlayi = (await admin.get(`/api/admin/security/events?userId=${hedefId}&action=user.sessions_revoked_by_admin`)).data;
  assert.equal(yonetimOlayi.total, 1);
  assert.equal(yonetimOlayi.items[0].byOther, true);
});

test("kurtarma kodları: parolayla üretilir, e-posta kodu yerine bir kez kullanılır, diğer oturumları kapatır", opts, async () => {
  const email = `kurtarma${Date.now()}@example.com`;
  const parola = "KurtarmaTest2026";
  const masaustu = new Client(app.base);
  assert.equal((await masaustu.post("/api/auth/register", { fullName: "Kurtarma Deneme", email, password: parola })).status, 201);
  assert.ok((await masaustu.signIn(email, parola)).ok);
  assert.equal((await masaustu.get("/api/me/security")).data.recoveryCodesRemaining, 0);

  // Üretim: mevcut parola şart; kodların açık hâli yalnızca bu yanıtta.
  assert.equal((await masaustu.post("/api/me/recovery-codes", { currentPassword: "Yanlis12345" })).status, 401);
  assert.equal((await new Client(app.base).post("/api/me/recovery-codes", { currentPassword: parola })).status, 401);
  const sira = app.outbox.messages.length;
  const uret = await masaustu.post("/api/me/recovery-codes", { currentPassword: parola });
  assert.equal(uret.status, 200, JSON.stringify(uret.data));
  assert.equal(uret.data.codes.length, 10);
  assert.ok(uret.data.codes.every((k: string) => /^[A-Z2-9]{4}-[A-Z2-9]{4}$/.test(k)));
  assert.equal(new Set(uret.data.codes).size, 10, "kodlar benzersiz");
  assert.equal(uret.headers.get("cache-control"), "no-store");
  assert.ok(await app.outbox.waitFor((m) => m.to === email && m.subject === "Kurtarma kodlarınız yenilendi", 5000, sira));
  const kayit = await app.pool.query("SELECT code_hash FROM recovery_codes rc JOIN users u ON u.id = rc.user_id WHERE u.email = $1", [email]);
  assert.equal(kayit.rows.length, 10);
  const acik = uret.data.codes.map((k: string) => k.replace("-", ""));
  assert.ok(kayit.rows.every((r) => !acik.includes(r.code_hash)), "veritabanında açık kod yok");
  const denetim = await app.pool.query("SELECT metadata::text AS m FROM audit_log WHERE action = 'user.recovery_codes_generated' ORDER BY id DESC LIMIT 1");
  assert.ok(!acik.some((k: string) => denetim.rows[0].m.includes(k)), "denetim kaydında kod yok");
  assert.equal((await masaustu.get("/api/me/security")).data.recoveryCodesRemaining, 10);

  // Telefon: parola + kurtarma kodu (e-posta kodu yerine).
  const telefon = new Client(app.base);
  const kurtarmaGirisi = async (istemci: Client, kod: string) => {
    const authRequestId = await girisIstegi(istemci);
    const kodSirasi = app.outbox.messages.length;
    const adim = await istemci.post("/api/auth/sign-in", { email, password: parola, authRequestId });
    assert.equal(adim.status, 200);
    // Parola adımı e-posta kodu da gönderiyor; geç gelip sonraki girişin kodu sanılmasın.
    await app.outbox.waitFor((m) => m.to === email && m.subject === "Donanex giriş kodunuz", 5000, kodSirasi);
    return istemci.post("/api/auth/sign-in/verify", { challengeId: adim.data.challengeId, recoveryCode: kod, authRequestId, rememberDevice: true });
  };
  assert.equal((await kurtarmaGirisi(telefon, "AAAA-BBBB")).status, 401, "uydurma kod");
  const kullanilan = uret.data.codes[0] as string;
  const sira2 = app.outbox.messages.length;
  const giris = await kurtarmaGirisi(telefon, kullanilan.toLowerCase().replace("-", " "));
  assert.equal(giris.status, 200, JSON.stringify(giris.data));
  assert.ok(!telefon.cookies.dnx_dev, "kurtarma koduyla girişte cihaz hatırlanmaz");
  assert.equal((await masaustu.get("/api/me")).status, 401, "diğer oturumların erişim jetonu hemen düşer");
  assert.ok(
    await app.outbox.waitFor((m) => m.to === email && m.subject === "Hesabınıza kurtarma koduyla giriş yapıldı", 5000, sira2),
    "hesap sahibine e-posta"
  );

  // Aynı kod ikinci kez çalışmaz; kalan 9.
  assert.equal((await kurtarmaGirisi(new Client(app.base), kullanilan)).status, 401, "tek kullanımlık");
  const yeniMasaustu = new Client(app.base);
  const yeniGiris = await yeniMasaustu.signIn(email, parola);
  assert.ok(yeniGiris.ok, JSON.stringify(yeniGiris));
  const ozet = (await yeniMasaustu.get("/api/me/security")).data;
  assert.equal(ozet.recoveryCodesRemaining, 9);
  assert.ok(ozet.events.some((e: Row) => e.action === "user.recovery_code_used"));

  // Yeniden üretince eski kodların hepsi geçersiz.
  assert.equal((await yeniMasaustu.post("/api/me/recovery-codes", { currentPassword: parola })).status, 200);
  assert.equal((await kurtarmaGirisi(new Client(app.base), uret.data.codes[1])).status, 401, "eski kod geçersiz");
});

test("doğrulama uygulaması: parola ve kodla açılır, girişte e-posta gitmez, kod bir kez geçer, e-posta yedek kalır", opts, async () => {
  const email = `totp${Date.now()}@example.com`;
  const parola = "TotpDeneme2026";
  const totp = new TotpService();
  const c = new Client(app.base);
  assert.equal((await c.post("/api/auth/register", { fullName: "Totp Deneme", email, password: parola })).status, 201);
  assert.ok((await c.signIn(email, parola)).ok);
  const etkin = async () => (await c.get("/api/me/security")).data.totpEnabled;
  assert.equal(await etkin(), false);

  assert.equal((await c.post("/api/me/totp/setup", { currentPassword: "Yanlis12345" })).status, 401);
  const kurulum = await c.post("/api/me/totp/setup", { currentPassword: parola });
  assert.equal(kurulum.status, 200, JSON.stringify(kurulum.data));
  assert.equal(kurulum.headers.get("cache-control"), "no-store");
  const sir = kurulum.data.secret as string;
  const satir = async () =>
    (await app.pool.query("SELECT t.* FROM totp_credentials t JOIN users u ON u.id = t.user_id WHERE u.email = $1", [email])).rows[0];
  assert.match((await satir()).secret_enc, /^enc:/, "veritabanında açık sır yok");
  assert.equal(await etkin(), false, "kod girilmeden açılmaz");

  const adimNo = () => Math.floor(Date.now() / 30_000);
  const yanlis = totp.codeAt(sir, adimNo() + 50);
  assert.equal((await c.post("/api/me/totp/enable", { code: yanlis })).status, 400);
  const ilkKod = totp.codeAt(sir, adimNo());
  assert.equal((await c.post("/api/me/totp/enable", { code: ilkKod })).status, 200);
  assert.equal(await etkin(), true);
  assert.ok(await app.outbox.waitFor((m) => m.to === email && m.subject === "Doğrulama uygulaması açıldı"));
  assert.equal((await c.post("/api/me/totp/setup", { currentPassword: parola })).status, 409, "etkin kayıt ezilmez");

  const parolaAdimi = async (istemci: Client) => {
    const authRequestId = await girisIstegi(istemci);
    const r = await istemci.post("/api/auth/sign-in", { email, password: parola, authRequestId });
    assert.equal(r.status, 200, JSON.stringify(r.data));
    return { authRequestId, ...r.data } as Row;
  };
  const sira = app.outbox.messages.length;
  const telefon = new Client(app.base);
  const adim = await parolaAdimi(telefon);
  assert.equal(adim.method, "totp");
  const gir = (istemci: Client, a: Row, code: string) =>
    istemci.post("/api/auth/sign-in/verify", { challengeId: a.challengeId, authRequestId: a.authRequestId, code });
  assert.equal((await gir(telefon, adim, ilkKod)).status, 401, "kurulumda kullanılan kod girişte geçmez");

  // Sayaç geri alınır: test 30 saniye beklemesin.
  await app.pool.query("UPDATE totp_credentials SET last_used_step = 0 WHERE id = $1", [(await satir()).id]);
  const kod = totp.codeAt(sir, adimNo());
  const giris = await gir(telefon, adim, kod);
  assert.equal(giris.status, 200, JSON.stringify(giris.data));
  const ikinci = new Client(app.base);
  const ikinciAdim = await parolaAdimi(ikinci);
  assert.equal((await gir(ikinci, ikinciAdim, kod)).status, 401, "aynı kod ikinci kez geçmez");
  assert.ok(!app.outbox.messages.slice(sira).some((m) => m.to === email && m.subject === "Donanex giriş kodunuz"), "e-posta kodu gitmedi");

  // Telefon yanında değil: e-posta kodu beklemeden istenir ve geçer.
  const sira2 = app.outbox.messages.length;
  assert.equal((await ikinci.post("/api/auth/sign-in/resend", { challengeId: ikinciAdim.challengeId })).status, 200);
  const posta = await app.outbox.waitFor((m) => m.to === email && m.subject === "Donanex giriş kodunuz", 5000, sira2);
  const postaKodu = String(posta?.text).match(/\b\d{6}\b/)?.[0] as string;
  assert.equal((await gir(ikinci, ikinciAdim, postaKodu)).status, 200);

  assert.equal((await c.post("/api/me/totp/disable", { currentPassword: "Yanlis12345" })).status, 401);
  assert.equal((await c.post("/api/me/totp/disable", { currentPassword: parola })).status, 200);
  assert.equal(await satir(), undefined);
  assert.equal((await parolaAdimi(new Client(app.base))).method, "email");
});

test("QR ile cihaz eşleştirme: sayı eşleşmeden onaylanmaz, oturum yalnızca isteği açan cihaza, tek kullanımlık", opts, async () => {
  const email = `qr${Date.now()}@example.com`;
  const parola = "QrEslesme2026";
  const telefon = new Client(app.base);
  assert.equal((await telefon.post("/api/auth/register", { fullName: "QR Deneme", email, password: parola })).status, 201);
  assert.ok((await telefon.signIn(email, parola)).ok);

  // Yeni cihaz (girişsiz) istek açar.
  const masaustu = new Client(app.base);
  const ua = { "User-Agent": "Mozilla/5.0 (Windows NT 10.0; Win64; x64) Chrome/140.0 Safari/537.36" };
  const authRequestId = await girisIstegi(masaustu);
  const bas = await masaustu.post("/api/auth/qr/start", {}, ua);
  assert.equal(bas.status, 201, JSON.stringify(bas.data));
  assert.match(bas.data.code, /^\d{2}$/);
  assert.match(bas.data.scanUrl, /\/eslestir#t=[a-f0-9]{64}$/, "belirteç adresin # kısmında");
  assert.equal(bas.headers.get("cache-control"), "no-store");
  const scanToken = bas.data.scanUrl.split("#t=")[1];
  const sorgu = (istemci: Client, pollToken = bas.data.pollToken) =>
    istemci.post("/api/auth/qr/poll", { pairingId: bas.data.pairingId, pollToken, authRequestId });
  assert.equal((await sorgu(masaustu)).data.status, "pending");
  const kayit = await app.pool.query("SELECT poll_hash, scan_hash FROM device_pairings WHERE id = $1", [bas.data.pairingId]);
  assert.notEqual(kayit.rows[0].scan_hash, scanToken, "belirteçlerin açık hâli tutulmaz");

  // Girişli cihaz: inceleme sayıyı GÖSTERMEZ; girişsiz istemci inceleyemez.
  assert.equal((await new Client(app.base).post("/api/me/qr/inspect", { scanToken })).status, 401);
  const incele = await telefon.post("/api/me/qr/inspect", { scanToken });
  assert.equal(incele.status, 200, JSON.stringify(incele.data));
  assert.match(incele.data.device, /Windows/);
  assert.equal(incele.data.code, undefined, "sayı onaylayana gösterilmez (yeni cihazdan okunup yazılmalı)");

  // Yanlış sayı: 2 hak kalır; doğru sayı onaylar.
  const yanlis = bas.data.code === "11" ? "12" : "11";
  const ilk = await telefon.post("/api/me/qr/approve", { scanToken, code: yanlis });
  assert.equal(ilk.status, 409);
  assert.match(String(ilk.data.message), /2 deneme/);
  assert.equal((await sorgu(masaustu)).data.status, "pending", "yanlış sayıda onay yok");
  const onay = await telefon.post("/api/me/qr/approve", { scanToken, code: bas.data.code });
  assert.equal(onay.status, 200, JSON.stringify(onay.data));
  assert.equal(onay.data.approved, true);

  // QR'ı okutan değil, sorgulama belirtecini bilen cihaz oturum alır.
  assert.equal((await sorgu(new Client(app.base), "0".repeat(64))).status, 401, "yanlış sorgulama belirteci");
  const giris = await sorgu(masaustu);
  assert.equal(giris.status, 200, JSON.stringify(giris.data));
  assert.equal(giris.data.user.email, email);
  assert.ok(giris.data.redirectTo, "yetkilendirme isteği tamamlandı");
  assert.ok(masaustu.cookies.dnx_sso, "oturum çerezi bu cihaza");
  // Aynı yetkilendirme isteğiyle tekrar: istek tüketildiği için 404; istek olmadan da eşleştirme tekrar kullanılamaz.
  assert.equal((await sorgu(masaustu)).status, 404, "yetkilendirme isteği tüketildi");
  const tekrar = await masaustu.post("/api/auth/qr/poll", { pairingId: bas.data.pairingId, pollToken: bas.data.pollToken });
  assert.equal(tekrar.status, 401, "eşleştirme tek kullanımlık");
  assert.equal((await telefon.post("/api/me/qr/approve", { scanToken, code: bas.data.code })).status, 404, "tekrar onaylanamaz");
  const olaylar = (await telefon.get("/api/me/security")).data.events;
  assert.ok(olaylar.some((e: Row) => e.action === "user.device_pairing_approved"));
  assert.ok(olaylar.some((e: Row) => e.action === "user.signed_in" && e.method === "qr"));

  // 3 yanlış sayı: istek reddedilir.
  const ikinci = await new Client(app.base).post("/api/auth/qr/start", {});
  const t2 = ikinci.data.scanUrl.split("#t=")[1];
  const y2 = ikinci.data.code === "11" ? "12" : "11";
  for (let i = 0; i < 2; i++) assert.equal((await telefon.post("/api/me/qr/approve", { scanToken: t2, code: y2 })).status, 409);
  const kilit = await telefon.post("/api/me/qr/approve", { scanToken: t2, code: y2 });
  assert.equal(kilit.status, 409);
  assert.match(String(kilit.data.message), /iptal/);
  const red = await new Client(app.base).post("/api/auth/qr/poll", { pairingId: ikinci.data.pairingId, pollToken: ikinci.data.pollToken });
  assert.equal(red.data.status, "denied");

  // Süresi dolan istek: incelenemez, sorgu "expired".
  const ucuncu = await new Client(app.base).post("/api/auth/qr/start", {});
  await app.pool.query("UPDATE device_pairings SET expires_at = NOW() - INTERVAL '1 second' WHERE id = $1", [ucuncu.data.pairingId]);
  assert.equal((await telefon.post("/api/me/qr/inspect", { scanToken: ucuncu.data.scanUrl.split("#t=")[1] })).status, 404);
  const doldu = await new Client(app.base).post("/api/auth/qr/poll", { pairingId: ucuncu.data.pairingId, pollToken: ucuncu.data.pollToken });
  assert.equal(doldu.data.status, "expired");
});

test("alan şifreleme: telefon ve adresler veritabanında şifreli, API'de açık; düz veri ve anahtar yenileme taşınır", opts, async () => {
  const email = `sifre${Date.now()}@example.com`;
  const musteri = new Client(app.base);
  assert.equal(
    (await musteri.post("/api/auth/register", { fullName: "Şifre Deneme", email, password: "SifreDeneme2026", phone: "0555 999 88 77" })).status,
    201
  );
  assert.ok((await musteri.signIn(email, "SifreDeneme2026")).ok);
  const adres = { title: "Ev", fullName: "Şifre Deneme", phone: "0555 999 88 77", city: "İzmir", district: "Konak", line: "Gizli Sok. No:7", postalCode: "35000" };
  assert.equal((await musteri.post("/api/me/addresses", adres)).status, 201);
  const { urun } = await denemeUrunu("10.00", 5);
  await musteri.post("/api/cart/items", { productId: urun.id, quantity: 1 });
  const siparis = await musteri.post(
    "/api/orders",
    checkout({ contact: { email, fullName: "Şifre Deneme", phone: "0555 999 88 77" }, shippingAddress: { ...adres, title: undefined } })
  );
  assert.equal(siparis.status, 201, JSON.stringify(siparis.data));

  // Veritabanında: hiçbir alanda düz telefon ya da sokak yok.
  const ham = await app.pool.query(
    `SELECT u.phone AS up, a.full_name AS an, a.phone AS ap, a.line AS al, a.postal_code AS apc,
            o.contact_phone AS op, o.shipping_address::text AS oa
     FROM users u JOIN user_addresses a ON a.user_id = u.id JOIN orders o ON o.user_id = u.id WHERE u.email = $1`,
    [email]
  );
  const r = ham.rows[0];
  for (const alan of ["up", "an", "ap", "al", "apc", "op"]) assert.match(String(r[alan]), /^enc:t1:/, `${alan} şifreli`);
  assert.match(r.oa, /"enc": "enc:t1:/);
  assert.ok(!JSON.stringify(r).includes("Gizli Sok") && !JSON.stringify(r).includes("999 88 77"), "düz değer yok");

  // API: açık hâli döner.
  assert.equal((await musteri.get("/api/me")).data.phone, "0555 999 88 77");
  const adresler = (await musteri.get("/api/me/addresses")).data;
  const liste = Array.isArray(adresler) ? adresler : adresler.items;
  assert.equal(liste[0].line, "Gizli Sok. No:7");
  assert.equal(liste[0].postalCode, "35000");
  const detay = (await musteri.get(`/api/me/orders/${siparis.data.orderNumber}`)).data;
  assert.equal(detay.shippingAddress.line, "Gizli Sok. No:7");
  assert.equal(detay.contactPhone, "0555 999 88 77");
  const { magazaci, storeId } = await magazaciGir();
  const paket = (await magazaci.get(`/api/stores/${storeId}/orders/${siparis.data.orderNumber}`)).data;
  assert.equal(paket.customerPhone, "0555 999 88 77", "mağaza kargo için telefonu görür");
  assert.equal(paket.shippingAddress.city, "İzmir");

  // Şifreleme öncesinden kalan DÜZ veri: okunur, açılıştaki taşıma şifreler.
  await app.pool.query("UPDATE users SET phone = '0555 000 11 11' WHERE email = $1", [email]);
  await app.pool.query(
    `UPDATE orders SET shipping_address = '{"fullName":"Eski","phone":"0555","city":"Bursa","district":"Nilüfer","line":"Eski Cad. 1"}'::jsonb
     WHERE order_number = $1`,
    [siparis.data.orderNumber]
  );
  assert.equal((await musteri.get("/api/me")).data.phone, "0555 000 11 11", "düz değer okunabilir");
  const etkin = FieldCipher.fromSpec(app.config.dataEncryptionKeys);
  const tasinan = await rekeyEncryptedFields(app.pool, etkin);
  assert.ok(tasinan["users.phone"] >= 1 && tasinan["orders.shipping_address"] >= 1, JSON.stringify(tasinan));
  const sonra = await app.pool.query(
    "SELECT u.phone, o.shipping_address->>'enc' AS enc FROM users u JOIN orders o ON o.user_id = u.id WHERE u.email = $1",
    [email]
  );
  assert.match(sonra.rows[0].phone, /^enc:t1:/);
  assert.match(sonra.rows[0].enc, /^enc:t1:/);
  assert.equal((await musteri.get(`/api/me/orders/${siparis.data.orderNumber}`)).data.shippingAddress.line, "Eski Cad. 1");
  assert.deepEqual(await rekeyEncryptedFields(app.pool, etkin), {}, "ikinci çalıştırmada yapılacak iş yok");

  // Anahtar yenileme: t2 etkin olunca her şey t2'ye taşınır; sonra geri (test ortamı t1 ile sürüyor).
  const t2 = `t2:${crypto.randomBytes(32).toString("base64")}`;
  const yeni = FieldCipher.fromSpec(`${t2},${app.config.dataEncryptionKeys}`);
  const ileri = await rekeyEncryptedFields(app.pool, yeni);
  assert.ok(Object.values(ileri).reduce((a: number, b: number) => a + b, 0) >= 7, JSON.stringify(ileri));
  const t2de = await app.pool.query("SELECT phone FROM users WHERE email = $1", [email]);
  assert.match(t2de.rows[0].phone, /^enc:t2:/);
  assert.equal(yeni.decrypt(t2de.rows[0].phone, "users.phone"), "0555 000 11 11");
  await rekeyEncryptedFields(app.pool, FieldCipher.fromSpec(`${app.config.dataEncryptionKeys},${t2}`));
  assert.equal((await musteri.get("/api/me")).data.phone, "0555 000 11 11", "geri taşındı, uygulama okuyor");
});

test("sistem izleme: tarayıcı ve API hataları maskeli ve gruplu kaydedilir, yönetici durumu ve ölçümleri görür", opts, async () => {
  const misafir = new Client(app.base);
  const mesaj = `TypeError: x is undefined (kisi@ornek.com) ${Date.now()}`;
  for (let i = 0; i < 3; i++) {
    const r = await misafir.post("/api/telemetry/errors", { message: mesaj, path: `https://x.test/hesabim/siparisler/PZ-2026-00100${i}?a=1` });
    assert.equal(r.status, 204);
  }
  assert.equal((await misafir.post("/api/telemetry/errors", { message: "" })).status, 204, "geçersiz bildirim de 204");
  const kayit = await app.pool.query("SELECT message, path, count, source FROM system_errors WHERE message LIKE 'TypeError: x is undefined%' ORDER BY last_seen DESC LIMIT 1");
  assert.equal(kayit.rows[0].count, 3, "aynı hata, farklı sipariş: tek grup");
  assert.equal(kayit.rows[0].path, "/hesabim/siparisler/:no");
  assert.ok(!kayit.rows[0].message.includes("kisi@ornek.com"), "e-posta maskeli");

  // API'deki beklenmeyen hata (hata yakalayıcının çağırdığı komut).
  await app.commands.execute(new RecordSystemErrorCommand({ source: "api", message: "Error: veritabanı zaman aşımı", path: "/api/orders", status: 500, requestId: "istek-1" }));

  // Yetki: müşteri ve mağaza göremez.
  const { magazaci } = await magazaciGir();
  assert.equal((await magazaci.get("/api/admin/system")).status, 403);
  assert.equal((await misafir.get("/api/admin/system")).status, 401);

  const admin = new Client(app.base);
  assert.ok((await admin.signIn(ADMIN_EMAIL, ADMIN_PASSWORD)).ok);
  await admin.get("/api/products?pageSize=5");
  const durum = await admin.get("/api/admin/system");
  assert.equal(durum.status, 200, JSON.stringify(durum.data));
  assert.equal(durum.data.checks.database, true);
  assert.equal(typeof durum.data.outbox.pending, "number");
  assert.ok(durum.data.errors.open >= 2);
  assert.ok(durum.data.metrics.totalRequests > 0);
  // Liste en yavaş (p95) 30 ucu gösteriyor; anahtarlar rota DESENİ.
  const anahtarlar = durum.data.metrics.routes.map((r: Row) => r.route as string);
  assert.ok(anahtarlar.length > 0 && anahtarlar.length <= 30);
  assert.ok(anahtarlar.some((k: string) => k.includes("/:")), `rota deseniyle ölçülür: ${JSON.stringify(anahtarlar.slice(0, 8))}`);
  assert.ok(anahtarlar.every((k: string) => /^(GET|POST|PUT|PATCH|DELETE|HEAD|OPTIONS) /.test(k)));
  assert.ok(!durum.data.metrics.routes.some((r: Row) => /[0-9a-f]{8}-[0-9a-f]{4}/.test(r.route)), "anahtarda gerçek kimlik yok");

  const liste = (await admin.get("/api/admin/system/errors?source=web")).data;
  const grup = liste.items.find((e: Row) => e.message.startsWith("TypeError: x is undefined"));
  assert.ok(grup);
  assert.equal((await admin.get("/api/admin/system/errors?source=kotu")).status, 400);
  assert.equal((await admin.post(`/api/admin/system/errors/${grup.fingerprint}/resolve`, {})).status, 200);
  assert.equal((await admin.post(`/api/admin/system/errors/${grup.fingerprint}/resolve`, {})).status, 404, "zaten çözüldü");
  const cozulen = (await admin.get("/api/admin/system/errors?status=resolved")).data.items;
  assert.ok(cozulen.some((e: Row) => e.fingerprint === grup.fingerprint));
  // Tekrar olursa yeniden açılır.
  await misafir.post("/api/telemetry/errors", { message: mesaj, path: "/hesabim/siparisler/PZ-2026-001009" });
  const acik = (await admin.get("/api/admin/system/errors?status=open&source=web")).data.items;
  assert.ok(acik.some((e: Row) => e.fingerprint === grup.fingerprint && e.count === 4));
});

test("iade: elle iade edildi kalan tutarı kaydeder, stoğu geri vermez", opts, async () => {
  const { magazaci, storeId, urun, stokOku } = await denemeUrunu("80.00", 10);
  const alici = new Client(app.base);
  assert.ok((await alici.signIn("musteri@donanex.test", DEMO_PASSWORD)).ok);
  await alici.post("/api/cart/items", { productId: urun.id, quantity: 2 });
  const siparis = await alici.post("/api/orders", checkout());
  await alici.post(`/api/orders/${siparis.data.orderId}/payment`, { outcome: "success" });
  const paketYolu = `/api/stores/${storeId}/orders/${siparis.data.orderNumber}`;
  for (const status of ["preparing", "shipped", "delivered"]) await magazaci.patch(`${paketYolu}/status`, { status });
  const stok = await stokOku();
  assert.equal((await magazaci.patch(`${paketYolu}/status`, { status: "refunded" })).status, 200);
  assert.equal(await stokOku(), stok);
  const paketId = (await magazaci.get(paketYolu)).data.packageId;
  const kayit = await app.pool.query("SELECT kind, amount_cents FROM refunds WHERE package_id = $1", [paketId]);
  assert.deepEqual(
    kayit.rows.map((r) => [r.kind, Number(r.amount_cents)]),
    [["manual", 16000]]
  );
});

/* ================================================= stok hareket defteri */

test("stok defteri: her değişim nedeniyle yazılır, defter değiştirilemez, başka mağaza göremez", opts, async () => {
  const { magazaci, storeId, urun, govde } = await denemeUrunu("25.00", 10);
  const yol = `/api/stores/${storeId}/products/${urun.id}/stock-movements`;

  // Sipariş (stok düşer) ve iptal (stok geri gelir).
  const misafir = new Client(app.base);
  await misafir.post("/api/cart/items", { productId: urun.id, quantity: 3 });
  const siparis = await misafir.post("/api/orders", checkout());
  // Ödenmemiş siparişe mağaza dokunamaz (karar 75): önce ödeme.
  assert.equal((await misafir.post(`/api/orders/${siparis.data.orderId}/payment`, { outcome: "success", trackingCode: siparis.data.trackingCode })).status, 200);
  assert.equal(siparis.status, 201, JSON.stringify(siparis.data));
  const paketYolu = `/api/stores/${storeId}/orders/${siparis.data.orderNumber}`;
  assert.equal((await magazaci.patch(`${paketYolu}/status`, { status: "cancelled" })).status, 200);

  // Elle düzeltme: formdaki stok 10 → 14.
  assert.equal((await magazaci.put(`/api/stores/${storeId}/products/${urun.id}`, { ...govde, stock: 14 })).status, 200);

  const defter = await magazaci.get(yol);
  assert.equal(defter.status, 200, JSON.stringify(defter.data));
  const hareketler = defter.data.items.map((m: Row) => [m.reason, m.delta, m.stockAfter]);
  assert.deepEqual(hareketler, [
    ["manual_adjustment", 4, 14],
    ["order_cancelled", 3, 10],
    ["order_placed", -3, 7],
    ["product_created", 10, 10]
  ]);
  assert.equal(defter.data.items[2].reference, siparis.data.orderNumber, "hangi siparişten");
  assert.equal(defter.data.ledgerTotal, 14);
  assert.equal(defter.data.currentStock, 14, "defter toplamı = stok");
  assert.ok(defter.data.items[0].actorName, "elle düzeltmeyi kimin yaptığı");

  // Defter yalnızca eklenir.
  await assert.rejects(app.pool.query("UPDATE stock_movements SET delta = 999 WHERE product_id = $1", [urun.id]), /yalnızca eklenebilir/);
  await assert.rejects(app.pool.query("DELETE FROM stock_movements WHERE product_id = $1", [urun.id]), /yalnızca eklenebilir/);

  // Başka mağaza ve müşteri göremez.
  const baska = new Client(app.base);
  assert.ok((await baska.signIn("oyuncu@donanex.test", DEMO_PASSWORD)).ok);
  const baskaMagaza = (await baska.get("/api/me")).data.stores?.[0]?.id;
  assert.equal((await baska.get(`/api/stores/${baskaMagaza}/products/${urun.id}/stock-movements`)).data.total, 0, "kendi mağazası kapsamında boş");
  assert.equal((await baska.get(yol)).status, 403);
});

test("stok defteri mutabakatı: bütün testlerden sonra her üründe defter toplamı stoğa eşit, nedensiz hareket yok", opts, async () => {
  const fark = await app.pool.query(
    `SELECT p.id, p.stock, COALESCE(SUM(m.delta), 0)::int AS defter
     FROM products p LEFT JOIN stock_movements m ON m.product_id = p.id
     GROUP BY p.id HAVING p.stock <> COALESCE(SUM(m.delta), 0)`
  );
  assert.deepEqual(fark.rows, [], "defter ile stok uyuşmayan ürün yok");
  const nedensiz = await app.pool.query("SELECT COUNT(*)::int AS n FROM stock_movements WHERE reason = 'unspecified'");
  assert.equal(nedensiz.rows[0].n, 0, "her stok değişiminin nedeni bildirilmiş");
  const nedenler = (await app.pool.query("SELECT DISTINCT reason FROM stock_movements ORDER BY 1")).rows.map((r) => r.reason);
  for (const beklenen of ["order_placed", "order_cancelled", "return_restock", "warranty_replacement", "product_created", "seed"]) {
    assert.ok(nedenler.includes(beklenen), `${beklenen} defterde: ${nedenler.join(", ")}`);
  }
});

/* ========================================================== kuponlar */

test("kupon: mağaza sahibi açar, ödemede önizlenir, siparişte indirim yazılır, kişi başı sınır, indirimli iade", opts, async () => {
  const { magazaci, storeId, urun } = await denemeUrunu("99.99", 10);
  const kod = `KUP${Date.now().toString(36).toUpperCase()}`;
  const kuponYolu = `/api/stores/${storeId}/coupons`;

  // Yetki: çalışan açamaz, müşteri listeyi göremez.
  const calisan = new Client(app.base);
  assert.ok((await calisan.signIn("calisan@donanex.test", DEMO_PASSWORD)).ok);
  assert.equal((await calisan.post(kuponYolu, { code: kod, kind: "percent", percent: 10 })).status, 403);
  const musteri = new Client(app.base);
  assert.ok((await musteri.signIn("musteri@donanex.test", DEMO_PASSWORD)).ok);
  assert.equal((await musteri.get(kuponYolu)).status, 403);

  // Doğrulama: sabit tutarda en az sepet tutarı zorunlu; yüzde 90'ı aşamaz.
  assert.equal((await magazaci.post(kuponYolu, { code: `${kod}F`, kind: "fixed", amount: "50" })).status, 400);
  assert.equal((await magazaci.post(kuponYolu, { code: `${kod}Y`, kind: "percent", percent: 95 })).status, 400);

  const acilan = await magazaci.post(kuponYolu, { code: kod.toLowerCase(), kind: "percent", percent: 10 });
  assert.equal(acilan.status, 201, JSON.stringify(acilan.data));
  assert.equal(acilan.data.code, kod);
  assert.equal((await magazaci.post(kuponYolu, { code: kod, kind: "percent", percent: 5 })).status, 409, "kod tekil");

  // Önizleme: 3 × 99,99 = 299,97 → %10 = 29,99 (aşağı yuvarlanır).
  await musteri.delete("/api/cart");
  await musteri.post("/api/cart/items", { productId: urun.id, quantity: 3 });
  const onizleme = await musteri.get(`/api/cart/coupon?code=${kod.toLowerCase()}`);
  assert.equal(onizleme.status, 200, JSON.stringify(onizleme.data));
  assert.equal(onizleme.data.discount.cents, 2999);
  assert.equal(onizleme.data.storeSubtotal.cents, 29997);
  assert.equal((await musteri.get("/api/cart/coupon?code=YOKBOYLE1")).status, 404);
  assert.equal((await musteri.get("/api/cart/coupon?code=a")).status, 400);

  // Sipariş: ekrandaki indirimli toplam doğrulanır.
  const siparis = await musteri.post("/api/orders", checkout({ couponCode: kod, expectedTotalCents: 29997 - 2999 }));
  assert.equal(siparis.status, 201, JSON.stringify(siparis.data));
  assert.equal(siparis.data.total.cents, 26998);
  assert.equal(siparis.data.discount.cents, 2999);
  assert.equal(siparis.data.couponCode, kod);

  const db = await app.pool.query(
    `SELECT o.discount_cents AS od, op.discount_cents AS pd, op.coupon_code AS kod, op.id AS paket,
            (SELECT SUM(discount_cents) FROM order_items WHERE package_id = op.id)::bigint AS kalem,
            (SELECT COUNT(*)::int FROM coupon_redemptions WHERE order_id = o.id) AS kullanim
     FROM orders o JOIN order_packages op ON op.order_id = o.id WHERE o.id = $1`,
    [siparis.data.orderId]
  );
  assert.deepEqual(
    [Number(db.rows[0].od), Number(db.rows[0].pd), db.rows[0].kod, Number(db.rows[0].kalem), db.rows[0].kullanim],
    [2999, 2999, kod, 2999, 1]
  );

  // Müşteri ve mağaza indirimi görür.
  const detay = (await musteri.get(`/api/me/orders/${siparis.data.orderNumber}`)).data;
  assert.equal(detay.discount.cents, 2999);
  assert.equal(detay.packages[0].couponCode, kod);
  assert.equal(detay.packages[0].total.cents, 26998);
  const paketYolu = `/api/stores/${storeId}/orders/${siparis.data.orderNumber}`;
  const magazaPaketi = (await magazaci.get(paketYolu)).data;
  assert.equal(magazaPaketi.discount.cents, 2999);
  assert.equal(magazaPaketi.total.cents, 26998);

  // Kişi başı 1: aynı müşteri ikinci kez kullanamaz (sipariş açılmaz).
  await musteri.post("/api/cart/items", { productId: urun.id, quantity: 1 });
  const ikinci = await musteri.post("/api/orders", checkout({ couponCode: kod }));
  assert.equal(ikinci.status, 409, JSON.stringify(ikinci.data));
  assert.equal(ikinci.data.details?.reason, "coupon_invalid");
  await musteri.delete("/api/cart");

  // Liste: kullanım ve verilen toplam indirim.
  const liste = (await magazaci.get(kuponYolu)).data;
  const satir = liste.items.find((k: Row) => k.code === kod);
  assert.equal(satir.used, 1);
  assert.equal(satir.totalDiscount.cents, 2999);

  // İade: 1 adet → ödenen birim fiyat 99,99 − ⌈29,99 / 3⌉ = 89,99.
  await musteri.post(`/api/orders/${siparis.data.orderId}/payment`, { outcome: "success" });
  for (const status of ["preparing", "shipped", "delivered"]) {
    assert.equal((await magazaci.patch(`${paketYolu}/status`, { status })).status, 200);
  }
  const talep = await musteri.post("/api/me/returns", {
    packageId: magazaPaketi.packageId,
    reason: "defective",
    note: "Açılmıyor.",
    items: [{ productId: urun.id, quantity: 1 }]
  });
  assert.equal(talep.status, 201, JSON.stringify(talep.data));
  const iadeYolu = `/api/stores/${storeId}/returns/${talep.data.reference}`;
  assert.equal((await magazaci.post(`${iadeYolu}/decision`, { decision: "approve" })).status, 200);
  const tamam = await magazaci.post(`${iadeYolu}/complete`, { items: [{ productId: urun.id, condition: "resaleable" }] });
  assert.equal(tamam.status, 200, JSON.stringify(tamam.data));
  assert.equal(Number(tamam.data.refundCents), 8999);

  // Kapatılan kupon önizlenemez; başka mağazanın kuponu bu mağazayı değiştiremez.
  assert.equal((await magazaci.patch(`${kuponYolu}/${satir.id}`, { active: "hayir" })).status, 400);
  const kapat = await magazaci.patch(`${kuponYolu}/${satir.id}`, { active: false });
  assert.equal(kapat.status, 200, JSON.stringify(kapat.data));
  await musteri.post("/api/cart/items", { productId: urun.id, quantity: 1 });
  const kapali = await musteri.get(`/api/cart/coupon?code=${kod}`);
  assert.equal(kapali.status, 409);
  assert.match(kapali.data.message, /artık geçerli değil/);
  await musteri.delete("/api/cart");

  const oyuncu = new Client(app.base);
  assert.ok((await oyuncu.signIn("oyuncu@donanex.test", DEMO_PASSWORD)).ok);
  const oyuncuMagaza = (await oyuncu.get("/api/me")).data.stores[0].id as string;
  assert.equal((await oyuncu.patch(`/api/stores/${oyuncuMagaza}/coupons/${satir.id}`, { active: true })).status, 404);
  assert.equal((await oyuncu.patch(`${kuponYolu}/${satir.id}`, { active: true })).status, 403);
});

test("kupon: sepette kuponun mağazasından ürün yoksa ve kullanım sınırı dolunca sipariş açılmaz", opts, async () => {
  const { magazaci, storeId, urun } = await denemeUrunu("100.00", 10);
  const kod = `SNR${Date.now().toString(36).toUpperCase()}`;
  const acilan = await magazaci.post(`/api/stores/${storeId}/coupons`, {
    code: kod,
    kind: "fixed",
    amount: "15",
    minSubtotal: "100",
    usageLimit: 1
  });
  assert.equal(acilan.status, 201, JSON.stringify(acilan.data));

  // Başka mağazanın ürünü: kupon uygulanmaz.
  const baska = await app.pool.query(
    `SELECT p.id FROM products p JOIN stores s ON s.id = p.store_id
     WHERE s.id <> $1 AND s.status = 'active' AND p.status = 'active' AND p.stock > 0 LIMIT 1`,
    [storeId]
  );
  const misafir = new Client(app.base);
  await misafir.post("/api/cart/items", { productId: baska.rows[0].id, quantity: 1 });
  const yanlis = await misafir.post("/api/orders", checkout({ couponCode: kod }));
  assert.equal(yanlis.status, 409, JSON.stringify(yanlis.data));

  // En az sepet tutarı: 1 × 100,00 yetiyor (sınır 100,00); misafir kullanabilir.
  await misafir.post("/api/cart/items", { productId: urun.id, quantity: 1 });
  const ilk = await misafir.post("/api/orders", checkout({ couponCode: kod }));
  assert.equal(ilk.status, 201, JSON.stringify(ilk.data));
  assert.equal(ilk.data.discount.cents, 1500);

  // Toplam kullanım 1: başka bir alıcı da kullanamaz.
  const ikinciAlici = new Client(app.base);
  await ikinciAlici.post("/api/cart/items", { productId: urun.id, quantity: 2 });
  const dolu = await ikinciAlici.post(
    "/api/orders",
    checkout({ couponCode: kod, contact: { email: "baska@example.com", fullName: "Başka Alıcı", phone: "0555 000 33 44" } })
  );
  assert.equal(dolu.status, 409, JSON.stringify(dolu.data));
  assert.match(JSON.stringify(dolu.data), /kullanım hakkı doldu/);

  // İlk sipariş iptal edilince hak geri döner.
  assert.equal((await misafir.post(`/api/orders/${ilk.data.orderId}/payment`, { outcome: "success", trackingCode: ilk.data.trackingCode })).status, 200);
  const paketYolu = `/api/stores/${storeId}/orders/${ilk.data.orderNumber}`;
  assert.equal((await magazaci.patch(`${paketYolu}/status`, { status: "cancelled" })).status, 200);
  const simdi = await ikinciAlici.post(
    "/api/orders",
    checkout({ couponCode: kod, contact: { email: "baska@example.com", fullName: "Başka Alıcı", phone: "0555 000 33 44" } })
  );
  assert.equal(simdi.status, 201, JSON.stringify(simdi.data));
  assert.equal(simdi.data.total.cents, 20000 - 1500);
});

/* ========================================================== mal kabul */

test("mal kabul: tedarikçi, stok girişi deftere nedeniyle, alış fiyatı geçmişi, değiştirilemez kayıt, mağaza yalıtımı", opts, async () => {
  const { magazaci, storeId, urun, stokOku } = await denemeUrunu("150.00", 5);
  const ikinci = await denemeUrunu("40.00", 0);
  const ad = `Tedarikçi ${Date.now()}`;

  // Tedarikçi: ad tekil (büyük/küçük harf duyarsız), vergi no biçimi.
  assert.equal((await magazaci.post(`/api/stores/${storeId}/suppliers`, { name: ad, taxNumber: "123" })).status, 400);
  const tedarikci = await magazaci.post(`/api/stores/${storeId}/suppliers`, { name: ad, taxNumber: "1234567890" });
  assert.equal(tedarikci.status, 201, JSON.stringify(tedarikci.data));
  assert.equal((await magazaci.post(`/api/stores/${storeId}/suppliers`, { name: ad.toUpperCase() })).status, 409);

  // Yetki: müşteri ve başka mağaza göremez, yazamaz.
  const musteri = new Client(app.base);
  assert.ok((await musteri.signIn("musteri@donanex.test", DEMO_PASSWORD)).ok);
  assert.equal((await musteri.get(`/api/stores/${storeId}/suppliers`)).status, 403);
  const oyuncu = new Client(app.base);
  assert.ok((await oyuncu.signIn("oyuncu@donanex.test", DEMO_PASSWORD)).ok);
  assert.equal((await oyuncu.get(`/api/stores/${storeId}/goods-receipts`)).status, 403);
  const oyuncuMagaza = (await oyuncu.get("/api/me")).data.stores[0].id as string;
  const yabanciTedarikci = await oyuncu.post(`/api/stores/${oyuncuMagaza}/suppliers`, { name: `Yabancı ${Date.now()}` });
  assert.equal(yabanciTedarikci.status, 201);
  // Başka mağazanın ürününe stok yazılamaz; başka mağazanın tedarikçisi seçilemez.
  const yabanciUrun = await oyuncu.post(`/api/stores/${oyuncuMagaza}/goods-receipts`, {
    supplierId: yabanciTedarikci.data.id,
    items: [{ productId: urun.id, quantity: 1, unitCost: "1" }]
  });
  assert.equal(yabanciUrun.status, 404, JSON.stringify(yabanciUrun.data));
  assert.equal(
    (await magazaci.post(`/api/stores/${storeId}/goods-receipts`, {
      supplierId: yabanciTedarikci.data.id,
      items: [{ productId: urun.id, quantity: 1, unitCost: "1" }]
    })).status,
    404
  );

  // Kabul: iki ürün; stok artar, toplam kuruşla.
  const kabul = await magazaci.post(`/api/stores/${storeId}/goods-receipts`, {
    supplierId: tedarikci.data.id,
    invoiceNumber: "TDK2026000001",
    invoiceDate: "2026-11-01",
    items: [
      { productId: urun.id, quantity: 12, unitCost: "99.90" },
      { productId: ikinci.urun.id, quantity: 4, unitCost: "25" }
    ]
  });
  assert.equal(kabul.status, 201, JSON.stringify(kabul.data));
  assert.match(kabul.data.reference, /^MK-\d{4}-\d{6}$/);
  assert.equal(kabul.data.totalCostCents, 12 * 9990 + 4 * 2500);
  assert.equal(await stokOku(), 17);
  assert.equal(await ikinci.stokOku(), 4, "stoğu 0 olan ürün kabulle satışa döner");

  // İkinci kabul farklı fiyatla: alış fiyatı geçmişi ve ağırlıklı ortalama.
  const kabul2 = await magazaci.post(`/api/stores/${storeId}/goods-receipts`, {
    supplierId: tedarikci.data.id,
    items: [{ productId: urun.id, quantity: 8, unitCost: "109.90" }]
  });
  assert.equal(kabul2.status, 201, JSON.stringify(kabul2.data));
  const gecmis = await magazaci.get(`/api/stores/${storeId}/products/${urun.id}/cost-history`);
  assert.equal(gecmis.status, 200, JSON.stringify(gecmis.data));
  assert.deepEqual(
    gecmis.data.items.map((s: Row) => [s.reference, s.quantity, s.unitCost.cents]),
    [
      [kabul2.data.reference, 8, 10990],
      [kabul.data.reference, 12, 9990]
    ]
  );
  assert.equal(gecmis.data.lastCost.cents, 10990);
  assert.equal(gecmis.data.averageCost.cents, Math.round((12 * 9990 + 8 * 10990) / 20));
  assert.equal(gecmis.data.totalQuantity, 20);
  assert.equal(gecmis.data.price.cents, 15000);

  // Stok defteri: mal kabul nedeniyle ve numarasıyla.
  const defter = (await magazaci.get(`/api/stores/${storeId}/products/${urun.id}/stock-movements`)).data;
  assert.deepEqual(
    defter.items.slice(0, 2).map((m: Row) => [m.reason, m.delta, m.reference]),
    [
      ["goods_receipt", 8, kabul2.data.reference],
      ["goods_receipt", 12, kabul.data.reference]
    ]
  );
  assert.equal(defter.ledgerTotal, defter.currentStock);

  // Ayrıntı ve liste (numara ya da arama ile).
  const detay = await magazaci.get(`/api/stores/${storeId}/goods-receipts/${kabul.data.reference.toLowerCase()}`);
  assert.equal(detay.status, 200, JSON.stringify(detay.data));
  assert.equal(detay.data.supplierName, ad);
  assert.equal(detay.data.items.length, 2);
  assert.equal(detay.data.totalCost.cents, 12 * 9990 + 4 * 2500);
  assert.equal((await oyuncu.get(`/api/stores/${oyuncuMagaza}/goods-receipts/${kabul.data.reference}`)).status, 404);
  const liste = (await magazaci.get(`/api/stores/${storeId}/goods-receipts?q=TDK2026000001`)).data;
  assert.equal(liste.items.length, 1);
  assert.equal(liste.items[0].unitCount, 16);
  const tedarikciler = (await magazaci.get(`/api/stores/${storeId}/suppliers`)).data.items;
  const satir = tedarikciler.find((t: Row) => t.id === tedarikci.data.id);
  assert.equal(satir.receipts, 2);

  // Kayıt değiştirilemez (veritabanı düzeyinde).
  await assert.rejects(app.pool.query("UPDATE goods_receipt_items SET quantity = 1 WHERE receipt_id = $1", [kabul.data.id]), /yalnızca eklenebilir/);
  await assert.rejects(app.pool.query("DELETE FROM goods_receipts WHERE id = $1", [kabul.data.id]), /yalnızca eklenebilir/);

  // Maliyet vitrine sızmaz.
  const vitrin = JSON.stringify((await musteri.get(`/api/products?q=${encodeURIComponent(urun.name)}`)).data);
  // Alt dizi araması rastgele kimlik/zaman damgasıyla çakışabilir: alan adlarına ve maliyet değerine ("99.90") bakılır.
  assert.ok(!/"(unitCost|averageCost|lastCost|costCents)"/.test(vitrin) && !vitrin.includes('"99.90"'), "vitrin yanıtında alış fiyatı yok");

  // Pasif tedarikçiye kabul yapılamaz; kabulde geçen ürün silinmez, arşivlenir.
  assert.equal((await magazaci.patch(`/api/stores/${storeId}/suppliers/${tedarikci.data.id}`, { active: false })).status, 200);
  assert.equal(
    (await magazaci.post(`/api/stores/${storeId}/goods-receipts`, {
      supplierId: tedarikci.data.id,
      items: [{ productId: urun.id, quantity: 1, unitCost: "1" }]
    })).status,
    409
  );
  const silme = await magazaci.delete(`/api/stores/${storeId}/products/${ikinci.urun.id}`);
  assert.equal(silme.status, 200, JSON.stringify(silme.data));
  assert.equal(silme.data.archived, true);
});

/* ================================================ kişisel veri dökümü */

test("veri dökümü: kişi kendi verisini JSON indirir; şifreli alanlar çözülür, gizli özetler yok, denetime yazılır", opts, async () => {
  const misafir = new Client(app.base);
  assert.equal((await misafir.get("/api/me/data-export")).status, 401);

  const musteri = new Client(app.base);
  assert.ok((await musteri.signIn("musteri@donanex.test", DEMO_PASSWORD)).ok);
  // Bilinen bir adres ve sipariş: dökümde açık hâliyle görünmeli.
  const adresSatiri = `Döküm Sok. No:${Date.now() % 1000}`;
  const adres = await musteri.post("/api/me/addresses", {
    title: "Döküm",
    fullName: "Döküm Deneme",
    phone: "0555 111 22 33",
    city: "İzmir",
    district: "Konak",
    line: adresSatiri
  });
  assert.equal(adres.status, 201, JSON.stringify(adres.data));
  const { urun } = await denemeUrunu("12.00", 5);
  await musteri.delete("/api/cart");
  await musteri.post("/api/cart/items", { productId: urun.id, quantity: 1 });
  const siparis = await musteri.post(
    "/api/orders",
    checkout({ contact: { email: "musteri@donanex.test", fullName: "Döküm Alıcı", phone: "0555 444 55 66" } })
  );
  assert.equal(siparis.status, 201, JSON.stringify(siparis.data));

  const yanit = await musteri.get("/api/me/data-export");
  assert.equal(yanit.status, 200, JSON.stringify(yanit.data).slice(0, 300));
  assert.match(yanit.headers.get("content-disposition") ?? "", /attachment; filename="donanex-verilerim-\d{4}-\d{2}-\d{2}\.json"/);
  assert.equal(yanit.headers.get("cache-control"), "no-store");
  const veri = yanit.data;
  const metin = JSON.stringify(veri);

  assert.equal(veri.format, "donanex-kisisel-veri/1");
  assert.equal(veri.account.email, "musteri@donanex.test");
  assert.ok(veri.addresses.some((a: Row) => a.line === adresSatiri && a.phone === "0555 111 22 33"), "adres çözülmüş");
  const s = veri.orders.find((o: Row) => o.orderNumber === siparis.data.orderNumber);
  assert.ok(s, "sipariş dökümde");
  assert.equal(s.contactPhone, "0555 444 55 66");
  assert.equal(s.shippingAddress.city, "Ankara");
  assert.equal(s.packages[0].items[0].quantity, 1);
  for (const anahtar of ["reviews", "questions", "answers", "supportTickets", "notifications", "returns", "warrantyClaims", "cart"]) {
    assert.ok(Array.isArray(veri[anahtar]), `${anahtar} listesi var`);
  }
  assert.ok(Array.isArray(veri.security.sessions) && veri.security.sessions.length > 0);

  // Şifreli değer ve gizli özet sızmaz.
  assert.ok(!metin.includes("enc:"), "şifreli ham değer yok");
  for (const yasak of ["password_hash", "passwordHash", "token_hash", "tokenHash", "public_key", "publicKey", "code_hash", "codeHash", "session_version"]) {
    assert.ok(!metin.includes(yasak), `${yasak} dökümde olmamalı`);
  }
  const ozet = (await app.pool.query("SELECT password_hash FROM users WHERE email = 'musteri@donanex.test'")).rows[0].password_hash;
  assert.ok(!metin.includes(ozet), "parola özeti dökümde yok");

  // Denetim kaydı; başka hesabın verisi karışmaz.
  const ikinci = (await musteri.get("/api/me/data-export")).data;
  assert.ok(ikinci.security.events.some((e: Row) => e.action === "user.data_exported"));
  const oyuncu = new Client(app.base);
  assert.ok((await oyuncu.signIn("oyuncu@donanex.test", DEMO_PASSWORD)).ok);
  const oyuncuMetni = JSON.stringify((await oyuncu.get("/api/me/data-export")).data);
  assert.ok(oyuncuMetni.includes("oyuncu@donanex.test"));
  assert.ok(!oyuncuMetni.includes("musteri@donanex.test") && !oyuncuMetni.includes(adresSatiri));
});

/* ========================================================== mutabakat */

test("mutabakat: ödenmiş paket iptalinde iade kaydı yazılır, mağaza raporu satış ve iadeyi ayırır, eksik iade ve ödeme kaydı tutarsızlık olarak çıkar", opts, async () => {
  const { magazaci, storeId, urun } = await denemeUrunu("50.00", 20);
  const yol = `/api/stores/${storeId}/reconciliation`;
  const once = (await magazaci.get(yol)).data;
  assert.equal(once.days.length, 30, "varsayılan son 30 gün");

  // Ödenmiş sipariş, sonra müşteri iptali: iptal türünde iade kaydı.
  const musteri = new Client(app.base);
  assert.ok((await musteri.signIn("musteri@donanex.test", DEMO_PASSWORD)).ok);
  await musteri.delete("/api/cart");
  await musteri.post("/api/cart/items", { productId: urun.id, quantity: 2 });
  const siparis = await musteri.post("/api/orders", checkout());
  assert.equal(siparis.status, 201, JSON.stringify(siparis.data));
  assert.equal((await musteri.post(`/api/orders/${siparis.data.orderId}/payment`, { outcome: "success" })).status, 200);
  const odendi = (await magazaci.get(yol)).data;
  assert.equal(odendi.totals.sales - once.totals.sales, 10000);
  assert.equal(odendi.totals.packages - once.totals.packages, 1);

  assert.equal((await musteri.post(`/api/me/orders/${siparis.data.orderId}/cancel`, {})).status, 200);
  const iade = await app.pool.query(
    "SELECT kind, amount_cents FROM refunds WHERE order_id = $1",
    [siparis.data.orderId]
  );
  assert.deepEqual(iade.rows.map((r) => [r.kind, Number(r.amount_cents)]), [["cancellation", 10000]]);
  const iptal = (await magazaci.get(yol)).data;
  assert.equal(iptal.totals.cancellations - once.totals.cancellations, 10000);
  assert.equal(iptal.totals.refunds - once.totals.refunds, 10000);
  assert.equal(iptal.totals.net - once.totals.net, 0, "satış ve iadesi birbirini götürür");
  assert.ok(!iptal.issues.some((i: Row) => i.orderNumber === siparis.data.orderNumber), "doğru akışta tutarsızlık yok");

  // Eski davranışın izi: iade yazılmadan iptal edilmiş ödenmiş paket (doğrudan veritabanında).
  await musteri.post("/api/cart/items", { productId: urun.id, quantity: 1 });
  const eski = await musteri.post("/api/orders", checkout());
  await musteri.post(`/api/orders/${eski.data.orderId}/payment`, { outcome: "success" });
  await app.pool.query("UPDATE order_packages SET status = 'cancelled' WHERE order_id = $1", [eski.data.orderId]);
  const eksik = (await magazaci.get(yol)).data.issues.find((i: Row) => i.orderNumber === eski.data.orderNumber);
  assert.ok(eksik, "eksik iade raporda");
  assert.equal(eksik.code, "missing_refund");
  assert.equal(eksik.expected, 5000);
  assert.equal(eksik.actual, 0);

  // Ödendi görünen ama ödeme kaydı olmayan sipariş: yalnızca platform raporunda.
  await musteri.post("/api/cart/items", { productId: urun.id, quantity: 1 });
  const kayitsiz = await musteri.post("/api/orders", checkout());
  await app.pool.query("UPDATE orders SET status = 'paid' WHERE id = $1", [kayitsiz.data.orderId]);
  await musteri.delete("/api/cart");

  // Yetki ve doğrulama.
  const calisan = new Client(app.base);
  assert.ok((await calisan.signIn("calisan@donanex.test", DEMO_PASSWORD)).ok);
  assert.equal((await calisan.get(yol)).status, 403, "çalışan mali raporu göremez");
  assert.equal((await musteri.get("/api/admin/reconciliation")).status, 403);
  assert.equal((await magazaci.get(`${yol}?from=2026-02-30`)).status, 400);
  assert.equal((await magazaci.get(`${yol}?from=2026-11-30&to=2026-11-01`)).status, 400);
  assert.equal((await magazaci.get(`${yol}?from=2024-01-01&to=2026-01-01`)).status, 400);
  const aralik = (await magazaci.get(`${yol}?from=2026-01-01&to=2026-01-07`)).data;
  assert.equal(aralik.days.length, 7);
  assert.equal(aralik.days[0].day, "2026-01-07", "en yeni gün önce");

  const admin = new Client(app.base);
  assert.ok((await admin.signIn(ADMIN_EMAIL, ADMIN_PASSWORD)).ok);
  const platform = await admin.get("/api/admin/reconciliation");
  assert.equal(platform.status, 200, JSON.stringify(platform.data));
  assert.ok(platform.data.totals.collected >= 15000);
  const kodlar = (no: string) => platform.data.issues.filter((i: Row) => i.orderNumber === no).map((i: Row) => i.code);
  assert.deepEqual(kodlar(kayitsiz.data.orderNumber), ["missing_payment"]);
  assert.deepEqual(kodlar(eski.data.orderNumber), ["missing_refund"]);
  assert.deepEqual(kodlar(siparis.data.orderNumber), []);
});

/* ========================================================== risk puanı */

test("risk: yüksek riskli sipariş yönetim listesinde gerekçeleriyle; mağaza yalnızca seviyeyi görür; inceleme kaydı otomatik işlem yapmaz", opts, async () => {
  const { magazaci, storeId, urun } = await denemeUrunu("60000.00", 30);
  const misafir = new Client(app.base);
  await misafir.post("/api/cart/items", { productId: urun.id, quantity: 10 });
  const riskli = await misafir.post(
    "/api/orders",
    checkout({ contact: { email: `riskli-${Date.now()}@example.com`, fullName: "Riskli Alıcı", phone: "0555 000 77 88" } })
  );
  assert.equal(riskli.status, 201, JSON.stringify(riskli.data));

  const musteri = new Client(app.base);
  assert.ok((await musteri.signIn("musteri@donanex.test", DEMO_PASSWORD)).ok);
  await musteri.delete("/api/cart");
  const ucuz = await denemeUrunu("20.00", 5);
  await musteri.post("/api/cart/items", { productId: ucuz.urun.id, quantity: 1 });
  const sakin = await musteri.post(
    "/api/orders",
    checkout({ contact: { email: "musteri@donanex.test", fullName: "Müşteri", phone: "0555 000 11 22" } })
  );
  assert.equal(sakin.status, 201, JSON.stringify(sakin.data));

  // Yetki: müşteri ve mağaza yönetim risk uçlarına giremez.
  assert.equal((await musteri.get("/api/admin/risk")).status, 403);
  assert.equal((await magazaci.get("/api/admin/risk")).status, 403);

  const admin = new Client(app.base);
  assert.ok((await admin.signIn(ADMIN_EMAIL, ADMIN_PASSWORD)).ok);
  const liste = await admin.get("/api/admin/risk");
  assert.equal(liste.status, 200, JSON.stringify(liste.data));
  const satir = liste.data.items.find((r: Row) => r.orderNumber === riskli.data.orderNumber);
  assert.ok(satir, "riskli sipariş listede");
  assert.equal(satir.level, "high");
  assert.equal(satir.score, 55);
  assert.deepEqual(satir.reasons.map((r: Row) => r.code).sort(), ["bulk_quantity", "guest_high_value", "very_high_value"]);
  assert.ok(!liste.data.items.some((r: Row) => r.orderNumber === sakin.data.orderNumber), "düşük risk varsayılan listede yok");
  assert.equal((await admin.get("/api/admin/risk?level=kotu")).status, 400);

  // Mağaza: yalnızca seviye; gerekçe yok.
  const paket = (await magazaci.get(`/api/stores/${storeId}/orders/${riskli.data.orderNumber}`)).data;
  assert.deepEqual(paket.risk, { level: "high", review: null });
  assert.equal((await magazaci.get(`/api/stores/${storeId}/orders/${sakin.data.orderNumber}`)).data.risk.level, "low");

  // İnceleme: şüpheli gerekçesiz olmaz; meşru işaretlenince incelenmemişler listesinden çıkar.
  const yol = `/api/admin/orders/${riskli.data.orderNumber}/risk-review`;
  assert.equal((await admin.post(yol, { decision: "suspicious" })).status, 400);
  assert.equal((await magazaci.post(yol, { decision: "legit" })).status, 403);
  const karar = await admin.post(yol, { decision: "legit", note: "Kurumsal alım, müşteri arandı." });
  assert.equal(karar.status, 201, JSON.stringify(karar.data));
  const incelenmemis = (await admin.get("/api/admin/risk?reviewed=false")).data.items;
  assert.ok(!incelenmemis.some((r: Row) => r.orderNumber === riskli.data.orderNumber));
  const tek = (await admin.get(`/api/admin/orders/${riskli.data.orderNumber}/risk`)).data;
  assert.equal(tek.review.decision, "legit");
  assert.equal(tek.score, 55, "karar puanı değiştirmez");
  assert.equal(
    (await magazaci.get(`/api/stores/${storeId}/orders/${riskli.data.orderNumber}`)).data.risk.review.decision,
    "legit"
  );

  // Otomatik işlem yok: sipariş hâlâ ödeme bekliyor, iptal edilmedi.
  const durum = await app.pool.query("SELECT status FROM orders WHERE order_number = $1", [riskli.data.orderNumber]);
  assert.equal(durum.rows[0].status, "pending_payment");
  await musteri.post(`/api/me/orders/${sakin.data.orderId}/cancel`, {});
});

/* ========================================================== varyantlar */

test("varyant: grup ve kardeş varyant ayrı SKU/stok/fiyatla; vitrinde tek kart; sepet ve sipariş varyant açıklamasını taşır; çakışmalar ve mağaza yalıtımı", opts, async () => {
  const { magazaci, storeId, urun, govde } = await denemeUrunu("1000.00", 5);
  const urunYolu = `/api/stores/${storeId}/products/${urun.id}`;
  const grupAdi = `Varyant Deneme ${Date.now()}`;

  // Stok kodu olmayan ürün varyantlı yapılamaz.
  const kodsuz = await magazaci.post(`/api/stores/${storeId}/products`, { ...govde, name: `Kodsuz ${Date.now()}`, sku: "" });
  assert.equal(kodsuz.status, 201, JSON.stringify(kodsuz.data));
  assert.equal(
    (await magazaci.post(`/api/stores/${storeId}/products/${kodsuz.data.id}/variant-group`, { name: "X", axes: ["Kapasite"], options: { Kapasite: "8 GB" } })).status,
    400
  );

  const grup = await magazaci.post(`${urunYolu}/variant-group`, { name: grupAdi, axes: ["Kapasite", "Renk"], options: { Kapasite: "16 GB", Renk: "Siyah" } });
  assert.equal(grup.status, 201, JSON.stringify(grup.data));
  assert.equal(grup.data.label, "Kapasite: 16 GB · Renk: Siyah");
  assert.equal((await magazaci.post(`${urunYolu}/variant-group`, { name: "Y", axes: ["Renk"], options: { Renk: "Mavi" } })).status, 409, "zaten grupta");

  // Kardeş varyant: kendi SKU, fiyat ve stok; ad ve açıklama kopyalanır.
  const sku32 = `${govde.sku}-32`;
  const v32 = await magazaci.post(`${urunYolu}/variants`, { options: { Kapasite: "32 GB", Renk: "Siyah" }, sku: sku32, price: "1800.00", stock: 3 });
  assert.equal(v32.status, 201, JSON.stringify(v32.data));
  assert.equal(v32.data.stock, 3);
  assert.equal(Number(v32.data.priceCents), 180000);
  // Aynı seçenek, aynı SKU ve eksik seçenek reddedilir.
  assert.equal((await magazaci.post(`${urunYolu}/variants`, { options: { Kapasite: "32 gb", Renk: "siyah" }, sku: `${govde.sku}-X` })).status, 409);
  assert.equal((await magazaci.post(`${urunYolu}/variants`, { options: { Kapasite: "64 GB", Renk: "Siyah" }, sku: sku32 })).status, 409);
  assert.equal((await magazaci.post(`${urunYolu}/variants`, { options: { Kapasite: "64 GB" }, sku: `${govde.sku}-64` })).status, 400);
  assert.equal((await magazaci.post(`${urunYolu}/variants`, { options: { Kapasite: "64 GB", Renk: "Siyah" } })).status, 400, "SKU zorunlu");
  // Varyantın SKU'su ürün formundan boşaltılamaz, başka varyantınkine çevrilemez.
  assert.equal((await magazaci.put(urunYolu, { ...govde, sku: "" })).status, 400);
  assert.equal((await magazaci.put(urunYolu, { ...govde, sku: sku32 })).status, 409);

  // Panel: grup ve kardeşler.
  const panel = (await magazaci.get(`${urunYolu}/variants`)).data;
  assert.equal(panel.group.name, grupAdi);
  assert.deepEqual(panel.siblings.map((s: Row) => s.sku).sort(), [govde.sku, sku32].sort());

  // Vitrin: grup tek kart, stokta olan en ucuz temsilci; "2 seçenek".
  const liste = (await new Client(app.base).get(`/api/products?q=${encodeURIComponent(grupAdi.split(" ").slice(-1)[0])}&pageSize=50`)).data;
  const kartlar = liste.items.filter((p: Row) => p.id === urun.id || p.id === v32.data.id);
  assert.equal(kartlar.length, 1, "grup tek kart");
  // Aramaya yalnızca 32 GB varyantının adı uyuyor: kart o varyant olur, grup kaybolmaz.
  assert.equal(kartlar[0].id, v32.data.id);
  const tum = (await new Client(app.base).get("/api/products?pageSize=100&minPrice=999&maxPrice=1900")).data.items;
  const gruptan = tum.filter((p: Row) => p.id === urun.id || p.id === v32.data.id);
  assert.equal(gruptan.length, 1, "filtresiz listede de tek kart");
  assert.equal(gruptan[0].id, urun.id, "stokta olan en ucuz varyant temsil eder");
  assert.equal(kartlar[0].variantCount, 2);

  // Ürün sayfası: seçici için kardeşler ve eksenler.
  const storeSlug = (await magazaci.get("/api/me")).data.stores[0].slug;
  const sayfa = (await new Client(app.base).get(`/api/products/${storeSlug}/${urun.slug}`)).data;
  assert.deepEqual(sayfa.variantAxes, ["Kapasite", "Renk"]);
  assert.deepEqual(sayfa.variantOptions, { Kapasite: "16 GB", Renk: "Siyah" });
  assert.equal(sayfa.variants.length, 2);
  assert.ok(sayfa.variants.some((v: Row) => v.sku === sku32 && v.stock === 3 && v.price.cents === 180000));

  // Sepet ve sipariş: varyant açıklaması; stok varyant başına düşer.
  const misafir = new Client(app.base);
  await misafir.post("/api/cart/items", { productId: v32.data.id, quantity: 2 });
  const sepet = (await misafir.get("/api/cart")).data;
  assert.equal(sepet.items[0].variantLabel, "Kapasite: 32 GB · Renk: Siyah");
  const siparis = await misafir.post("/api/orders", checkout());
  assert.equal(siparis.status, 201, JSON.stringify(siparis.data));
  const kalem = await app.pool.query(
    "SELECT oi.variant_label, oi.product_sku FROM order_items oi JOIN order_packages op ON op.id = oi.package_id WHERE op.order_id = $1",
    [siparis.data.orderId]
  );
  assert.deepEqual([kalem.rows[0].variant_label, kalem.rows[0].product_sku], ["Kapasite: 32 GB · Renk: Siyah", sku32]);
  const stoklar = await app.pool.query("SELECT id, stock FROM products WHERE id = ANY($1::uuid[])", [[urun.id, v32.data.id]]);
  const stok = Object.fromEntries(stoklar.rows.map((r) => [r.id, r.stock]));
  assert.deepEqual([stok[urun.id], stok[v32.data.id]], [5, 1], "yalnızca satılan varyantın stoğu düştü");
  // Seçenek sonradan değişse de sipariş kaydı değişmez.
  assert.equal(
    (await magazaci.put(`/api/stores/${storeId}/products/${v32.data.id}/variant`, { groupId: grup.data.id, options: { Kapasite: "32 GB", Renk: "Gece Siyahı" } })).status,
    200
  );
  const sonra = await app.pool.query(
    "SELECT oi.variant_label FROM order_items oi JOIN order_packages op ON op.id = oi.package_id WHERE op.order_id = $1",
    [siparis.data.orderId]
  );
  assert.equal(sonra.rows[0].variant_label, "Kapasite: 32 GB · Renk: Siyah");

  // Mağaza yalıtımı: başka mağaza bu grubu kullanamaz, ürünü göremez.
  const oyuncu = new Client(app.base);
  assert.ok((await oyuncu.signIn("oyuncu@donanex.test", DEMO_PASSWORD)).ok);
  const oyuncuMagaza = (await oyuncu.get("/api/me")).data.stores[0].id as string;
  const yabanci = await oyuncu.post(`/api/stores/${oyuncuMagaza}/products`, { ...govde, name: `Yabancı ${Date.now()}`, sku: `Y-${Date.now()}` });
  assert.equal(yabanci.status, 201, JSON.stringify(yabanci.data));
  assert.equal(
    (await oyuncu.put(`/api/stores/${oyuncuMagaza}/products/${yabanci.data.id}/variant`, { groupId: grup.data.id, options: { Kapasite: "8 GB", Renk: "Beyaz" } })).status,
    404
  );
  assert.equal((await oyuncu.get(`${urunYolu}/variants`)).status, 403);

  // Gruptan çıkarma: grup boşalınca silinir.
  assert.equal((await magazaci.put(`/api/stores/${storeId}/products/${v32.data.id}/variant`, { groupId: null })).status, 200);
  assert.equal((await magazaci.put(`${urunYolu}/variant`, { groupId: null })).status, 200);
  const kalan = await app.pool.query("SELECT COUNT(*)::int AS n FROM product_variant_groups WHERE id = $1", [grup.data.id]);
  assert.equal(kalan.rows[0].n, 0);
});

/* ========================================================== analitik */

test("analitik: en çok satanlar, kategori, stok tükenme tahmini ve müşteri sayısı; kişisel veri yok; yetki ve dönem doğrulaması", opts, async () => {
  const { magazaci, storeId, urun } = await denemeUrunu("100.00", 4);
  const yol = `/api/stores/${storeId}/analytics`;
  const once = (await magazaci.get(yol)).data;

  const musteri = new Client(app.base);
  assert.ok((await musteri.signIn("musteri@donanex.test", DEMO_PASSWORD)).ok);
  await musteri.delete("/api/cart");
  await musteri.post("/api/cart/items", { productId: urun.id, quantity: 3 });
  const siparis = await musteri.post("/api/orders", checkout());
  assert.equal(siparis.status, 201, JSON.stringify(siparis.data));
  assert.equal((await musteri.post(`/api/orders/${siparis.data.orderId}/payment`, { outcome: "success" })).status, 200);

  const sonra = await magazaci.get(yol);
  assert.equal(sonra.status, 200, JSON.stringify(sonra.data));
  const a = sonra.data;
  assert.equal(a.days, 30);
  assert.equal(a.summary.revenue - once.summary.revenue, 30000);
  assert.equal(a.summary.units - once.summary.units, 3);
  const satir = a.topProducts.find((p: Row) => p.id === urun.id);
  assert.ok(satir, "en çok satanlarda");
  assert.deepEqual([satir.units, satir.revenue], [3, 30000]);
  assert.ok(a.categories.some((k: Row) => k.category === "Kategorisiz" && k.revenue >= 30000));
  // 30 günde 3 adet → günde 0,1; kalan 1 adet → 10 gün.
  const tahmin = a.stockForecast.find((p: Row) => p.id === urun.id);
  assert.ok(tahmin, "tükenecekler listesinde");
  assert.deepEqual([tahmin.stock, tahmin.daysLeft], [1, 10]);
  assert.ok(a.summary.customers >= 1);
  assert.ok(Array.isArray(a.returnRates));
  assert.ok(!JSON.stringify(a).includes("musteri@donanex.test"), "kişisel veri yok");

  // Dönem ve yetki.
  assert.equal((await magazaci.get(`${yol}?days=15`)).status, 400);
  assert.equal((await magazaci.get(`${yol}?days=7`)).data.days, 7);
  const calisan = new Client(app.base);
  assert.ok((await calisan.signIn("calisan@donanex.test", DEMO_PASSWORD)).ok);
  assert.equal((await calisan.get(yol)).status, 200, "sipariş görebilen çalışan görür");
  const oyuncu = new Client(app.base);
  assert.ok((await oyuncu.signIn("oyuncu@donanex.test", DEMO_PASSWORD)).ok);
  assert.equal((await oyuncu.get(yol)).status, 403);
  assert.equal((await musteri.get("/api/admin/analytics")).status, 403);

  const admin = new Client(app.base);
  assert.ok((await admin.signIn(ADMIN_EMAIL, ADMIN_PASSWORD)).ok);
  const platform = await admin.get("/api/admin/analytics?days=90");
  assert.equal(platform.status, 200, JSON.stringify(platform.data));
  assert.ok(platform.data.summary.orders >= 1 && platform.data.summary.collected >= 30000);
  assert.ok(platform.data.topStores.some((s: Row) => s.revenue >= 30000));
  assert.ok(!JSON.stringify(platform.data).includes("musteri@donanex.test"));
});

/* ========================================================== iyzico ödeme formu */

test("iyzico: ödeme formu imzalı istekle açılır, sonuç sağlayıcıya sorulur; tekrar eden geri dönüş ve webhook çift ödeme yazmaz; red, inceleme ve tutar uyuşmazlığı", opts, async () => {
  const sahte = await startFakeIyzico();
  const iyzico = await startIyzicoApp(app, { baseUrl: sahte.base, apiKey: FAKE_API_KEY, secretKey: FAKE_SECRET_KEY });
  try {
    const musteri = new Client(iyzico.base);
    assert.ok((await musteri.signIn("musteri@donanex.test", DEMO_PASSWORD)).ok);
    assert.equal((await musteri.get("/api/payments/methods")).data.mode, "iyzico");

    const { urun } = await denemeUrunu("150.00", 20);
    const siparisAc = async (adet: number) => {
      await musteri.delete("/api/cart");
      await musteri.post("/api/cart/items", { productId: urun.id, quantity: adet });
      const s = await musteri.post("/api/orders", checkout({ contact: { email: "musteri@donanex.test", fullName: "Ayşe Nur Yılmaz", phone: "0555 123 45 67" } }));
      assert.equal(s.status, 201, JSON.stringify(s.data));
      return s.data;
    };
    const geriDonus = (token: string) =>
      musteri.request("POST", "/api/payments/iyzico/callback", `token=${encodeURIComponent(token)}`, {
        "Content-Type": "application/x-www-form-urlencoded",
        // Sağlayıcının sayfasından gelen siteler arası gönderim: CSRF korumasına takılmamalı.
        Origin: "https://sandbox-api.iyzipay.com",
        "Sec-Fetch-Site": "cross-site"
      });
    const durum = async (orderId: string) =>
      (await app.pool.query("SELECT status FROM orders WHERE id = $1", [orderId])).rows[0].status;

    /* --- 1) Başarılı ödeme --- */
    const s1 = await siparisAc(2);
    assert.equal((await musteri.post(`/api/orders/${s1.orderId}/payment`, { outcome: "success" })).status, 409, "benzetim kapalı");
    const yabanci = new Client(iyzico.base);
    assert.ok((await yabanci.signIn("oyuncu@donanex.test", DEMO_PASSWORD)).ok);
    assert.equal((await yabanci.post(`/api/orders/${s1.orderId}/checkout-form`, {})).status, 404, "başkasının siparişi");

    const form = await musteri.post(`/api/orders/${s1.orderId}/checkout-form`, {});
    assert.equal(form.status, 200, JSON.stringify(form.data));
    assert.match(form.data.paymentPageUrl, /^http:\/\/sahte-iyzico\.test\/odeme\//);
    assert.equal(sahte.yetkisiz, 0, "istek imzası belgedeki formülle doğrulandı");
    const { token, istek, paymentId } = sahte.son();
    assert.equal(istek.basketId, s1.orderId);
    assert.deepEqual([istek.price, istek.paidPrice, istek.currency], ["300.00", "300.00", "TRY"]);
    assert.equal(istek.callbackUrl, `${app.config.publicUrl}/api/payments/iyzico/callback`);
    assert.deepEqual([istek.buyer.name, istek.buyer.surname, istek.buyer.gsmNumber], ["Ayşe Nur", "Yılmaz", "+905551234567"]);
    assert.equal(istek.shippingAddress.city, "Ankara");
    assert.equal(istek.basketItems.length, 1);
    assert.equal(istek.basketItems[0].price, "300.00");
    assert.ok(!JSON.stringify(istek).match(/cardNumber|cvc/i), "kart bilgisi bizden gitmez");

    // Bilinmeyen token: hiçbir siparişi ödenmiş yapmaz.
    const uydurma = await geriDonus("uydurma-token-12345678");
    assert.equal(uydurma.status, 303);
    assert.match(uydurma.headers.get("location") ?? "", /\?odeme=hata$/);

    const donus = await geriDonus(token);
    assert.equal(donus.status, 303, JSON.stringify(donus.data));
    assert.equal(donus.headers.get("location"), `${app.config.publicUrl}/odeme/${s1.orderId}?sonuc=odendi`);
    assert.equal(await durum(s1.orderId), "paid");
    const odeme = await app.pool.query(
      "SELECT provider, status, amount_cents, reference FROM payments WHERE order_id = $1 AND status = 'succeeded'",
      [s1.orderId]
    );
    assert.deepEqual(
      odeme.rows.map((r) => [r.provider, Number(r.amount_cents), r.reference]),
      [["iyzico", 30000, paymentId]]
    );
    const kalem = await app.pool.query(
      "SELECT pi.provider_transaction_id FROM payment_items pi JOIN payments p ON p.id = pi.payment_id WHERE p.order_id = $1",
      [s1.orderId]
    );
    assert.equal(kalem.rows.length, 1, "iade ve onay için işlem numarası saklandı");

    // Tekrar eden geri dönüş ve webhook ikinci ödeme yazmaz.
    assert.match((await geriDonus(token)).headers.get("location") ?? "", /sonuc=odendi$/);
    const olay = {
      iyziEventType: "CHECKOUT_FORM_AUTH",
      iyziPaymentId: Number(paymentId),
      token,
      paymentConversationId: istek.conversationId,
      status: "SUCCESS",
      iyziEventTime: Date.now(),
      merchantId: 1
    };
    const kanca = (govde: Row, imza: string) =>
      fetch(`${iyzico.base}/api/payments/iyzico/webhook`, {
        method: "POST",
        headers: { "Content-Type": "application/json", "X-IYZ-SIGNATURE-V3": imza },
        body: JSON.stringify(govde)
      });
    assert.equal((await kanca(olay, "0".repeat(64))).status, 400, "imzasız bildirim reddedilir");
    assert.equal((await kanca({ ...olay, status: "FAILURE" }, sahte.webhookImzasi(olay))).status, 400, "imza içerikle bağlı");
    const k1 = await kanca(olay, sahte.webhookImzasi(olay));
    assert.equal(k1.status, 200);
    const k2 = await kanca(olay, sahte.webhookImzasi(olay));
    assert.equal(((await k2.json()) as Row).duplicate, true, "aynı olay ikinci kez işlenmez");
    const eski = { ...olay, iyziEventTime: Date.now() - 3 * 60 * 60 * 1000, status: "SUCCESS", iyziPaymentId: 1 };
    assert.equal((await kanca(eski, sahte.webhookImzasi(eski))).status, 400, "eski bildirim reddedilir");
    const sayi = await app.pool.query("SELECT COUNT(*)::int AS n FROM payments WHERE order_id = $1 AND status = 'succeeded'", [s1.orderId]);
    assert.equal(sayi.rows[0].n, 1);

    /* --- 2) Kart reddi: sipariş açık kalır, yeniden denenir --- */
    const s2 = await siparisAc(1);
    await musteri.post(`/api/orders/${s2.orderId}/checkout-form`, {});
    const red = sahte.son();
    sahte.sonucAyarla(red.token, "failure");
    assert.match((await geriDonus(red.token)).headers.get("location") ?? "", /sonuc=basarisiz$/);
    assert.equal(await durum(s2.orderId), "pending_payment", "başka kartla yeniden denenebilir");
    await musteri.post(`/api/orders/${s2.orderId}/checkout-form`, {});
    const ikinci = sahte.son();
    assert.notEqual(ikinci.token, red.token);
    assert.match((await geriDonus(ikinci.token)).headers.get("location") ?? "", /sonuc=odendi$/);
    assert.equal(await durum(s2.orderId), "paid");

    /* --- 2b) Ara adım ve erken ret denemeyi kilitlemez: sonradan gelen başarı siparişi öder --- */
    for (const [ilkSonuc, beklenen] of [["ara_adim", "bekliyor"], ["failure", "basarisiz"]] as const) {
      const s = await siparisAc(1);
      await musteri.post(`/api/orders/${s.orderId}/checkout-form`, {});
      const o = sahte.son();
      const bildirim = { iyziEventType: "CHECKOUT_FORM_AUTH", iyziPaymentId: Number(o.paymentId), token: o.token, paymentConversationId: o.istek.conversationId, status: "SUCCESS", iyziEventTime: Date.now() };
      sahte.sonucAyarla(o.token, ilkSonuc);
      assert.equal((await kanca(bildirim, sahte.webhookImzasi(bildirim))).status, 200);
      assert.match((await geriDonus(o.token)).headers.get("location") ?? "", new RegExp(`sonuc=${beklenen}$`));
      assert.equal(await durum(s.orderId), "pending_payment", ilkSonuc);
      const redler = await app.pool.query("SELECT COUNT(*)::int AS n FROM payments WHERE order_id = $1 AND status = 'failed'", [s.orderId]);
      assert.equal(redler.rows[0].n, ilkSonuc === "failure" ? 1 : 0, "ret bir kez yazılır, ara adım hiç yazılmaz");

      sahte.sonucAyarla(o.token, "success");
      const son = await kanca(bildirim, sahte.webhookImzasi(bildirim));
      assert.equal(son.status, 200);
      assert.equal(((await son.json()) as Row).duplicate, undefined, "kesinleşmemiş olay yutulmaz");
      assert.equal(await durum(s.orderId), "paid", ilkSonuc);
      assert.match((await geriDonus(o.token)).headers.get("location") ?? "", /sonuc=odendi$/);
      const n = await app.pool.query("SELECT COUNT(*)::int AS n FROM payments WHERE order_id = $1 AND status = 'succeeded'", [s.orderId]);
      assert.equal(n.rows[0].n, 1, "tek ödeme kaydı");
    }

    /* --- 3) Sağlayıcı incelemesi ve dolandırıcılık reddi --- */
    const s3 = await siparisAc(1);
    await musteri.post(`/api/orders/${s3.orderId}/checkout-form`, {});
    const inc = sahte.son();
    sahte.sonucAyarla(inc.token, "review");
    assert.match((await geriDonus(inc.token)).headers.get("location") ?? "", /sonuc=inceleme$/);
    assert.equal(await durum(s3.orderId), "pending_payment");
    // İnceleme sonucu onaylanınca webhook gelir: sonuç yeniden sorulur ve ödenir.
    const onay = { iyziEventType: "CHECKOUT_FORM_AUTH", iyziPaymentId: Number(inc.paymentId), token: inc.token, paymentConversationId: inc.istek.conversationId, status: "SUCCESS", iyziEventTime: Date.now() };
    // İnceleme sürerken gelen bildirim olayı "tüketmez": aynı olay sonradan işlenebilmeli.
    assert.equal((await kanca(onay, sahte.webhookImzasi(onay))).status, 200);
    assert.equal(await durum(s3.orderId), "pending_payment");
    // Sağlayıcıya sorulamazsa bildirim başarısız döner; tekrarı "zaten işlendi" sayılıp yutulmaz.
    sahte.sonucAyarla(inc.token, "outage");
    assert.notEqual((await kanca(onay, sahte.webhookImzasi(onay))).status, 200);
    sahte.sonucAyarla(inc.token, "success");
    assert.equal((await kanca(onay, sahte.webhookImzasi(onay))).status, 200);
    assert.equal(await durum(s3.orderId), "paid");

    /* --- 4) Tutar uyuşmazlığı: ödendi sayılmaz, denetime yazılır --- */
    const s4 = await siparisAc(1);
    await musteri.post(`/api/orders/${s4.orderId}/checkout-form`, {});
    const yanlis = sahte.son();
    sahte.sonucAyarla(yanlis.token, "wrong_amount");
    assert.match((await geriDonus(yanlis.token)).headers.get("location") ?? "", /sonuc=hata$/);
    assert.equal(await durum(s4.orderId), "pending_payment");
    const denetim = await app.pool.query("SELECT COUNT(*)::int AS n FROM audit_log WHERE action = 'payment.mismatch' AND resource_id = $1", [s4.orderId]);
    assert.equal(denetim.rows[0].n, 1);
    await musteri.post(`/api/me/orders/${s4.orderId}/cancel`, {});
  } finally {
    await iyzico.stop();
    await sahte.stop();
  }
});

/* ============================================== sağlayıcıya iade (iyzico) */

test("iyzico iade: ödenmiş paketin iptali sağlayıcıya iletilir; çift iade yok; ret ve yeniden deneme; yarıda kalan çağrı incelemeye düşer; benzetim siparişleri iletilmez", opts, async () => {
  const sahte = await startFakeIyzico();
  const iyzico = await startIyzicoApp(app, { baseUrl: sahte.base, apiKey: FAKE_API_KEY, secretKey: FAKE_SECRET_KEY });
  try {
    const musteri = new Client(iyzico.base);
    assert.ok((await musteri.signIn("musteri@donanex.test", DEMO_PASSWORD)).ok);
    const admin = new Client(app.base);
    assert.ok((await admin.signIn(ADMIN_EMAIL, ADMIN_PASSWORD)).ok);
    const { urun } = await denemeUrunu("150.00", 30);

    const odenmisSiparis = async () => {
      await musteri.delete("/api/cart");
      await musteri.post("/api/cart/items", { productId: urun.id, quantity: 2 });
      const s = await musteri.post("/api/orders", checkout({ contact: { email: "musteri@donanex.test", fullName: "Ayşe Yılmaz", phone: "0555 123 45 67" } }));
      assert.equal(s.status, 201, JSON.stringify(s.data));
      await musteri.post(`/api/orders/${s.data.orderId}/checkout-form`, {});
      const { token } = sahte.son();
      const d = await musteri.request("POST", "/api/payments/iyzico/callback", `token=${token}`, { "Content-Type": "application/x-www-form-urlencoded" });
      assert.match(d.headers.get("location") ?? "", /sonuc=odendi$/);
      const tx = (await app.pool.query(
        "SELECT pi.provider_transaction_id AS tx FROM payment_items pi JOIN payments p ON p.id = pi.payment_id WHERE p.order_id = $1",
        [s.data.orderId]
      )).rows[0].tx as string;
      return { orderId: s.data.orderId as string, orderNumber: s.data.orderNumber as string, tx };
    };
    const iptalEt = async (orderId: string) => {
      assert.equal((await musteri.post(`/api/me/orders/${orderId}/cancel`, {})).status, 200);
      return (await app.pool.query("SELECT id FROM refunds WHERE order_id = $1", [orderId])).rows[0].id as string;
    };
    const durum = async (refundId: string) =>
      (await app.pool.query("SELECT status FROM provider_refunds WHERE refund_id = $1", [refundId])).rows[0]?.status;
    const isle = () => iyzico.commands.execute<Row>(new ProcessProviderRefundsCommand({ limit: 50 }));

    /* --- 1) Başarılı iletim, tekrar çalıştırma çift iade yapmaz --- */
    const s1 = await odenmisSiparis();
    const r1 = await iptalEt(s1.orderId);
    assert.equal(await durum(r1), "pending", "tetikleyici iletim kaydı açtı");
    await isle();
    assert.equal(await durum(r1), "succeeded");
    assert.equal(sahte.iadeEdilen(s1.tx), 30000);
    assert.ok(sahte.iadeler.some((i) => i.paymentTransactionId === s1.tx && i.price === "300.00"));
    await isle();
    assert.equal(sahte.iadeEdilen(s1.tx), 30000, "ikinci çalıştırma yeniden iade etmez");

    /* --- 2) Sağlayıcı reddi → başarısız; mutabakatta görünür; yönetici yeniden dener --- */
    const s2 = await odenmisSiparis();
    sahte.iadeleriReddet(true);
    const r2 = await iptalEt(s2.orderId);
    await isle();
    assert.equal(await durum(r2), "failed");
    const liste = (await admin.get("/api/admin/provider-refunds?status=failed")).data;
    assert.ok(liste.items.some((r: Row) => r.refundId === r2 && /reddetti/.test(r.lastError)));
    const mutabakat = (await admin.get("/api/admin/reconciliation")).data.issues;
    assert.ok(mutabakat.some((i: Row) => i.code === "provider_refund_pending" && i.orderNumber === s2.orderNumber));
    assert.equal((await musteri.post(`/api/admin/provider-refunds/${r2}/retry`, {})).status, 403);
    sahte.iadeleriReddet(false);
    assert.equal((await admin.post(`/api/admin/provider-refunds/${r2}/retry`, {})).status, 200);
    assert.equal((await admin.post(`/api/admin/provider-refunds/${r2}/retry`, {})).status, 409, "yalnızca başarısız yeniden denenir");
    await isle();
    assert.equal(await durum(r2), "succeeded");
    assert.equal(sahte.iadeEdilen(s2.tx), 30000);

    /* --- 3) Yarıda kalan çağrı: otomatik tekrarlanmaz, incelemeye düşer --- */
    const s3 = await odenmisSiparis();
    const r3 = await iptalEt(s3.orderId);
    // Süreç çağrı sırasında durmuş gibi: parça "sent", iade 1 saattir "processing".
    await app.pool.query(
      "INSERT INTO provider_refund_parts (id, refund_id, provider_transaction_id, price_cents, status) VALUES (gen_random_uuid(), $1, $2, 30000, 'sent')",
      [r3, s3.tx]
    );
    await app.pool.query("UPDATE provider_refunds SET status = 'processing', updated_at = NOW() - INTERVAL '1 hour' WHERE refund_id = $1", [r3]);
    const onceki = sahte.iadeler.length;
    await isle();
    assert.equal(await durum(r3), "needs_review");
    assert.equal(sahte.iadeler.length, onceki, "sonucu bilinmeyen iade yeniden gönderilmedi");
    assert.equal((await admin.post(`/api/admin/provider-refunds/${r3}/retry`, {})).status, 409);
    assert.equal((await admin.post(`/api/admin/provider-refunds/${r3}/resolve`, {})).status, 400, "not zorunlu");
    assert.equal(
      (await admin.post(`/api/admin/provider-refunds/${r3}/resolve`, { note: "iyzico panelinde iade görüldü (IADE-x)." })).status,
      200
    );
    assert.equal(await durum(r3), "succeeded");

    /* --- 3b) Sağlayıcı iadeyi yaptı ama yanıt kayboldu: yeniden gönderilemez, para bir kez çıkar --- */
    const s5 = await odenmisSiparis();
    const paket = (await app.pool.query("SELECT id, store_id FROM order_packages WHERE order_id = $1", [s5.orderId])).rows[0];
    for (const status of ["preparing", "shipped", "delivered"]) {
      assert.equal((await admin.patch(`/api/stores/${paket.store_id}/orders/${s5.orderNumber}/status`, { status })).status, 200);
    }
    // Kısmi iade: ödenenin yarısı. Tam iadede ikinci isteği sağlayıcı zaten reddederdi.
    const talep = await musteri.post("/api/me/returns", { packageId: paket.id, reason: "defective", items: [{ productId: urun.id, quantity: 1 }] });
    assert.equal(talep.status, 201, JSON.stringify(talep.data));
    const talepYolu = `/api/stores/${paket.store_id}/returns/${talep.data.reference}`;
    assert.equal((await admin.post(`${talepYolu}/decision`, { decision: "approve" })).status, 200);
    assert.equal((await admin.post(`${talepYolu}/complete`, { items: [{ productId: urun.id, condition: "damaged" }] })).status, 200);
    const r5 = (await app.pool.query("SELECT id FROM refunds WHERE order_id = $1", [s5.orderId])).rows[0].id as string;
    sahte.iadeYanitiKaybolsun(true);
    await isle();
    sahte.iadeYanitiKaybolsun(false);
    assert.equal(await durum(r5), "needs_review");
    assert.equal(sahte.iadeEdilen(s5.tx), 15000);
    assert.equal((await admin.post(`/api/admin/provider-refunds/${r5}/retry`, {})).status, 409);
    await isle();
    assert.equal(sahte.iadeEdilen(s5.tx), 15000, "para ikinci kez çıkmaz");
    assert.equal((await admin.post(`/api/admin/provider-refunds/${r5}/resolve`, { note: "Panelde iade görüldü." })).status, 200);

    /* --- 4) Benzetimle ödenmiş siparişin iadesi sağlayıcıya iletilmez --- */
    const iletilen = await app.pool.query(
      `SELECT COUNT(*)::int AS n FROM provider_refunds pr JOIN refunds r ON r.id = pr.refund_id
       JOIN payments p ON p.order_id = r.order_id AND p.status = 'succeeded' WHERE p.provider = 'simulated'`
    );
    assert.equal(iletilen.rows[0].n, 0);
  } finally {
    await iyzico.stop();
    await sahte.stop();
  }
});

test("iyzico fazla ödeme: ödenmiş ya da süresi dolmuş siparişe gelen para bir kez ve tamamen iade edilir; satış iadesiyle karışmaz; inceleme siparişi en çok 72 saat tutar", opts, async () => {
  const sahte = await startFakeIyzico();
  const iyzico = await startIyzicoApp(app, { baseUrl: sahte.base, apiKey: FAKE_API_KEY, secretKey: FAKE_SECRET_KEY });
  try {
    const musteri = new Client(iyzico.base);
    assert.ok((await musteri.signIn("musteri@donanex.test", DEMO_PASSWORD)).ok);
    const admin = new Client(app.base);
    assert.ok((await admin.signIn(ADMIN_EMAIL, ADMIN_PASSWORD)).ok);
    const { urun } = await denemeUrunu("150.00", 30);

    const siparisAc = async () => {
      await musteri.delete("/api/cart");
      await musteri.post("/api/cart/items", { productId: urun.id, quantity: 2 });
      const s = await musteri.post("/api/orders", checkout({ contact: { email: "musteri@donanex.test", fullName: "Ayşe Yılmaz", phone: "0555 123 45 67" } }));
      assert.equal(s.status, 201, JSON.stringify(s.data));
      return s.data as Row;
    };
    const formAc = async (orderId: string) => {
      assert.equal((await musteri.post(`/api/orders/${orderId}/checkout-form`, {})).status, 200);
      return sahte.son();
    };
    const don = async (token: string) =>
      (await musteri.request("POST", "/api/payments/iyzico/callback", `token=${token}`, { "Content-Type": "application/x-www-form-urlencoded" })).headers.get("location") ?? "";
    const islem = async (paymentId: string) =>
      (await app.pool.query(
        "SELECT pi.provider_transaction_id AS tx FROM payment_items pi JOIN payments p ON p.id = pi.payment_id WHERE p.reference = $1",
        [paymentId]
      )).rows[0].tx as string;
    const fazlaIadeler = async (orderId: string) =>
      (await app.pool.query(
        "SELECT pr.refund_id AS id, pr.status FROM provider_refunds pr JOIN payments p ON p.id = pr.payment_id WHERE p.order_id = $1",
        [orderId]
      )).rows;
    const sorunlar = async (orderNumber: string) =>
      (await admin.get("/api/admin/reconciliation")).data.issues.filter((i: Row) => i.orderNumber === orderNumber).map((i: Row) => i.code);
    const durum = async (orderId: string) => (await app.pool.query("SELECT status FROM orders WHERE id = $1", [orderId])).rows[0].status;
    const stok = async () => (await app.pool.query("SELECT stock FROM products WHERE id = $1", [urun.id])).rows[0].stock;
    const isle = () => iyzico.commands.execute<Row>(new ProcessProviderRefundsCommand({ limit: 50 }));

    /* --- 1) İki sekmede iki ödeme: ikincisi iade edilir, sipariş ödenmiş kalır --- */
    const s1 = await siparisAc();
    const bir = await formAc(s1.orderId);
    const iki = await formAc(s1.orderId);
    assert.match(await don(bir.token), /sonuc=odendi$/);
    assert.match(await don(iki.token), /sonuc=iade$/);
    assert.match(await don(iki.token), /sonuc=iade$/, "tekrar gelen dönüş aynı sonucu verir");
    assert.equal(await durum(s1.orderId), "paid");
    assert.equal((await fazlaIadeler(s1.orderId)).length, 1, "tek iade açılır");
    assert.deepEqual(await sorunlar(s1.orderNumber), [], "fazla ödeme satış sayılmaz");

    // Fazla ödeme iade edilmeden sipariş de iptal olur: iki iade kendi ödemesinden çıkar.
    assert.equal((await musteri.post(`/api/me/orders/${s1.orderId}/cancel`, {})).status, 200);
    await isle();
    await isle();
    assert.equal(sahte.iadeEdilen(await islem(bir.paymentId)), 30000);
    assert.equal(sahte.iadeEdilen(await islem(iki.paymentId)), 30000);
    assert.equal((await fazlaIadeler(s1.orderId))[0].status, "succeeded");
    assert.equal((await app.pool.query("SELECT COUNT(*)::int AS n FROM refunds WHERE order_id = $1", [s1.orderId])).rows[0].n, 1, "satış iadesi yalnızca iptalinki");
    assert.deepEqual(await sorunlar(s1.orderNumber), []);

    /* --- 2) Fazla ödemenin iadesi reddedilirse yönetimde görünür ve yeniden denenir --- */
    const s2 = await siparisAc();
    const uc = await formAc(s2.orderId);
    const dort = await formAc(s2.orderId);
    await don(uc.token);
    await don(dort.token);
    sahte.iadeleriReddet(true);
    await isle();
    sahte.iadeleriReddet(false);
    const satir = (await admin.get("/api/admin/provider-refunds?status=failed")).data.items.find((r: Row) => r.orderNumber === s2.orderNumber);
    assert.deepEqual([satir.kind, satir.amountCents, satir.storeName], ["surplus", 30000, null]);
    assert.deepEqual(await sorunlar(s2.orderNumber), ["provider_refund_pending"]);
    assert.equal((await admin.post(`/api/admin/provider-refunds/${satir.refundId}/retry`, {})).status, 200);
    await isle();
    assert.equal(sahte.iadeEdilen(await islem(dort.paymentId)), 30000);
    assert.equal(sahte.iadeEdilen(await islem(uc.paymentId)), 0, "asıl ödemeye dokunulmaz");

    /* --- 3) İnceleme 72 saati aşınca stok bırakılır; sonradan onaylanan para iade edilir --- */
    const oncekiStok = await stok();
    const s3 = await siparisAc();
    const inc = await formAc(s3.orderId);
    sahte.sonucAyarla(inc.token, "review");
    assert.match(await don(inc.token), /sonuc=inceleme$/);
    await app.pool.query("UPDATE orders SET placed_at = NOW() - INTERVAL '400 days' WHERE id = $1", [s3.orderId]);
    const sureDolumu = () => app.commands.execute<Row>(new ExpireUnpaidOrdersCommand({ olderThanMinutes: 399 * 24 * 60 }));
    const denemeYasi = (saat: number) =>
      app.pool.query("UPDATE payment_attempts SET created_at = NOW() - make_interval(hours => $2) WHERE order_id = $1", [s3.orderId, saat]);
    await denemeYasi(71);
    await sureDolumu();
    assert.equal(await durum(s3.orderId), "pending_payment", "inceleme sürüyor");
    await denemeYasi(73);
    assert.match(await don(inc.token), /sonuc=inceleme$/, "tekrar gelen bildirim süreyi uzatmaz");
    await sureDolumu();
    assert.equal(await durum(s3.orderId), "cancelled");
    assert.equal(await stok(), oncekiStok, "ayrılan stok geri döndü");
    assert.deepEqual(await sorunlar(s3.orderNumber), ["payment_review_unresolved"]);

    sahte.sonucAyarla(inc.token, "success");
    assert.match(await don(inc.token), /sonuc=iade$/);
    await isle();
    assert.equal(sahte.iadeEdilen(await islem(inc.paymentId)), 30000);
    assert.equal(await durum(s3.orderId), "cancelled");
    assert.deepEqual(await sorunlar(s3.orderNumber), []);
  } finally {
    await iyzico.stop();
    await sahte.stop();
  }
});

/* ========================================================== komisyon ve hakediş */

test("komisyon: %10 sipariş anında pakete yazılır; mağaza paket ayrıntısında ve mutabakatta komisyon ve hakediş; iadede komisyon geri döner", opts, async () => {
  const { magazaci, storeId, urun } = await denemeUrunu("150.00", 10);
  const yol = `/api/stores/${storeId}/reconciliation`;
  const once = (await magazaci.get(yol)).data.totals;

  const musteri = new Client(app.base);
  assert.ok((await musteri.signIn("musteri@donanex.test", DEMO_PASSWORD)).ok);
  await musteri.delete("/api/cart");
  await musteri.post("/api/cart/items", { productId: urun.id, quantity: 2 });
  const s = await musteri.post("/api/orders", checkout());
  assert.equal(s.status, 201, JSON.stringify(s.data));
  await musteri.post(`/api/orders/${s.data.orderId}/payment`, { outcome: "success" });

  const paket = (await magazaci.get(`/api/stores/${storeId}/orders/${s.data.orderNumber}`)).data;
  assert.equal(paket.commissionBps, 1000);
  assert.deepEqual([paket.commission.cents, paket.payout.cents], [3000, 27000]);

  const sonra = (await magazaci.get(yol)).data.totals;
  assert.equal(sonra.commission - once.commission, 3000);
  assert.equal(sonra.payout - once.payout, 27000);

  // İptal: tüm tutar iade, komisyon da geri döner → hakediş ve komisyon farkı sıfır.
  assert.equal((await musteri.post(`/api/me/orders/${s.data.orderId}/cancel`, {})).status, 200);
  const iptal = (await magazaci.get(yol)).data.totals;
  assert.equal(iptal.commission - once.commission, 0);
  assert.equal(iptal.payout - once.payout, 0);

  const admin = new Client(app.base);
  assert.ok((await admin.signIn(ADMIN_EMAIL, ADMIN_PASSWORD)).ok);
  const platform = (await admin.get("/api/admin/reconciliation")).data.totals;
  assert.equal(typeof platform.commission, "number");
  assert.equal(platform.payout, platform.net - platform.commission, "hakediş = net − komisyon");
});

/* ========================================================== hesap silme */

test("hesap silme: parola ve yazılı onay; açık siparişte engellenir; kişisel veri anonimleşir, sipariş tutarı 10 yıl kalır; giriş imkânsız", opts, async () => {
  const email = `silinecek${Date.now()}@example.com`;
  const parola = "SilinecekHesap2026";
  const kisi = new Client(app.base);
  assert.equal((await kisi.post("/api/auth/register", { fullName: "Silinecek Kişi", email, password: parola })).status, 201);
  assert.ok((await kisi.signIn(email, parola)).ok);
  const benimId = (await kisi.get("/api/me")).data.id as string;
  await kisi.post("/api/me/addresses", { title: "Ev", fullName: "Silinecek Kişi", phone: "0555 999 88 77", city: "Bursa", district: "Nilüfer", line: "Gizli Sok. 7" });

  // Teslim edilmiş bir sipariş (mali kayıt) ve açık bir sipariş.
  const { magazaci, storeId, urun } = await denemeUrunu("80.00", 10);
  assert.equal((await kisi.put(`/api/me/favorites/${urun.id}`, {})).status, 200);
  const siparisVer = async () => {
    await kisi.delete("/api/cart");
    await kisi.post("/api/cart/items", { productId: urun.id, quantity: 1 });
    const s = await kisi.post("/api/orders", checkout({ contact: { email, fullName: "Silinecek Kişi", phone: "0555 999 88 77" } }));
    assert.equal(s.status, 201, JSON.stringify(s.data));
    return s.data;
  };
  const teslim = await siparisVer();
  await kisi.post(`/api/orders/${teslim.orderId}/payment`, { outcome: "success" });
  for (const status of ["preparing", "shipped", "delivered"]) {
    await magazaci.patch(`/api/stores/${storeId}/orders/${teslim.orderNumber}/status`, { status });
  }
  const acik = await siparisVer();

  // Onay ve parola zorunlu.
  assert.equal((await kisi.post("/api/me/delete-account", { currentPassword: parola, confirm: "evet" })).status, 400);
  assert.equal((await kisi.post("/api/me/delete-account", { currentPassword: "yanlis", confirm: "HESABIMI SİL" })).status, 401);
  // Açık sipariş varken silinmez.
  const engel = await kisi.post("/api/me/delete-account", { currentPassword: parola, confirm: "hesabımı sil" });
  assert.equal(engel.status, 409, JSON.stringify(engel.data));
  assert.match(engel.data.message, new RegExp(acik.orderNumber));
  // Mağaza sahibi de silinemez.
  assert.equal((await magazaci.post("/api/me/delete-account", { currentPassword: DEMO_PASSWORD, confirm: "HESABIMI SİL" })).status, 409);

  await kisi.post(`/api/me/orders/${acik.orderId}/cancel`, {});
  const sira = app.outbox.messages.length;
  const sil = await kisi.post("/api/me/delete-account", { currentPassword: parola, confirm: "HESABIMI SİL" });
  assert.equal(sil.status, 200, JSON.stringify(sil.data));
  assert.equal(new Date(sil.data.purgeAfter).getUTCFullYear(), new Date().getUTCFullYear() + 10);

  // Bilgilendirme özgün adrese gitti.
  assert.ok(await app.outbox.waitFor((m) => m.to === email && m.subject === "Hesabınız silindi", 5000, sira));

  // Kişisel veri yok; mali kayıt duruyor.
  const u = (await app.pool.query("SELECT email, full_name, phone, status, purge_after FROM users WHERE id = $1", [benimId])).rows[0];
  assert.deepEqual([u.full_name, u.phone, u.status], ["Silinmiş kullanıcı", null, "deleted"]);
  assert.ok(!u.email.includes("silinecek") && u.email.endsWith("@silinmis.invalid"));
  assert.equal((await app.pool.query("SELECT COUNT(*)::int AS n FROM user_addresses WHERE user_id = $1", [benimId])).rows[0].n, 0);
  assert.equal((await app.pool.query("SELECT COUNT(*)::int AS n FROM favorites WHERE user_id = $1", [benimId])).rows[0].n, 0, "favoriler silinir");
  const s = (await app.pool.query("SELECT contact_full_name, contact_email, total_cents, anonymized_at FROM orders WHERE id = $1", [teslim.orderId])).rows[0];
  assert.equal(s.contact_full_name, "Silinmiş kullanıcı");
  assert.ok(!s.contact_email.includes("silinecek"));
  assert.equal(Number(s.total_cents), 8000, "tutar saklanır");
  assert.ok(s.anonymized_at);
  const butunVeri = JSON.stringify((await app.pool.query("SELECT * FROM orders WHERE user_id = $1", [benimId])).rows);
  assert.ok(!butunVeri.includes("Gizli Sok") && !butunVeri.includes("0555 999"), "açık adres ve telefon şifreli bile kalmadı");
  // Mağaza siparişi görür, kişiyi görmez.
  const paket = (await magazaci.get(`/api/stores/${storeId}/orders/${teslim.orderNumber}`)).data;
  assert.equal(paket.customerName, "Silinmiş kullanıcı");
  assert.equal(paket.shippingAddress.city, "Ankara");

  // Eski oturum ve yeni giriş çalışmaz.
  // Aktif olmayan hesap: askıya alınmış hesapla aynı yanıt (erişim yok).
  assert.ok([401, 403].includes((await kisi.get("/api/me")).status));
  assert.equal((await new Client(app.base).signIn(email, parola)).ok, false);

  // Saklama süresi dolmadan imha yok.
  const say = async (sql: string, p: unknown) => (await app.pool.query(`SELECT COUNT(*)::int AS n FROM ${sql}`, [p])).rows[0].n as number;
  assert.deepEqual(await app.commands.execute(new PurgeExpiredAccountsCommand()), { accounts: 0, orders: 0 });
  assert.equal(await say("payments WHERE order_id = $1", teslim.orderId), 1);

  // Süre dolunca sipariş, ödeme ve hesap satırı birlikte yok olur; denetim kaydı kalır.
  const baskaOdeme = await say("payments WHERE order_id <> $1", teslim.orderId);
  await app.pool.query("UPDATE users SET purge_after = NOW() - INTERVAL '1 minute' WHERE id = $1", [benimId]);
  assert.deepEqual(await app.commands.execute(new PurgeExpiredAccountsCommand()), { accounts: 1, orders: 2 });
  for (const [sql, p] of [["orders WHERE id = $1", teslim.orderId], ["payments WHERE order_id = $1", teslim.orderId], ["users WHERE id = $1", benimId]] as const) {
    assert.equal(await say(sql, p), 0, sql);
  }
  assert.equal(await say("payments WHERE order_id <> $1", teslim.orderId), baskaOdeme, "başkasının kaydına dokunulmaz");
  const iz = (await app.pool.query("SELECT metadata FROM audit_log WHERE action = 'user.purged' AND resource_id = $1", [benimId])).rows;
  assert.deepEqual(iz.map((r: Row) => r.metadata), [{ orders: 2, accountRemoved: true }]);
  assert.deepEqual(await app.commands.execute(new PurgeExpiredAccountsCommand()), { accounts: 0, orders: 0 });

  // Kilit, imha dışında kapalı: ayar açıkken bile doğrudan silme ve güncelleme reddedilir.
  const c = await app.pool.connect();
  try {
    for (const sql of ["DELETE FROM payments", "UPDATE payments SET amount_cents = 1"]) {
      await c.query("BEGIN");
      await c.query("SET LOCAL donanex.imha = 'on'");
      await assert.rejects(c.query(sql), /yalnızca eklenebilir/);
      await c.query("ROLLBACK");
    }
  } finally {
    c.release();
  }
});

test("telefonla arama: şifreli telefon tam numarayla bulunur, parçasıyla bulunmaz", opts, async () => {
  const email = `telefon${Date.now()}@example.com`;
  const kisi = new Client(app.base);
  assert.equal((await kisi.post("/api/auth/register", { fullName: "Telefon Arama", email, password: "TelefonArama2026", phone: "0532 765 43 21" })).status, 201);
  assert.ok((await kisi.signIn(email, "TelefonArama2026")).ok);
  const urun = await firstProduct();
  await kisi.post("/api/cart/items", { productId: urun.id, quantity: 1 });
  const s = await kisi.post("/api/orders", checkout({ contact: { email, fullName: "Telefon Arama", phone: "+90 532 765 43 21" } }));
  assert.equal(s.status, 201, JSON.stringify(s.data));

  const yonetici = await adminGirisi();
  const kisiler = async (q: string) =>
    (await yonetici.get(`/api/admin/users?q=${encodeURIComponent(q)}`)).data.items.map((u: Row) => u.email);
  const siparisler = async (q: string) =>
    (await yonetici.get(`/api/admin/orders?q=${encodeURIComponent(q)}`)).data.items.map((o: Row) => o.orderNumber);
  for (const yazim of ["05327654321", "+90 (532) 765 43 21"]) {
    assert.deepEqual(await kisiler(yazim), [email], yazim);
    assert.deepEqual(await siparisler(yazim), [s.data.orderNumber], yazim);
  }
  assert.deepEqual(await kisiler("7654321"), []);

  // Numara değişince eskisiyle bulunmaz.
  assert.equal((await kisi.put("/api/me/profile", { fullName: "Telefon Arama", phone: "0533 111 00 99" })).status, 200);
  assert.deepEqual(await kisiler("05327654321"), []);
  assert.deepEqual(await kisiler("05331110099"), [email]);
});

test("tarayıcı bildirimi: abone olan tarayıcıya şifreli gider; çıkışta ve servis 'yok' deyince durur", opts, async () => {
  const email = `push${Date.now()}@example.com`;
  const kisi = new Client(app.base);
  assert.equal((await kisi.post("/api/auth/register", { fullName: "Push Kişi", email, password: "PushKisi2026" })).status, 201);
  assert.ok((await kisi.signIn(email, "PushKisi2026")).ok);
  const id = (await kisi.get("/api/me")).data.id as string;
  assert.equal((await kisi.get("/api/me/push")).data.publicKey, app.config.vapid!.publicKey);
  assert.equal((await new Client(app.base).get("/api/me/push")).status, 401);

  const tarayici = crypto.createECDH("prime256v1");
  tarayici.generateKeys();
  const endpoint = `https://fcm.googleapis.com/fcm/send/${id}`;
  const subscription = { endpoint, keys: { p256dh: tarayici.getPublicKey("base64url"), auth: crypto.randomBytes(16).toString("base64url") } };
  assert.equal((await kisi.put("/api/me/push", { subscription: { ...subscription, endpoint: "https://127.0.0.1/x" } })).status, 400, "iç ağ adresi reddedilir");
  assert.equal((await kisi.put("/api/me/push", { subscription })).status, 200);

  const gonder = (scope = "user") =>
    app.commands.execute(new SendPushCommand({ items: [{ id: crypto.randomUUID(), scope, scopeId: id, title: "Kargoda", body: "Yola çıktı", url: "/x" }] }));
  const gelen = () => app.push.istekler.filter((i) => i.url === endpoint);
  // Tarayıcının yaptığı gibi açar (RFC 8291): içerik gerçekten okunabiliyor mu?
  const ac = (b: Buffer): Row => {
    const turet = (ikm: Buffer, salt: Buffer, info: Buffer, n: number) => Buffer.from(crypto.hkdfSync("sha256", ikm, salt, info, n));
    const [salt, gonderen, veri] = [b.subarray(0, 16), b.subarray(21, 86), b.subarray(86)];
    const ikm = turet(
      tarayici.computeSecret(gonderen),
      Buffer.from(subscription.keys.auth, "base64url"),
      Buffer.concat([Buffer.from("WebPush: info\0"), tarayici.getPublicKey(), gonderen]),
      32
    );
    const d = crypto.createDecipheriv(
      "aes-128-gcm",
      turet(ikm, salt, Buffer.from("Content-Encoding: aes128gcm\0"), 16),
      turet(ikm, salt, Buffer.from("Content-Encoding: nonce\0"), 12)
    );
    d.setAuthTag(veri.subarray(-16));
    return JSON.parse(Buffer.concat([d.update(veri.subarray(0, -16)), d.final()]).subarray(0, -1).toString());
  };
  const basliklar = () => gelen().map((i) => ac(i.body).title as string);
  assert.deepEqual(await gonder("store"), { sent: 0 }, "mağaza kutusu kişiye gönderilmez");
  assert.deepEqual(await gonder(), { sent: 1 });
  assert.match(gelen()[0].headers.Authorization, /^vapid t=/);
  assert.ok(!gelen()[0].body.toString("latin1").includes("Kargoda"), "içerik şifreli");

  // Başkası bu aboneliği kaldıramaz.
  const { magazaci: baska } = await magazaciGir();
  await baska.delete("/api/me/push", { endpoint });
  assert.deepEqual(await gonder(), { sent: 1 });

  // Servis 410 derse abonelik silinir.
  app.push.durum = 410;
  try {
    assert.deepEqual(await gonder(), { sent: 0 });
  } finally {
    app.push.durum = 201;
  }
  assert.deepEqual(await gonder(), { sent: 0 });
  // Kayıt ve giriş olaylarının kendi bildirimi de gelebilir; burada yalnızca denemeninkiler sayılır.
  assert.equal(basliklar().filter((b) => b === "Kargoda").length, 3, basliklar().join(" | "));

  // Çıkıştan sonra gönderilmez.
  assert.equal((await kisi.put("/api/me/push", { subscription })).status, 200);
  assert.deepEqual(await gonder(), { sent: 1 });
  await kisi.post("/api/auth/sign-out", {});
  assert.deepEqual(await gonder(), { sent: 0 });
});

/* ------------------------------------------------------------------ içerik yönetimi */

async function adminGirisi(): Promise<Client> {
  const admin = new Client(app.base);
  assert.ok((await admin.signIn(ADMIN_EMAIL, ADMIN_PASSWORD)).ok);
  return admin;
}

test("içerik: marka kodsuz eklenir, logo yüklenir, görünürlük ve çakışma denetlenir", opts, async () => {
  const admin = await adminGirisi();
  const ad = `Testmarka ${Date.now()}`;

  // Logo yükleme: gerçek PNG kabul, sahte dosya ve yanlış tür reddedilir, yayındaki kayıt değişmez.
  const logo = await admin.upload("/api/admin/gorseller", GECERLI_PNG, "image/png");
  assert.equal(logo.status, 201, JSON.stringify(logo.data));
  const sahte = await admin.upload("/api/admin/gorseller", Buffer.from("<svg onload=alert(1)>"), "image/png");
  assert.equal(sahte.status, 400);
  assert.equal((await admin.upload("/api/admin/gorseller", Buffer.from("x"), "image/svg+xml")).status, 415);
  assert.equal(
    (await admin.upload("/api/admin/gorseller", Buffer.concat([GECERLI_PNG, Buffer.alloc(3 * 1024 * 1024)]), "image/png")).status,
    413,
    "2 MB üstü reddedilir"
  );
  const dosya = await fetch(`${app.base}${logo.data.imageUrl}`);
  assert.equal(dosya.status, 200);
  assert.equal(dosya.headers.get("content-type"), "image/webp");

  // Dış adres logo olarak kabul edilmez.
  const dis = await admin.post("/api/admin/brands", { name: ad, logoUrl: "https://ornek.com/logo.png" });
  assert.equal(dis.status, 400);

  const olustur = await admin.post("/api/admin/brands", {
    name: ad,
    description: "Panelden eklenen test markası.",
    logoUrl: logo.data.imageUrl
  });
  assert.equal(olustur.status, 201, JSON.stringify(olustur.data));
  const marka = olustur.data;
  assert.equal(marka.status, "active");
  assert.equal(marka.verified, false, "onay işareti kendiliğinden verilmez");
  assert.equal((await admin.post("/api/admin/brands", { name: ad.toUpperCase() })).status, 409, "aynı kısa ad ikinci kez açılamaz");

  // Marka sayfasında logo doğru görünür; yönetim listesinde de var.
  const sayfa = await anon.get(`/api/brands/${marka.slug}`);
  assert.equal(sayfa.status, 200);
  assert.equal(sayfa.data.logoUrl, logo.data.imageUrl);
  assert.ok((await admin.get("/api/admin/brands")).data.items.some((m: Row) => m.id === marka.id));
  assert.ok((await anon.get("/api/brands?tumu=1")).data.items.some((m: Row) => m.id === marka.id));

  // Güncelleme: sürüm artar; eski sürümle ikinci düzenleme sessizce ezmez.
  const yeniLogo = await admin.upload("/api/admin/gorseller", GECERLI_PNG, "image/png");
  const guncel = await admin.put(`/api/admin/brands/${marka.id}`, {
    version: marka.version,
    name: ad,
    description: "Güncel açıklama",
    logoUrl: yeniLogo.data.imageUrl,
    verified: false,
    status: "active"
  });
  assert.equal(guncel.status, 200, JSON.stringify(guncel.data));
  assert.equal(guncel.data.version, marka.version + 1);
  const eskiSurum = await admin.put(`/api/admin/brands/${marka.id}`, { version: marka.version, name: ad, status: "hidden" });
  assert.equal(eskiSurum.status, 409);
  assert.equal((await anon.get(`/api/brands/${marka.slug}`)).data.description, "Güncel açıklama");
  assert.equal((await fetch(`${app.base}${logo.data.imageUrl}`)).status, 200, "eski dosya silinmez (geri alma)");

  // Gizlenen marka vitrinden kalkar, kayıt ve geçmiş durur; geri açılabilir.
  const gizle = await admin.put(`/api/admin/brands/${marka.id}`, { version: guncel.data.version, name: ad, status: "hidden" });
  assert.equal(gizle.status, 200);
  assert.equal((await anon.get(`/api/brands/${marka.slug}`)).status, 404);
  assert.equal((await anon.get("/api/brands?tumu=1")).data.items.some((m: Row) => m.id === marka.id), false);
  assert.ok((await admin.get("/api/admin/brands")).data.items.some((m: Row) => m.id === marka.id && m.status === "hidden"));
});

test("içerik: banner taslaktan yayına, zamanlama, duraklatma, arşiv ve görsel değişimi", opts, async () => {
  const admin = await adminGirisi();
  const resim = (await admin.upload("/api/admin/gorseller", GECERLI_PNG, "image/png")).data.imageUrl;
  const mobil = (await admin.upload("/api/admin/gorseller", GECERLI_PNG, "image/png")).data.imageUrl;
  const baslik = `Kampanya ${Date.now()}`;
  const govde = {
    title: baslik,
    eyebrow: "Yeni",
    subtitle: "Seçili ürünlerde fırsat",
    ctaLabel: "İncele",
    targetPath: "/urunler?kategori=mouse",
    imageUrl: resim,
    imageMobileUrl: mobil,
    imageAlt: "Kablosuz mouse görseli",
    imageRights: "Üretici basın kiti; yayın izni yazılı",
    priority: 5
  };
  const gorunuyor = async (id: string) =>
    (await anon.get("/api/banners?alan=home_hero")).data.items.some((b: Row) => b.id === id);

  // Doğrulama: hak notu yok, dış bağlantı, bilinmeyen alan, tek başına bitiş.
  assert.equal((await admin.post("/api/admin/banners", { ...govde, imageRights: "" })).status, 400);
  assert.equal((await admin.post("/api/admin/banners", { ...govde, targetPath: "https://kotu.com" })).status, 400);
  assert.equal((await admin.post("/api/admin/banners", { ...govde, imageUrl: "/images/urunler/ssd.png" })).status, 400);
  assert.equal(
    (await admin.post("/api/admin/banners", { ...govde, startsAt: "2031-01-02T00:00:00Z", endsAt: "2031-01-01T00:00:00Z" })).status,
    400
  );

  // Taslak vitrinde görünmez, önizleme (yönetim) görür.
  const taslak = await admin.post("/api/admin/banners", govde);
  assert.equal(taslak.status, 201, JSON.stringify(taslak.data));
  let b = taslak.data;
  assert.equal(b.status, "draft");
  assert.equal(await gorunuyor(b.id), false);
  assert.equal((await admin.get(`/api/admin/banners/${b.id}`)).data.title, baslik);

  // Geçersiz geçiş: taslak doğrudan duraklatılamaz.
  assert.equal((await admin.post(`/api/admin/banners/${b.id}/status`, { version: b.version, status: "paused" })).status, 400);

  // Yayınla: vitrinde hemen görünür (önbellek temizlenir); yönetim alanları sızmaz.
  const yayin = await admin.post(`/api/admin/banners/${b.id}/status`, { version: b.version, status: "published" });
  assert.equal(yayin.status, 200, JSON.stringify(yayin.data));
  b = yayin.data;
  assert.equal(await gorunuyor(b.id), true);
  const vitrinde = (await anon.get("/api/banners?alan=home_hero")).data.items.find((x: Row) => x.id === b.id);
  assert.equal(vitrinde.imageUrl, resim);
  assert.equal(vitrinde.imageMobileUrl, mobil);
  assert.equal("imageRights" in vitrinde || "version" in vitrinde || "status" in vitrinde, false);

  // Eşzamanlı düzenleme: eski sürümle gelen ikinci yönetici sessizce ezmez.
  const yeniResim = (await admin.upload("/api/admin/gorseller", GECERLI_PNG, "image/png")).data.imageUrl;
  const duzenle = await admin.put(`/api/admin/banners/${b.id}`, { ...govde, imageUrl: yeniResim, version: b.version });
  assert.equal(duzenle.status, 200, JSON.stringify(duzenle.data));
  assert.equal((await admin.put(`/api/admin/banners/${b.id}`, { ...govde, title: "Ezici", version: b.version })).status, 409);
  b = duzenle.data;
  const guncel = (await anon.get("/api/banners?alan=home_hero")).data.items.find((x: Row) => x.id === b.id);
  assert.equal(guncel.imageUrl, yeniResim, "görsel değişimi vitrine yansır");
  assert.equal(guncel.title, baslik, "başlık ezilmedi");
  assert.equal((await fetch(`${app.base}${resim}`)).status, 200, "eski görsel dosyası geri alma için durur");

  // Süresi dolmuş ve gelecekte başlayan banner vitrinde görünmez; zaman penceresi kendiliğinden işler.
  const gecmis = await admin.put(`/api/admin/banners/${b.id}`, {
    ...govde, imageUrl: yeniResim, version: b.version, startsAt: "2020-01-01T00:00:00Z", endsAt: "2020-02-01T00:00:00Z"
  });
  assert.equal(gecmis.status, 200);
  b = gecmis.data;
  assert.equal(await gorunuyor(b.id), false, "süresi dolmuş");
  const gelecek = await admin.put(`/api/admin/banners/${b.id}`, {
    ...govde, imageUrl: yeniResim, version: b.version, startsAt: "2099-01-01T00:00:00Z"
  });
  b = gelecek.data;
  assert.equal(await gorunuyor(b.id), false, "zamanlanmış, henüz başlamadı");
  assert.equal((await admin.get("/api/admin/banners")).data.items.find((x: Row) => x.id === b.id).live, false);
  const acik = await admin.put(`/api/admin/banners/${b.id}`, {
    ...govde, imageUrl: yeniResim, version: b.version, startsAt: "2020-01-01T00:00:00Z", endsAt: "2099-01-01T00:00:00Z"
  });
  b = acik.data;
  assert.equal(await gorunuyor(b.id), true, "pencere içinde yeniden görünür");

  // Öncelik: yüksek öncelikli banner önde.
  const onde = await admin.post("/api/admin/banners", { ...govde, title: `${baslik} önde`, priority: 90 });
  const onYayin = await admin.post(`/api/admin/banners/${onde.data.id}/status`, { version: onde.data.version, status: "published" });
  assert.equal(onYayin.status, 200);
  const sira = (await anon.get("/api/banners?alan=home_hero")).data.items.map((x: Row) => x.id);
  assert.ok(sira.indexOf(onde.data.id) < sira.indexOf(b.id));

  // Duraklat, geri al, arşivle: arşivdeki düzenlenemez; geri alma taslağa.
  const dur = await admin.post(`/api/admin/banners/${b.id}/status`, { version: b.version, status: "paused" });
  assert.equal(await gorunuyor(b.id), false);
  const devam = await admin.post(`/api/admin/banners/${b.id}/status`, { version: dur.data.version, status: "published" });
  assert.equal(await gorunuyor(b.id), true);
  const arsiv = await admin.post(`/api/admin/banners/${b.id}/status`, { version: devam.data.version, status: "archived" });
  assert.equal(arsiv.status, 200);
  assert.equal(await gorunuyor(b.id), false);
  assert.equal((await admin.put(`/api/admin/banners/${b.id}`, { ...govde, version: arsiv.data.version })).status, 409);
  assert.equal((await admin.post(`/api/admin/banners/${b.id}/status`, { version: arsiv.data.version, status: "published" })).status, 400);
  assert.equal((await admin.post(`/api/admin/banners/${b.id}/status`, { version: arsiv.data.version, status: "draft" })).status, 200);
  await admin.post(`/api/admin/banners/${onde.data.id}/status`, { version: onYayin.data.version, status: "archived" });
});

test("içerik: mağaza, müşteri ve oturumsuz kullanıcı vitrin içeriğini değiştiremez", opts, async () => {
  const admin = await adminGirisi();
  const taslak = await admin.post("/api/admin/banners", {
    title: `Yetki ${Date.now()}`,
    targetPath: "/urunler",
    imageUrl: (await admin.upload("/api/admin/gorseller", GECERLI_PNG, "image/png")).data.imageUrl,
    imageAlt: "Alt",
    imageRights: "Kendi tasarımımız"
  });
  const marka = (await admin.post("/api/admin/brands", { name: `Yetki marka ${Date.now()}` })).data;

  const magaza = new Client(app.base);
  assert.ok((await magaza.signIn("teknoloji@donanex.test", DEMO_PASSWORD)).ok);
  const musteri = new Client(app.base);
  assert.ok((await musteri.signIn("musteri@donanex.test", DEMO_PASSWORD)).ok);

  for (const kisi of [magaza, musteri]) {
    assert.equal((await kisi.get("/api/admin/banners")).status, 403);
    assert.equal((await kisi.get("/api/admin/brands")).status, 403);
    assert.equal((await kisi.post("/api/admin/banners", { title: "x" })).status, 403);
    assert.equal((await kisi.put(`/api/admin/banners/${taslak.data.id}`, { version: 1 })).status, 403);
    assert.equal((await kisi.post(`/api/admin/banners/${taslak.data.id}/status`, { version: 1, status: "published" })).status, 403);
    assert.equal((await kisi.post("/api/admin/brands", { name: "Sahte" })).status, 403);
    assert.equal((await kisi.put(`/api/admin/brands/${marka.id}`, { version: 1, name: "Ele geçirildi" })).status, 403);
    assert.equal((await kisi.upload("/api/admin/gorseller", GECERLI_PNG, "image/png")).status, 403);
  }
  assert.equal((await anon.get("/api/admin/banners")).status, 401);
  assert.equal((await anon.post("/api/admin/banners", { title: "x" })).status, 401);

  // Reddedilen isteklerden sonra kayıtlar değişmedi.
  assert.equal((await admin.get(`/api/admin/banners/${taslak.data.id}`)).data.status, "draft");
  assert.equal((await anon.get(`/api/brands/${marka.slug}`)).data.name, marka.name);
});

/* ======================================================= iyzico pazaryeri */

test("iyzico pazaryeri: mağaza ödeme hesabı (IBAN/TCKN saklanmaz), hesabı olmayan mağaza tahsil edilmez, kalem mağaza payıyla bölünür, iade süresi dolunca hakediş onaylanır", opts, async () => {
  const sahte = await startFakeIyzico();
  const iyzico = await startIyzicoApp(app, { baseUrl: sahte.base, apiKey: FAKE_API_KEY, secretKey: FAKE_SECRET_KEY }, { marketplace: true });
  try {
    const IBAN = "TR330006100519786457841326";
    const TCKN = "10000000146";
    const { storeId, urun } = await denemeUrunu("150.00", 30);
    const magazaci = new Client(iyzico.base);
    assert.ok((await magazaci.signIn("teknoloji@donanex.test", DEMO_PASSWORD)).ok);
    const musteri = new Client(iyzico.base);
    assert.ok((await musteri.signIn("musteri@donanex.test", DEMO_PASSWORD)).ok);

    const siparisAc = async () => {
      await musteri.delete("/api/cart");
      await musteri.post("/api/cart/items", { productId: urun.id, quantity: 2 });
      const s = await musteri.post("/api/orders", checkout({ contact: { email: "musteri@donanex.test", fullName: "Ayşe Yılmaz", phone: "0555 123 45 67" } }));
      assert.equal(s.status, 201, JSON.stringify(s.data));
      return s.data as Row;
    };
    const ode = async (orderId: string) => {
      const f = await musteri.post(`/api/orders/${orderId}/checkout-form`, {});
      assert.equal(f.status, 200, JSON.stringify(f.data));
      const { token, istek } = sahte.son();
      const d = await musteri.request("POST", "/api/payments/iyzico/callback", `token=${token}`, { "Content-Type": "application/x-www-form-urlencoded" });
      assert.match(d.headers.get("location") ?? "", /sonuc=odendi$/);
      return istek;
    };
    const teslimEt = async (orderNumber: string, gunOnce: number) => {
      const yol = `/api/stores/${storeId}/orders/${orderNumber}`;
      for (const status of ["preparing", "shipped", "delivered"]) await magazaci.patch(`${yol}/status`, { status });
      const paketId = (await magazaci.get(yol)).data.packageId as string;
      await app.pool.query(`UPDATE order_packages SET delivered_at = NOW() - make_interval(days => $2) WHERE id = $1`, [paketId, gunOnce]);
      return paketId;
    };
    const kalem = async (orderId: string) =>
      (await app.pool.query(
        `SELECT pi.provider_transaction_id AS tx, pi.sub_merchant_key AS key, pi.sub_merchant_price_cents::int AS pay,
                pi.approval_status AS durum, pi.approval_attempts AS deneme
         FROM payment_items pi JOIN payments p ON p.id = pi.payment_id WHERE p.order_id = $1`,
        [orderId]
      )).rows[0] as Row;
    const onayla = () => iyzico.commands.execute<Row>(new ApprovePayoutsCommand({ limit: 50 }));

    /* --- 1) Hesabı olmayan mağaza: ödeme açılmaz --- */
    const s1 = await siparisAc();
    const hazirDegil = await musteri.post(`/api/orders/${s1.orderId}/checkout-form`, {});
    assert.equal(hazirDegil.status, 409);
    assert.match(hazirDegil.data.message, /ödeme almaya hazır değil/);

    /* --- 2) Ödeme hesabı kaydı --- */
    const hesap = {
      subMerchantType: "PERSONAL",
      email: "teknoloji@donanex.test",
      gsmNumber: "0555 765 43 21",
      address: "Kızılay, Ankara",
      iban: "TR33 0006 1005 1978 6457 8413 26",
      contactName: "Mehmet",
      contactSurname: "Demir",
      identityNumber: TCKN
    };
    const benzetimde = new Client(app.base);
    assert.ok((await benzetimde.signIn("teknoloji@donanex.test", DEMO_PASSWORD)).ok);
    assert.equal((await benzetimde.post(`/api/stores/${storeId}/payout-account`, hesap)).status, 409, "benzetim modunda kayıt yok");
    assert.equal((await musteri.post(`/api/stores/${storeId}/payout-account`, hesap)).status, 403, "mağaza sahibi olmayan");
    assert.equal((await magazaci.post(`/api/stores/${storeId}/payout-account`, { ...hesap, iban: "TR340006100519786457841326" })).status, 400);
    assert.equal(sahte.altUyeler.size, 0, "geçersiz bilgi sağlayıcıya gitmez");

    const kayit = await magazaci.post(`/api/stores/${storeId}/payout-account`, hesap);
    assert.equal(kayit.status, 201, JSON.stringify(kayit.data));
    assert.deepEqual([kayit.data.registered, kayit.data.ibanLast4], [true, "1326"]);
    const [[anahtar, giden]] = [...sahte.altUyeler.entries()];
    assert.deepEqual([giden.iban, giden.identityNumber, giden.subMerchantExternalId], [IBAN, TCKN, storeId]);
    const satir = (await app.pool.query("SELECT to_jsonb(s)::text AS j, iyzico_sub_merchant_key AS k FROM stores s WHERE id = $1", [storeId])).rows[0];
    assert.equal(satir.k, anahtar);
    assert.ok(!satir.j.includes(IBAN) && !satir.j.includes(TCKN), "IBAN ve TCKN Donanex'te saklanmaz");
    const denetim = (await app.pool.query("SELECT COALESCE(string_agg(metadata::text, ''), '') AS m FROM audit_log WHERE action = 'store.sub_merchant_registered'")).rows[0].m;
    assert.ok(!denetim.includes(IBAN) && !denetim.includes(TCKN));
    assert.equal((await magazaci.post(`/api/stores/${storeId}/payout-account`, hesap)).status, 409, "ikinci kayıt yok");
    assert.equal(sahte.altUyeler.size, 1);
    const panel = (await magazaci.get(`/api/stores/${storeId}`)).data;
    assert.deepEqual([panel.payoutAccountRegistered, panel.payoutIbanLast4, panel.payoutAccountType], [true, "1326", "PERSONAL"]);
    assert.ok(!JSON.stringify(panel).includes(anahtar), "sağlayıcı anahtarı panele verilmez");

    /* --- 3) Bölünmüş ödeme: kalem başına mağaza payı = tutar − komisyon --- */
    const istek = await ode(s1.orderId);
    const bps = Number((await app.pool.query("SELECT commission_bps FROM order_packages WHERE order_id = $1", [s1.orderId])).rows[0].commission_bps);
    assert.equal(bps, 1000, "komisyon %10 sipariş anında yazıldı");
    assert.equal(istek.basketItems[0].subMerchantKey, anahtar);
    assert.deepEqual([istek.basketItems[0].price, istek.basketItems[0].subMerchantPrice], ["300.00", "270.00"]);
    const k1 = await kalem(s1.orderId);
    assert.deepEqual([k1.key, k1.pay, k1.durum], [anahtar, 27000, null]);

    /* --- 4) Hakediş: teslim + 14 gün dolmadan onay yok; sonra bir kez onay --- */
    assert.equal((await onayla()).approved, 0, "teslim edilmedi");
    const paket1 = await teslimEt(s1.orderNumber, 13);
    assert.equal((await onayla()).approved, 0, "iade süresi dolmadı");
    await app.pool.query("UPDATE order_packages SET delivered_at = NOW() - INTERVAL '15 days' WHERE id = $1", [paket1]);
    assert.equal((await onayla()).approved, 1);
    assert.deepEqual(sahte.onaylar, [k1.tx]);
    assert.equal((await kalem(s1.orderId)).durum, "approved");
    assert.equal((await onayla()).approved, 0, "ikinci onay yok");
    assert.equal(sahte.onaylar.length, 1);
    const detay = (await magazaci.get(`/api/stores/${storeId}/orders/${s1.orderNumber}`)).data;
    assert.equal(detay.payoutStatus, "approved");

    /* --- 5) Sağlayıcı reddi: yeniden denenir, deneme sınırında durur --- */
    const s2 = await siparisAc();
    await ode(s2.orderId);
    await teslimEt(s2.orderNumber, 15);
    sahte.onaylariReddet(true);
    assert.equal((await onayla()).failed, 1);
    assert.deepEqual([(await kalem(s2.orderId)).durum, (await kalem(s2.orderId)).deneme], ["failed", 1]);
    assert.equal((await magazaci.get(`/api/stores/${storeId}/orders/${s2.orderNumber}`)).data.payoutStatus, "failed");
    await app.pool.query(
      "UPDATE payment_items SET approval_attempts = 5 WHERE provider_transaction_id = $1",
      [(await kalem(s2.orderId)).tx]
    );
    sahte.onaylariReddet(false);
    assert.deepEqual(await onayla(), { approved: 0, failed: 0 }, "deneme sınırı aşıldı: otomatik denenmez");
    await app.pool.query("UPDATE payment_items SET approval_attempts = 1 WHERE provider_transaction_id = $1", [(await kalem(s2.orderId)).tx]);
    assert.equal((await onayla()).approved, 1);

    /* --- 6) Açık iade talebi hakedişi bekletir --- */
    const s3 = await siparisAc();
    await ode(s3.orderId);
    const paket3 = await teslimEt(s3.orderNumber, 1);
    const talep = await musteri.post("/api/me/returns", { packageId: paket3, reason: "changed_mind", items: [{ productId: urun.id, quantity: 1 }] });
    assert.equal(talep.status, 201, JSON.stringify(talep.data));
    await app.pool.query("UPDATE order_packages SET delivered_at = NOW() - INTERVAL '15 days' WHERE id = $1", [paket3]);
    assert.equal((await onayla()).approved, 0, "açık iade talebi var");
    assert.equal((await kalem(s3.orderId)).durum, null);
  } finally {
    await iyzico.stop();
    await sahte.stop();
  }
});

test("içerik: kategori kodsuz eklenir, düzenlenir, gizlenir; döngü ve kullanımdaki kategori silinmez", opts, async () => {
  const admin = await adminGirisi();
  const gorsel = (await admin.upload("/api/admin/gorseller", GECERLI_PNG, "image/png")).data.imageUrl;
  const ek = Date.now();

  const ust = await admin.post("/api/admin/categories", {
    name: `Ağ ${ek}`,
    description: "Ağ donanımı",
    imageUrl: gorsel,
    position: 5,
    seoTitle: "Ağ ürünleri",
    seoDescription: "Modem ve yönlendirici"
  });
  assert.equal(ust.status, 201, JSON.stringify(ust.data));
  assert.equal(ust.data.imageUrl, gorsel);
  assert.equal((await admin.post("/api/admin/categories", { name: `Ağ ${ek}` })).status, 409, "aynı kısa ad ikinci kez açılamaz");
  assert.equal((await admin.post("/api/admin/categories", { name: `Kötü ${ek}`, imageUrl: "https://ornek.com/a.png" })).status, 400);

  const alt = await admin.post("/api/admin/categories", { name: `Router ${ek}`, parentId: ust.data.id });
  assert.equal(alt.status, 201, JSON.stringify(alt.data));

  // Vitrinde görünür: panel görseli ürün fotoğrafının yerine geçer; açıklama ve SEO alanları gelir.
  const vitrin = (await anon.get("/api/categories")).data.items.find((k: Row) => k.id === ust.data.id);
  assert.equal(vitrin.imageUrl, gorsel);
  assert.equal(vitrin.description, "Ağ donanımı");
  assert.equal(vitrin.seoTitle, "Ağ ürünleri");

  // Düzenleme: sürüm artar, eski sürümle ikinci düzenleme ezmez.
  const guncel = await admin.put(`/api/admin/categories/${ust.data.id}`, {
    version: ust.data.version, name: `Ağ ${ek}`, description: "Güncel", imageUrl: gorsel, position: 1
  });
  assert.equal(guncel.status, 200, JSON.stringify(guncel.data));
  assert.equal(guncel.data.version, ust.data.version + 1);
  assert.equal(guncel.data.slug, ust.data.slug, "kısa ad sabit: adresler kırılmaz");
  assert.equal((await admin.put(`/api/admin/categories/${ust.data.id}`, { version: ust.data.version, name: "Ezici" })).status, 409);

  // Döngü: kendisi ya da kendi alt dalı üst kategori olamaz.
  assert.equal((await admin.put(`/api/admin/categories/${ust.data.id}`, { version: guncel.data.version, name: `Ağ ${ek}`, parentId: ust.data.id })).status, 400);
  assert.equal((await admin.put(`/api/admin/categories/${ust.data.id}`, { version: guncel.data.version, name: `Ağ ${ek}`, parentId: alt.data.id })).status, 400);

  // Silme: alt kategorisi olan silinmez; ürünü olan silinmez; boş olan silinir.
  assert.equal((await admin.delete(`/api/admin/categories/${ust.data.id}`)).status, 409);
  const urunlu = (await anon.get("/api/categories")).data.items.find((k: Row) => k.productCount > 0);
  const urunluYonetim = (await admin.get("/api/admin/categories")).data.items.find((k: Row) => k.id === urunlu.id);
  assert.ok(urunluYonetim.productCount > 0);
  const reddedilen = await admin.delete(`/api/admin/categories/${urunlu.id}`);
  assert.equal(reddedilen.status, 409);
  assert.match(reddedilen.data.message, /ürün var/);
  assert.ok((await anon.get("/api/categories")).data.items.some((k: Row) => k.id === urunlu.id), "reddedilen silme kaydı değiştirmedi");

  // Gizleme: vitrinden kalkar, yönetimde durur, geri açılır.
  const gizle = await admin.put(`/api/admin/categories/${alt.data.id}`, { version: alt.data.version, name: `Router ${ek}`, parentId: ust.data.id, status: "hidden" });
  assert.equal(gizle.status, 200);
  assert.equal((await anon.get("/api/categories")).data.items.some((k: Row) => k.id === alt.data.id), false);
  assert.ok((await admin.get("/api/admin/categories")).data.items.some((k: Row) => k.id === alt.data.id && k.status === "hidden"));

  assert.equal((await admin.delete(`/api/admin/categories/${alt.data.id}`)).status, 200);
  assert.equal((await admin.delete(`/api/admin/categories/${ust.data.id}`)).status, 200);
  assert.equal((await admin.delete(`/api/admin/categories/${ust.data.id}`)).status, 404);
});

test("içerik: mağaza, müşteri ve oturumsuz kullanıcı kategori yönetemez", opts, async () => {
  const admin = await adminGirisi();
  const kat = (await admin.post("/api/admin/categories", { name: `Yetki kategori ${Date.now()}` })).data;
  const magaza = new Client(app.base);
  const magazaGiris = await magaza.signIn("teknoloji@donanex.test", DEMO_PASSWORD);
  assert.ok(magazaGiris.ok, JSON.stringify(magazaGiris));
  const musteri = new Client(app.base);
  const musteriGiris = await musteri.signIn("musteri@donanex.test", DEMO_PASSWORD);
  assert.ok(musteriGiris.ok, JSON.stringify(musteriGiris));
  for (const kisi of [magaza, musteri]) {
    assert.equal((await kisi.get("/api/admin/categories")).status, 403);
    assert.equal((await kisi.put(`/api/admin/categories/${kat.id}`, { version: 1, name: "Ele geçirildi" })).status, 403);
    assert.equal((await kisi.delete(`/api/admin/categories/${kat.id}`)).status, 403);
    assert.equal((await kisi.post("/api/admin/categories", { name: "Sahte" })).status, 403);
  }
  assert.equal((await anon.delete(`/api/admin/categories/${kat.id}`)).status, 401);
  assert.equal((await anon.get("/api/admin/categories")).status, 401);
  assert.equal((await admin.get("/api/admin/categories")).data.items.find((k: Row) => k.id === kat.id).name, kat.name);
  await admin.delete(`/api/admin/categories/${kat.id}`);
});

test("içerik: bilgi sayfası panelden yazılır, yayınlanır, geçmişi tutulur; sürüm çakışması ve bilinmeyen adres reddedilir", opts, async () => {
  const admin = await adminGirisi();
  const liste = (await admin.get("/api/admin/pages")).data.items as Row[];
  assert.equal(liste.filter((p) => !p.custom).length, 9);
  assert.ok(liste.every((p) => p.slug && p.path));

  // Yayında kayıt yokken vitrin 404 verir (istemci koddaki metne döner).
  assert.equal((await anon.get("/api/pages/garanti")).status, 404);
  assert.equal((await anon.get("/api/pages/Kural_Disi")).status, 400);
  assert.equal((await admin.put("/api/admin/pages/Kural_Disi", { title: "X", body: "Y" })).status, 400);

  // İlk kayıt taslak: vitrinde hâlâ görünmez.
  const taslak = await admin.put("/api/admin/pages/garanti", { title: "Garanti", description: "Kısa", body: "Birinci.\n\n- madde" });
  assert.equal(taslak.status, 200, JSON.stringify(taslak.data));
  assert.equal(taslak.data.version, 1);
  assert.equal(taslak.data.status, "draft");
  assert.equal((await anon.get("/api/pages/garanti")).status, 404);

  // Yayına al: sürüm artar, vitrinde yönetim alanları olmadan görünür.
  const yayin = await admin.put("/api/admin/pages/garanti", { version: 1, title: "Garanti", description: "Kısa", body: "İkinci.", status: "published" });
  assert.equal(yayin.status, 200, JSON.stringify(yayin.data));
  assert.equal(yayin.data.version, 2);
  const vitrin = await anon.get("/api/pages/garanti");
  assert.equal(vitrin.status, 200);
  assert.equal(vitrin.data.body, "İkinci.");
  assert.equal(vitrin.data.version, undefined);

  // Eski sürümle yazmak ezmez; kayıtsız sayfaya sürümle yazılamaz.
  assert.equal((await admin.put("/api/admin/pages/garanti", { version: 1, title: "Ezici", body: "x" })).status, 409);
  assert.equal((await admin.put("/api/admin/pages/kvkk", { version: 3, title: "T", body: "x" })).status, 409);
  assert.equal((await admin.put("/api/admin/pages/garanti", { version: 2, title: "T", body: "" })).status, 400);

  // Taslağa çekilince vitrin hemen düşer (önbellek temizlenir); geçmişte iki sürüm + yeni sürüm var.
  const geri = await admin.put("/api/admin/pages/garanti", { version: 2, title: "Garanti", body: "İkinci.", status: "draft" });
  assert.equal(geri.status, 200);
  assert.equal((await anon.get("/api/pages/garanti")).status, 404);
  const detay = (await admin.get("/api/admin/pages/garanti")).data;
  assert.deepEqual(detay.revisions.map((r: Row) => r.version), [3, 2, 1]);
  assert.equal(detay.page.status, "draft");
});

test("içerik: panelden ek sayfa açılır; yayınlanınca vitrinde, listede ve site haritasında görünür, taslakta görünmez", opts, async () => {
  const admin = await adminGirisi();
  const slug = `ek-${Date.now()}`;
  // Kayıt yokken vitrin 404; yönetim boş form döner.
  assert.equal((await anon.get(`/api/pages/${slug}`)).status, 404);
  assert.equal((await admin.get(`/api/admin/pages/${slug}`)).data.page.version, 0);

  const taslak = await admin.put(`/api/admin/pages/${slug}`, { title: "Kargo bilgisi", description: "Gönderim süreleri", body: "## Süre\n\nİki iş günü." });
  assert.equal(taslak.status, 200, JSON.stringify(taslak.data));
  const adminListe = (await admin.get("/api/admin/pages")).data.items as Row[];
  const satir = adminListe.find((p) => p.slug === slug)!;
  assert.equal(satir.custom, true);
  assert.equal(satir.path, `/sayfa/${slug}`);
  assert.equal((await anon.get(`/api/pages/${slug}`)).status, 404, "taslak vitrinde yok");
  assert.ok(!((await anon.get("/api/pages")).data.items as Row[]).some((p) => p.slug === slug));

  const yayin = await admin.put(`/api/admin/pages/${slug}`, { version: 1, title: "Kargo bilgisi", body: "İki iş günü.", status: "published" });
  assert.equal(yayin.status, 200, JSON.stringify(yayin.data));
  assert.equal((await anon.get(`/api/pages/${slug}`)).data.title, "Kargo bilgisi");
  const vitrinListe = (await anon.get("/api/pages")).data.items as Row[];
  const vitrinde = vitrinListe.find((p) => p.slug === slug)!;
  assert.equal(vitrinde.path, `/sayfa/${slug}`);
  assert.equal(vitrinde.version, undefined, "yönetim alanı vitrine çıkmaz");
  assert.ok(!vitrinListe.some((p) => p.slug === "garanti"), "sabit sayfalar bu listede yok");
  const harita = await (await fetch(`${app.base}/sitemap.xml`)).text();
  assert.ok(harita.includes(`/sayfa/${slug}</loc>`), "site haritasında");

  // Taslağa alınca her yerden düşer.
  assert.equal((await admin.put(`/api/admin/pages/${slug}`, { version: 2, title: "Kargo bilgisi", body: "x", status: "draft" })).status, 200);
  assert.equal((await anon.get(`/api/pages/${slug}`)).status, 404);
  assert.ok(!((await anon.get("/api/pages")).data.items as Row[]).some((p) => p.slug === slug));
});

test("içerik: mağaza, müşteri ve oturumsuz kullanıcı bilgi sayfasını yönetemez", opts, async () => {
  const magaza = new Client(app.base);
  assert.ok((await magaza.signIn("teknoloji@donanex.test", DEMO_PASSWORD)).ok);
  const musteri = new Client(app.base);
  assert.ok((await musteri.signIn("musteri@donanex.test", DEMO_PASSWORD)).ok);
  for (const kisi of [magaza, musteri]) {
    assert.equal((await kisi.get("/api/admin/pages")).status, 403);
    assert.equal((await kisi.put("/api/admin/pages/sss", { title: "T", body: "x" })).status, 403);
  }
  assert.equal((await anon.put("/api/admin/pages/sss", { title: "T", body: "x" })).status, 401);
});

test("içerik editörü taslak hazırlar; yayınlayamaz, yayındakini değiştiremez, bakım modunu açamaz", opts, async () => {
  const admin = new Client(app.base);
  await admin.signIn(ADMIN_EMAIL, ADMIN_PASSWORD);
  const email = `editor${Date.now()}@example.com`;
  const editor = new Client(app.base);
  await editor.post("/api/auth/register", { fullName: "İçerik Editörü", email, password: "EditorTest2026" });
  const id = (await admin.get(`/api/admin/users?q=${encodeURIComponent(email)}`)).data.items[0].id;
  assert.equal((await admin.post(`/api/admin/users/${id}/roles`, { roleCode: "CONTENT_EDITOR" })).status, 200);
  await editor.signIn(email, "EditorTest2026");

  const yol = `/api/admin/pages/editor-${Date.now()}`;
  const govde = { title: "Editör sayfası", description: "Deneme", body: "Metin." };
  assert.equal((await editor.put(yol, { ...govde, status: "published" })).status, 403);
  assert.equal((await editor.put(yol, { ...govde, status: "draft" })).status, 200, "taslak yazabilir");
  assert.equal((await admin.put(yol, { ...govde, version: 1, status: "published" })).status, 200);
  assert.equal((await editor.put(yol, { ...govde, version: 2, status: "draft" })).status, 403, "yayından kaldıramaz");
  assert.equal((await admin.put(yol, { ...govde, version: 2, status: "draft" })).status, 200);

  for (const status of ["draft", "published"]) {
    assert.equal((await editor.put("/api/admin/site-settings/maintenance", { status, data: { message: "Bakım." } })).status, 403);
  }
});

/* ================================================= yorum moderasyonu ve mağaza yanıtı */

const YORUM_GOVDE = { rating: 5, body: "Çok memnun kaldım, tavsiye ederim." };

async function moderasyonSahnesi() {
  const deneme = await denemeUrunu("100.00", 10);
  const a = await teslimliMusteri(deneme, "Yorum Bir");
  const b = await teslimliMusteri(deneme, "Yorum Iki");
  const yol = `/api/urunler/${deneme.urun.id}/yorumlar`;
  const ya = await a.musteri.post(yol, { rating: 1, body: "Hiç memnun kalmadım, kötü." });
  const yb = await b.musteri.post(yol, YORUM_GOVDE);
  assert.equal(ya.status, 201, JSON.stringify(ya.data));
  assert.equal(yb.status, 201);
  const admin = new Client(app.base);
  assert.ok((await admin.signIn(ADMIN_EMAIL, ADMIN_PASSWORD)).ok);
  const ozet = async () => (await anon.get(yol)).data as { summary: { count: number; average: number }; items: Row[] };
  return { deneme, a, b, yol, reviewA: ya.data.id as string, reviewB: yb.data.id as string, admin, ozet };
}

test("moderasyon: yetkisiz 403/401, gerekçe zorunlu, gizli yorum listede ve ortalamada yok, geçersiz geçiş 409", opts, async () => {
  const s = await moderasyonSahnesi();
  const once = await s.ozet();
  assert.equal(once.summary.count, 2);
  assert.equal(once.summary.average, 3);

  const yol = `/api/admin/reviews/${s.reviewA}/moderate`;
  assert.equal((await anon.post(yol, { action: "hide", reason: "spam" })).status, 401);
  assert.equal((await s.a.musteri.post(yol, { action: "hide", reason: "spam" })).status, 403);
  assert.equal((await s.deneme.magazaci.post(yol, { action: "hide", reason: "spam" })).status, 403, "mağaza yorumu gizleyemez");
  assert.equal((await s.a.musteri.get("/api/admin/reviews")).status, 403);

  assert.equal((await s.admin.post(yol, { action: "hide" })).status, 400, "gerekçe zorunlu");
  assert.equal((await s.admin.post(yol, { action: "hide", reason: "low_rating" })).status, 400, "düşük puan gerekçe olamaz");
  assert.equal((await s.admin.post(yol, { action: "sil", reason: "spam" })).status, 400);
  assert.equal((await s.ozet()).summary.count, 2, "reddedilen istekler yorumu etkilemez");

  const gizle = await s.admin.post(yol, { action: "hide", reason: "personal_data" });
  assert.equal(gizle.status, 200, JSON.stringify(gizle.data));
  assert.equal(gizle.data.status, "hidden");
  const sonra = await s.ozet();
  assert.equal(sonra.summary.count, 1, "gizli yorum sayıdan çıkar");
  assert.equal(sonra.summary.average, 5, "gizli yorum ortalamadan çıkar");
  assert.ok(!sonra.items.some((y) => y.id === s.reviewA), "gizli yorum herkese açık listede yok");

  // Gizliden doğrudan reddedilemez; yayına alınır, sonra reddedilir; reddedilen son durumdur.
  assert.equal((await s.admin.post(yol, { action: "reject", reason: "spam" })).status, 409);
  assert.equal((await s.admin.post(yol, { action: "publish" })).status, 200);
  assert.equal((await s.ozet()).summary.count, 2);
  assert.equal((await s.admin.post(yol, { action: "reject", reason: "abuse" })).status, 200);
  assert.equal((await s.admin.post(yol, { action: "publish" })).status, 409, "reddedilen yorum geri açılmaz");
  assert.equal((await s.ozet()).summary.count, 1);

  const liste = await s.admin.get(`/api/admin/reviews?status=rejected&productId=${s.deneme.urun.id}`);
  assert.equal(liste.status, 200);
  assert.equal(liste.data.items.length, 1);
  assert.equal(liste.data.items[0].moderationReason, "abuse");
  assert.equal((await s.admin.get("/api/admin/reviews?status=bozuk")).status, 400);
});

test("yorum raporu: giriş ister, çift rapor 409, kendi yorumu raporlanmaz, rapor yorumu kuyruğa alır", opts, async () => {
  const s = await moderasyonSahnesi();
  const yol = `/api/urunler/${s.deneme.urun.id}/yorumlar/${s.reviewA}/rapor`;
  assert.equal((await anon.post(yol, { reason: "spam" })).status, 401);
  assert.equal((await s.a.musteri.post(yol, { reason: "spam" })).status, 400, "kendi yorumunu raporlayamaz");
  assert.equal((await s.b.musteri.post(yol, { reason: "kotu_puan" })).status, 400, "tanımsız gerekçe");

  assert.equal((await s.b.musteri.post(yol, { reason: "abuse" })).status, 201);
  assert.equal((await s.b.musteri.post(yol, { reason: "abuse" })).status, 409, "çift rapor");

  const kuyruk = await s.admin.get(`/api/admin/reviews?status=reported&productId=${s.deneme.urun.id}`);
  assert.equal(kuyruk.data.items.length, 1);
  assert.equal(kuyruk.data.items[0].reportCount, 1);
  assert.equal((await s.ozet()).summary.count, 1, "raporlanan yorum inceleme bitene dek listede değil");

  // Başka müşteri aynı yoruma ikinci rapor verebilir; sayı artar, durum aynı kalır.
  const c = await teslimliMusteri(s.deneme, "Yorum Uc");
  assert.equal((await c.musteri.post(yol, { reason: "spam" })).status, 201);
  const ikinci = await s.admin.get(`/api/admin/reviews?status=reported&productId=${s.deneme.urun.id}`);
  assert.equal(ikinci.data.items[0].reportCount, 2);

  // Yönetici raporu reddedip yorumu geri açar.
  assert.equal((await s.admin.post(`/api/admin/reviews/${s.reviewA}/moderate`, { action: "publish" })).status, 200);
  assert.equal((await s.ozet()).summary.count, 2);
  // Gizli yorum raporlanamaz (kullanıcıya görünmez).
  await s.admin.post(`/api/admin/reviews/${s.reviewB}/moderate`, { action: "hide", reason: "policy" });
  assert.equal((await c.musteri.post(`/api/urunler/${s.deneme.urun.id}/yorumlar/${s.reviewB}/rapor`, { reason: "spam" })).status, 404);
});

test("mağaza yanıtı: yalnız kendi ürününe, ayrı etiketli alan; puanı değiştirmez, silemez; başka mağaza ve müşteri 403/404", opts, async () => {
  const s = await moderasyonSahnesi();
  const yanitYolu = `/api/stores/${s.deneme.storeId}/reviews/${s.reviewA}/reply`;

  const once = await s.ozet();
  assert.equal((await s.a.musteri.post(yanitYolu, { body: "Teşekkürler." })).status, 403, "müşteri mağaza adına yanıtlayamaz");
  assert.equal((await anon.post(yanitYolu, { body: "Teşekkürler." })).status, 401);
  assert.equal((await s.deneme.magazaci.post(yanitYolu, { body: " " })).status, 400);

  // Başka mağazanın sahibi: kendi mağazası yolunda 404 (yorum onun ürününün değil), rakibin yolunda 403.
  const rakip = new Client(app.base);
  assert.ok((await rakip.signIn("oyuncu@donanex.test", DEMO_PASSWORD)).ok);
  const rakipStore = (await rakip.get("/api/me")).data.stores[0].id as string;
  assert.notEqual(rakipStore, s.deneme.storeId);
  assert.equal((await rakip.post(yanitYolu, { body: "Rakip yanıtı." })).status, 403);
  assert.equal((await rakip.post(`/api/stores/${rakipStore}/reviews/${s.reviewA}/reply`, { body: "Rakip yanıtı." })).status, 404);
  assert.equal((await rakip.get(`/api/stores/${s.deneme.storeId}/reviews`)).status, 403);

  const yanit = await s.deneme.magazaci.post(yanitYolu, { body: "Geri bildiriminiz için teşekkürler, size ulaşacağız." });
  assert.equal(yanit.status, 201, JSON.stringify(yanit.data));
  assert.equal(yanit.data.label, "Mağaza yanıtı");

  const sonra = await s.ozet();
  const y = sonra.items.find((i) => i.id === s.reviewA)!;
  assert.equal(y.rating, 1, "yanıt puanı değiştirmez");
  assert.equal(y.body, "Hiç memnun kalmadım, kötü.", "müşteri metni değişmez");
  assert.equal(y.verifiedPurchase, true);
  assert.equal(y.storeReply.label, "Mağaza yanıtı");
  assert.match(y.storeReply.body, /size ulaşacağız/);
  assert.deepEqual(sonra.summary, once.summary, "yanıt ortalamayı ve sayıyı etkilemez");

  // Yorum başına tek yanıt: ikinci gönderim günceller.
  assert.equal((await s.deneme.magazaci.post(yanitYolu, { body: "Güncel yanıt metni." })).status, 201);
  assert.equal((await s.ozet()).items.find((i) => i.id === s.reviewA)!.storeReply.body, "Güncel yanıt metni.");

  // Mağaza paneli kendi ürününün yorumlarını görür; silme ucu yok.
  const panel = await s.deneme.magazaci.get(`/api/stores/${s.deneme.storeId}/reviews?replied=false`);
  assert.equal(panel.status, 200);
  assert.ok(panel.data.items.some((i: Row) => i.id === s.reviewB && !i.storeReply));
  assert.ok(!panel.data.items.some((i: Row) => i.id === s.reviewA), "yanıtlanan, 'yanıtsız' süzgecinde yok");
  assert.ok([404, 405].includes((await s.deneme.magazaci.delete(`/api/stores/${s.deneme.storeId}/reviews/${s.reviewA}`)).status));

  // Yayında olmayan yoruma yanıt verilmez.
  await s.admin.post(`/api/admin/reviews/${s.reviewB}/moderate`, { action: "hide", reason: "spam" });
  assert.equal(
    (await s.deneme.magazaci.post(`/api/stores/${s.deneme.storeId}/reviews/${s.reviewB}/reply`, { body: "Yanıt." })).status,
    404
  );
});

test("ürün soru-cevap yorumdan ayrı: soru satın alma ister değil, puana girmez, yanıt mağaza adıyla görünür", opts, async () => {
  const deneme = await denemeUrunu("100.00", 10);
  const soran = new Client(app.base);
  const email = `soru${Date.now()}${Math.round(Math.random() * 1e6)}@example.com`;
  assert.equal((await soran.post("/api/auth/register", { fullName: "Soru Deneme", email, password: "YorumTest2026" })).status, 201);
  assert.ok((await soran.signIn(email, "YorumTest2026")).ok);

  const once = (await anon.get(`/api/urunler/${deneme.urun.id}/yorumlar`)).data;
  const soru = await soran.post(`/api/urunler/${deneme.urun.id}/sorular`, { body: "Bu ürün garantili mi?" });
  assert.equal(soru.status, 201, "satın almadan soru sorulabilir");
  const sonra = (await anon.get(`/api/urunler/${deneme.urun.id}/yorumlar`)).data;
  assert.deepEqual(sonra.summary, once.summary, "soru puana ve yorum sayısına girmez");

  const yanit = await deneme.magazaci.post(`/api/urunler/${deneme.urun.id}/sorular/${soru.data.id}/yanit`, { body: "Evet, 2 yıl garantili." });
  assert.equal(yanit.status, 201);
  const liste = (await anon.get(`/api/urunler/${deneme.urun.id}/sorular`)).data.items as Row[];
  assert.equal(liste[0].answers[0].authorName, yanit.data.authorName);
  assert.notEqual(liste[0].answers[0].authorName, "Soru Deneme", "yanıt kişi adıyla değil mağaza adıyla görünür");
});

const FOOTER_ORNEK = {
  tagline: "Panelden yazılan tanıtım.",
  contact: { phone: "0850 111 22 33", email: "iletisim@donanex.test", hours: "Her gün 10:00 – 20:00" },
  trust: [{ icon: "kargo", title: "Hızlı iade", text: "14 gün." }],
  groups: [{ title: "Yardım", links: [{ label: "Sıkça sorulanlar", href: "/sss" }, { label: "Takip", href: "/siparis-takip" }] }],
  social: [{ label: "Instagram", url: "https://www.instagram.com/donanex" }]
};

test("bakım modu: yayındayken yazma istekleri 503, gezinme ve yönetim sürer; taslağa çekilince site açılır", opts, async () => {
  const admin = await adminGirisi();
  const sahteUrun = { productId: "00000000-0000-4000-8000-000000000000", quantity: 1 };
  // Kapalıyken sepet ucu bakım yüzünden değil, iş kuralı yüzünden hata verir (503 değil).
  assert.notEqual((await anon.post("/api/cart/items", sahteUrun)).status, 503);

  const taslak = await admin.put("/api/admin/site-settings/maintenance", { data: { message: "Kısa bakım." } });
  assert.equal(taslak.status, 200, JSON.stringify(taslak.data));
  assert.notEqual((await anon.post("/api/cart/items", sahteUrun)).status, 503, "taslak bakımı açmaz");

  const yayin = await admin.put("/api/admin/site-settings/maintenance", { version: 1, status: "published", data: { message: "Kısa bakım." } });
  assert.equal(yayin.status, 200, JSON.stringify(yayin.data));
  const engel = await anon.post("/api/cart/items", sahteUrun);
  assert.equal(engel.status, 503);
  assert.equal(engel.data.error, "maintenance");
  assert.equal(engel.data.message, "Kısa bakım.");
  assert.equal((await anon.post("/api/orders", {})).status, 503);
  // Gezinme ve yönetim sürer; yönetici bakımı kapatabilir.
  assert.equal((await anon.get("/api/site-settings/maintenance")).status, 200);
  assert.equal((await anon.get("/api/products")).status, 200);
  assert.equal((await admin.get("/api/admin/site-settings/maintenance")).status, 200);

  assert.equal((await admin.put("/api/admin/site-settings/maintenance", { version: 2, status: "draft", data: { message: "Kısa bakım." } })).status, 200);
  assert.notEqual((await anon.post("/api/cart/items", sahteUrun)).status, 503, "taslağa çekilince site açılır");
});

test("favoriler: giriş şart, ekleme yinelenebilir, listede kart gelir, başkası göremez, dökümde ve silmede yer alır, arşivlenen görünmez", opts, async () => {
  const urun = await firstProduct();
  const misafir = new Client(app.base);
  assert.equal((await misafir.get("/api/me/favorites")).status, 401);
  assert.equal((await misafir.put(`/api/me/favorites/${urun.id}`, {})).status, 401);

  const musteri = new Client(app.base);
  assert.ok((await musteri.signIn("musteri@donanex.test", DEMO_PASSWORD)).ok);
  assert.equal((await musteri.get("/api/me/favorites")).data.total, 0);
  assert.equal((await musteri.put("/api/me/favorites/gecersiz", {})).status, 400);
  assert.equal((await musteri.put("/api/me/favorites/00000000-0000-4000-8000-000000000000", {})).status, 404);

  const ilk = await musteri.put(`/api/me/favorites/${urun.id}`, {});
  assert.equal(ilk.status, 200, JSON.stringify(ilk.data));
  assert.equal(ilk.data.added, true);
  const tekrar = await musteri.put(`/api/me/favorites/${urun.id}`, {});
  assert.equal(tekrar.status, 200);
  assert.equal(tekrar.data.added, false, "ikinci ekleme hata değil, kayıt tekrarlanmaz");

  const liste = (await musteri.get("/api/me/favorites")).data;
  assert.equal(liste.total, 1);
  assert.equal(liste.items[0].id, urun.id);
  assert.ok(liste.items[0].name && liste.items[0].price && liste.items[0].storeSlug, "vitrin kartı alanları");

  // Başka kullanıcının listesi ayrı.
  const baska = new Client(app.base);
  assert.ok((await baska.signIn("teknoloji@donanex.test", DEMO_PASSWORD)).ok);
  assert.equal((await baska.get("/api/me/favorites")).data.total, 0);

  // Veri dökümünde yer alır.
  const dokum = (await musteri.get("/api/me/data-export")).data;
  assert.ok(dokum.favorites.some((f: Row) => f.productName === urun.name));

  // Çıkarma: yinelenebilir, listeden düşer.
  assert.equal((await musteri.delete(`/api/me/favorites/${urun.id}`)).data.removed, true);
  assert.equal((await musteri.delete(`/api/me/favorites/${urun.id}`)).data.removed, false);
  assert.equal((await musteri.get("/api/me/favorites")).data.total, 0);

  // Satıştan kalkan (arşivlenen) ürün listede görünmez, yeni eklenemez.
  const { urun: deneme, storeId, magazaci } = await denemeUrunu("15.00", 5);
  assert.equal((await musteri.put(`/api/me/favorites/${deneme.id}`, {})).status, 200);
  assert.equal((await magazaci.delete(`/api/stores/${storeId}/products/${deneme.id}`)).status, 200);
  assert.equal((await musteri.get("/api/me/favorites")).data.total, 0, "ürün satıştan kalkınca favori görünmez");
  assert.equal((await musteri.put(`/api/me/favorites/${deneme.id}`, {})).status, 404);
});

test("fiyat geçmişi: oluşturma ve her değişiklik tetikleyiciyle yazılır, aynı fiyat kayıt açmaz, anormal işaretlenir, başka mağaza göremez", opts, async () => {
  const { magazaci, storeId, urun, govde } = await denemeUrunu("100.00", 5);
  const url = `/api/stores/${storeId}/products/${urun.id}/price-history`;
  const ilk = (await magazaci.get(url)).data;
  assert.equal(ilk.total, 1, "oluşturma ilk kayıt");
  assert.equal(ilk.items[0].oldPrice, null);
  assert.equal(ilk.items[0].newPrice.amount, "100.00");

  const guncelle = (price: string) => magazaci.put(`/api/stores/${storeId}/products/${urun.id}`, { ...govde, price });
  assert.equal((await guncelle("100.00")).status, 200);
  assert.equal((await magazaci.get(url)).data.total, 1, "fiyat aynıysa kayıt açılmaz");
  assert.equal((await guncelle("120.00")).status, 200);
  assert.equal((await guncelle("40.00")).status, 200); // %66,7 düşüş: anormal
  const son = (await magazaci.get(url)).data;
  assert.equal(son.total, 3);
  assert.equal(son.items[0].oldPrice.amount, "120.00");
  assert.equal(son.items[0].newPrice.amount, "40.00");
  assert.equal(son.items[0].anomaly, true);
  assert.equal(son.items[1].changePercent, 20);
  assert.equal(son.items[1].anomaly, false);
  assert.equal(son.price.amount, "40.00");
  assert.ok(son.items[0].actorName, "değiştiren kişi yazılır");

  // Başka mağaza ve girişsiz kullanıcı göremez.
  assert.equal((await anon.get(url)).status, 401);
  const baska = new Client(app.base);
  assert.ok((await baska.signIn("musteri@donanex.test", DEMO_PASSWORD)).ok);
  assert.ok([403, 404].includes((await baska.get(url)).status));
});

test("satın alma önerisi ve tedarikçi performansı: kritik stok, son tedarikçi, eşik denetimi, yetki ve mağaza yalıtımı", opts, async () => {
  const a = await denemeUrunu("40.00", 2);
  const b = await denemeUrunu("40.00", 0);
  const { magazaci, storeId } = a;
  const tedarikci = await magazaci.post(`/api/stores/${storeId}/suppliers`, { name: `Öneri Tedarikçi ${Date.now()}` });
  assert.equal(tedarikci.status, 201, JSON.stringify(tedarikci.data));
  const kabul = await magazaci.post(`/api/stores/${storeId}/goods-receipts`, {
    supplierId: tedarikci.data.id,
    items: [{ productId: b.urun.id, quantity: 3, unitCost: "25" }]
  });
  assert.equal(kabul.status, 201, JSON.stringify(kabul.data));

  const oneri = (await magazaci.get(`/api/stores/${storeId}/reorder-suggestions?esik=5`)).data;
  assert.equal(oneri.threshold, 5);
  const satirA = (oneri.items as Row[]).find((x) => x.id === a.urun.id);
  const satirB = (oneri.items as Row[]).find((x) => x.id === b.urun.id);
  assert.ok(satirA && satirB, "stoğu eşikte ya da altında olan ürünler listelenir");
  assert.equal(satirA!.suggestedQuantity, 8);
  assert.equal(satirA!.lastSupplier, null, "hiç kabul görmemiş ürünün tedarikçisi yoktur");
  assert.equal(satirB!.stock, 3);
  assert.equal(satirB!.suggestedQuantity, 7);
  assert.equal(satirB!.lastSupplier, tedarikci.data.name);
  assert.ok(oneri.items.indexOf(satirA) < oneri.items.indexOf(satirB), "stoğu en az olan önce gelir");
  const dar = (await magazaci.get(`/api/stores/${storeId}/reorder-suggestions?esik=2`)).data.items as Row[];
  assert.ok(dar.some((x) => x.id === a.urun.id) && !dar.some((x) => x.id === b.urun.id));

  for (const kotu of ["-1", "1001", "abc", "2.5"]) {
    assert.equal((await magazaci.get(`/api/stores/${storeId}/reorder-suggestions?esik=${kotu}`)).status, 400, kotu);
  }

  const performans = (await magazaci.get(`/api/stores/${storeId}/supplier-performance`)).data.items as Row[];
  const p = performans.find((x) => x.id === tedarikci.data.id);
  assert.ok(p);
  assert.equal(p!.receipts, 1);
  assert.equal(p!.totalQuantity, 3);
  assert.equal(p!.products, 1);
  assert.equal(p!.avgDaysBetweenReceipts, null, "tek kabulde aralık hesaplanmaz");

  // Maliyet içerdiği için müşteri ve başka mağaza göremez, oturumsuz 401.
  const musteri = new Client(app.base);
  assert.ok((await musteri.signIn("musteri@donanex.test", DEMO_PASSWORD)).ok);
  for (const yol of ["reorder-suggestions", "supplier-performance"]) {
    assert.equal((await musteri.get(`/api/stores/${storeId}/${yol}`)).status, 403, yol);
    assert.equal((await anon.get(`/api/stores/${storeId}/${yol}`)).status, 401, yol);
  }
});

test("yalnızca satın alma siparişinde geçen ürün silinmez, arşivlenir; sipariş bozulmaz", opts, async () => {
  const { urun, magazaci, storeId } = await denemeUrunu("40.00", 0);
  const yol = `/api/stores/${storeId}`;
  const ted = await magazaci.post(`${yol}/suppliers`, { name: `Silme Tedarikçi ${Date.now()}` });
  const po = await magazaci.post(`${yol}/purchase-orders`, { supplierId: ted.data.id, items: [{ productId: urun.id, quantity: 2, unitCost: "5" }] });
  assert.equal(po.status, 201, JSON.stringify(po.data));

  const silme = await magazaci.delete(`${yol}/products/${urun.id}`);
  assert.equal(silme.status, 200, JSON.stringify(silme.data));
  assert.equal(silme.data.archived, true);
  assert.equal((await magazaci.get(`${yol}/purchase-orders/${po.data.id}`)).data.items.length, 1);
});

test("pano grafiği Türkiye gününde biter: veritabanı saat dilimi sonucu değiştirmez", opts, async () => {
  // Oturum saat dilimi, içinde bulunulan anda Türkiye'den farklı bir güne denk gelecek şekilde seçilir.
  const saat = Number(new Intl.DateTimeFormat("en-GB", { timeZone: "Europe/Istanbul", hour: "2-digit", hourCycle: "h23" }).format(new Date()));
  const pool = new Pool({ ...app.config.db, max: 1, options: `-c timezone=${saat < 14 ? "Etc/GMT+12" : "Pacific/Kiritimati"}` });
  try {
    const { rows } = await pool.query("SELECT CURRENT_DATE::text AS oturum, (NOW() AT TIME ZONE 'Europe/Istanbul')::date::text AS bugun");
    assert.notEqual(rows[0].oturum, rows[0].bugun, "deneme koşulu kuruldu");
    const seri = (await new PgDashboardReadModel(pool).adminSummary()).last14Days as Row[];
    assert.equal(seri.length, 14);
    assert.equal(seri.at(-1)!.date, rows[0].bugun);
  } finally {
    await pool.end();
  }
});

test("satın alma siparişi: taslak, verildi, kısmi kabul, kalan adet aşılmaz, iptal, kalem kilidi, yetki", opts, async () => {
  const a = await denemeUrunu("40.00", 0);
  const b = await denemeUrunu("40.00", 0);
  const c = await denemeUrunu("40.00", 0);
  const { magazaci, storeId } = a;
  const yol = `/api/stores/${storeId}`;
  const ted = await magazaci.post(`${yol}/suppliers`, { name: `SA Tedarikçi ${Date.now()}` });
  const baska = await magazaci.post(`${yol}/suppliers`, { name: `SA Başka ${Date.now()}` });
  assert.equal(ted.status, 201);
  const kalemler = [{ productId: a.urun.id, quantity: 10, unitCost: "5" }, { productId: b.urun.id, quantity: 4, unitCost: "3.50" }];

  // Doğrulama
  assert.equal((await magazaci.post(`${yol}/purchase-orders`, { supplierId: ted.data.id, items: [] })).status, 400);
  assert.equal((await magazaci.post(`${yol}/purchase-orders`, { supplierId: ted.data.id, items: kalemler, expectedDate: "2020-01-01" })).status, 400);

  const olustur = await magazaci.post(`${yol}/purchase-orders`, { supplierId: ted.data.id, items: kalemler, expectedDate: "2099-01-01" });
  assert.equal(olustur.status, 400, "bir yıldan uzak tarih reddedilir");
  const po = await magazaci.post(`${yol}/purchase-orders`, { supplierId: ted.data.id, items: kalemler });
  assert.equal(po.status, 201, JSON.stringify(po.data));
  assert.match(po.data.reference, /^SA-\d{4}-\d{6}$/);
  assert.equal(po.data.status, "draft");
  assert.equal(po.data.totalCostCents, 10 * 500 + 4 * 350);
  const id = po.data.id as string;

  // Taslak: kabul bağlanamaz; düzenlenir.
  const kabulBody = (urun: string, adet: number, tedarikciId = ted.data.id) => ({ supplierId: tedarikciId, purchaseOrderId: id, items: [{ productId: urun, quantity: adet, unitCost: "5" }] });
  assert.equal((await magazaci.post(`${yol}/goods-receipts`, kabulBody(a.urun.id, 1))).status, 409);
  const guncel = await magazaci.put(`${yol}/purchase-orders/${id}`, { supplierId: ted.data.id, items: [{ productId: a.urun.id, quantity: 6, unitCost: "5" }, kalemler[1]] });
  assert.equal(guncel.status, 200, JSON.stringify(guncel.data));

  // Verildi: düzenlenemez, kalemler veritabanında da kilitli, elle "alındı" yapılamaz.
  assert.equal((await magazaci.post(`${yol}/purchase-orders/${id}/status`, { status: "received" })).status, 400);
  assert.equal((await magazaci.post(`${yol}/purchase-orders/${id}/status`, { status: "ordered" })).status, 200);
  assert.equal((await magazaci.put(`${yol}/purchase-orders/${id}`, { supplierId: ted.data.id, items: kalemler })).status, 409);
  await assert.rejects(app.pool.query("UPDATE purchase_order_items SET quantity = 99 WHERE order_id = $1", [id]), /değiştirilemez/);
  assert.equal((await magazaci.post(`${yol}/purchase-orders/${id}/status`, { status: "ordered" })).status, 400, "tekrar verilemez");

  // Kısmi kabul: stok artar, kalan görünür, sipariş "verildi" kalır.
  const k1 = await magazaci.post(`${yol}/goods-receipts`, kabulBody(a.urun.id, 4));
  assert.equal(k1.status, 201, JSON.stringify(k1.data));
  assert.equal(await a.stokOku(), 4);
  const detay = (await magazaci.get(`${yol}/purchase-orders/${po.data.reference}`)).data;
  assert.equal(detay.status, "ordered");
  const satirA = detay.items.find((x: Row) => x.productId === a.urun.id);
  assert.equal(satirA.received, 4);
  assert.equal(satirA.remaining, 2);
  assert.equal(detay.receipts.length, 1);

  // Kalan aşılamaz; siparişte olmayan ürün ve başka tedarikçi reddedilir; kabul görmüş sipariş iptal edilemez.
  assert.equal((await magazaci.post(`${yol}/goods-receipts`, kabulBody(a.urun.id, 3))).status, 409);
  assert.equal((await magazaci.post(`${yol}/goods-receipts`, kabulBody(c.urun.id, 1))).status, 400);
  assert.equal((await magazaci.post(`${yol}/goods-receipts`, kabulBody(a.urun.id, 1, baska.data.id))).status, 409);
  assert.equal((await magazaci.post(`${yol}/purchase-orders/${id}/status`, { status: "cancelled" })).status, 409);

  // Kalanı kabul edince sipariş kendiliğinden "alındı".
  const k2 = await magazaci.post(`${yol}/goods-receipts`, {
    supplierId: ted.data.id, purchaseOrderId: id,
    items: [{ productId: a.urun.id, quantity: 2, unitCost: "5" }, { productId: b.urun.id, quantity: 4, unitCost: "3.50" }]
  });
  assert.equal(k2.status, 201, JSON.stringify(k2.data));
  assert.equal((await magazaci.get(`${yol}/purchase-orders/${id}`)).data.status, "received");
  assert.equal(await a.stokOku(), 6);
  assert.equal(await b.stokOku(), 4);
  assert.equal((await magazaci.post(`${yol}/goods-receipts`, kabulBody(a.urun.id, 1))).status, 409, "alınmış siparişe kabul bağlanamaz");

  // Tedarikçi performansı: sipariş sayıları ve teslim süresi (beklenen tarih verilmediği için zamanında oranı boş).
  const perf = ((await magazaci.get(`${yol}/supplier-performance`)).data.items as Row[]).find((x) => x.id === ted.data.id)!;
  assert.equal(perf.ordersPlaced, 1);
  assert.equal(perf.ordersReceived, 1);
  assert.ok(perf.avgLeadDays !== null && perf.avgLeadDays >= 0);
  assert.equal(perf.onTimePercent, null);

  // İptal: verilmiş ama kabul görmemiş sipariş iptal edilir, tekrar iptal geçmez.
  const ikinci = await magazaci.post(`${yol}/purchase-orders`, { supplierId: ted.data.id, items: [kalemler[0]] });
  assert.equal((await magazaci.post(`${yol}/purchase-orders/${ikinci.data.id}/status`, { status: "ordered" })).status, 200);
  assert.equal((await magazaci.post(`${yol}/purchase-orders/${ikinci.data.id}/status`, { status: "cancelled" })).status, 200);
  assert.equal((await magazaci.post(`${yol}/purchase-orders/${ikinci.data.id}/status`, { status: "cancelled" })).status, 400);

  // Beklenen tarihi olan sipariş zamanında gelirse oran %100 olur.
  const yarin = new Date(Date.now() + 36 * 3600_000).toISOString().slice(0, 10);
  const zamanli = await magazaci.post(`${yol}/purchase-orders`, { supplierId: ted.data.id, expectedDate: yarin, items: [kalemler[1]] });
  assert.equal(zamanli.status, 201, JSON.stringify(zamanli.data));
  assert.equal((await magazaci.post(`${yol}/purchase-orders/${zamanli.data.id}/status`, { status: "ordered" })).status, 200);
  assert.equal((await magazaci.post(`${yol}/goods-receipts`, { supplierId: ted.data.id, purchaseOrderId: zamanli.data.id, items: [{ productId: b.urun.id, quantity: 4, unitCost: "3.50" }] })).status, 201);
  const perf2 = ((await magazaci.get(`${yol}/supplier-performance`)).data.items as Row[]).find((x) => x.id === ted.data.id)!;
  assert.equal(perf2.ordersReceived, 2);
  assert.equal(perf2.onTimePercent, 100);

  // Liste ve süzgeç
  const liste = (await magazaci.get(`${yol}/purchase-orders?status=cancelled`)).data.items as Row[];
  assert.ok(liste.some((x) => x.id === ikinci.data.id) && !liste.some((x) => x.id === id));
  assert.equal((await magazaci.get(`${yol}/purchase-orders?status=yok`)).status, 400);

  // Yetki
  const musteri = new Client(app.base);
  assert.ok((await musteri.signIn("musteri@donanex.test", DEMO_PASSWORD)).ok);
  assert.equal((await musteri.get(`${yol}/purchase-orders`)).status, 403);
  assert.equal((await musteri.post(`${yol}/purchase-orders`, { supplierId: ted.data.id, items: kalemler })).status, 403);
  assert.equal((await anon.get(`${yol}/purchase-orders`)).status, 401);
});

test("sadakat puanı: teslimde kazanılır (10 TL = 1 puan), iadede geri alınır, defter değiştirilemez, yalnız kendi bakiyesi", opts, async () => {
  assert.equal((await anon.get("/api/me/loyalty")).status, 401);
  const deneme = await denemeUrunu("255.00", 10);
  const { musteri, paketYolu } = await teslimliMusteri(deneme, "Puan Deneme", false);

  // Ödendi ama teslim edilmedi: puan yok.
  assert.equal((await musteri.get("/api/me/loyalty")).data.balance, 0);
  for (const status of ["preparing", "shipped"]) {
    assert.equal((await deneme.magazaci.patch(`${paketYolu}/status`, { status })).status, 200);
  }
  assert.equal((await musteri.get("/api/me/loyalty")).data.balance, 0, "yoldaki paket puan vermez");

  // Teslim: 255 TL → 25 puan (kalan 5 TL puan vermez).
  assert.equal((await deneme.magazaci.patch(`${paketYolu}/status`, { status: "delivered" })).status, 200);
  const kazanc = (await musteri.get("/api/me/loyalty")).data;
  assert.equal(kazanc.balance, 25);
  assert.equal(kazanc.items[0].points, 25);
  assert.equal(kazanc.items[0].reason, "earned");
  assert.match(kazanc.items[0].orderNumber, /^[A-Z]{2}-\d{4}-\d{6}$/);

  // Başkası göremez: yeni kayıtlı kullanıcının bakiyesi sıfır.
  const baska = new Client(app.base);
  const eposta = `puansiz${Date.now()}@example.com`;
  assert.equal((await baska.post("/api/auth/register", { fullName: "Puansız", email: eposta, password: "YorumTest2026" })).status, 201);
  assert.ok((await baska.signIn(eposta, "YorumTest2026")).ok);
  assert.equal((await baska.get("/api/me/loyalty")).data.balance, 0);

  // Defter değiştirilemez.
  await assert.rejects(app.pool.query("UPDATE loyalty_ledger SET points = 9999"), /yalnızca eklenebilir/);
  await assert.rejects(app.pool.query("DELETE FROM loyalty_ledger"), /yalnızca eklenebilir/);

  // Tam iade: puan geri alınır, kazanma satırı silinmez, "geri alındı" satırı eklenir.
  assert.equal((await deneme.magazaci.patch(`${paketYolu}/status`, { status: "refunded" })).status, 200);
  const iade = (await musteri.get("/api/me/loyalty")).data;
  assert.equal(iade.balance, 0);
  assert.deepEqual(iade.items.map((x: Row) => [x.points, x.reason]), [[-25, "reversed"], [25, "earned"]]);
});

test("sadakat puanı ödemede kullanılır: platform karşılar (mağaza payı değişmez), bakiye aşılamaz, iadede puan geri verilir, mutabakat tutar", opts, async () => {
  const deneme = await denemeUrunu("1000.00", 20);
  const { musteri, email } = await teslimliMusteri(deneme, "Puan Harcayan", true);
  assert.equal((await musteri.get("/api/me/loyalty")).data.balance, 100, "1000 TL teslim = 100 puan");
  const kural = (await musteri.get("/api/me/loyalty")).data;
  assert.equal(kural.pointValueCents, 50);
  assert.equal(kural.maxRedeemPercent, 50);

  const iletisim = { contact: { email, fullName: "Puan Harcayan", phone: "0555 000 11 22" } };
  await musteri.post("/api/cart/items", { productId: deneme.urun.id, quantity: 1 });

  // Bakiyeyi aşan, tavanı aşan, geçersiz ve misafir istekleri reddedilir; sipariş açılmaz.
  assert.equal((await musteri.post("/api/orders", checkout({ ...iletisim, loyaltyPoints: 101 }))).status, 400, "bakiye 100");
  assert.equal((await musteri.post("/api/orders", checkout({ ...iletisim, loyaltyPoints: -5 }))).status, 400);
  assert.equal((await musteri.post("/api/orders", checkout({ ...iletisim, loyaltyPoints: "50" }))).status, 400);
  const misafir = new Client(app.base);
  await misafir.post("/api/cart/items", { productId: deneme.urun.id, quantity: 1 });
  assert.equal((await misafir.post("/api/orders", checkout({ loyaltyPoints: 10 }))).status, 400, "misafir puan kullanamaz");

  // 100 puan = 50 TL indirim; beklenen toplam da puanlı hâl.
  const siparis = await musteri.post("/api/orders", checkout({ ...iletisim, loyaltyPoints: 100, expectedTotalCents: 95000 }));
  assert.equal(siparis.status, 201, JSON.stringify(siparis.data));
  assert.equal(siparis.data.total.cents, 95000);
  assert.equal(siparis.data.loyaltyPointsUsed, 100);
  assert.equal(siparis.data.loyaltyDiscount.cents, 5000);
  const kayit = (
    await app.pool.query(
      `SELECT o.total_cents, o.loyalty_discount_cents, op.subtotal_cents, op.discount_cents, op.loyalty_discount_cents AS pk, op.loyalty_points_used AS pp
         FROM orders o JOIN order_packages op ON op.order_id = o.id WHERE o.id = $1`,
      [siparis.data.orderId]
    )
  ).rows[0];
  assert.equal(Number(kayit.total_cents), 95000);
  assert.equal(Number(kayit.subtotal_cents) - Number(kayit.discount_cents), 100000, "mağaza net tutarı değişmez");
  assert.equal(Number(kayit.pk), 5000);
  assert.equal(kayit.pp, 100);

  // Harcanan puan hemen düşer; aynı puan ikinci siparişte kullanılamaz.
  const harcandi = (await musteri.get("/api/me/loyalty")).data;
  assert.equal(harcandi.balance, 0);
  assert.deepEqual(harcandi.items.slice(0, 1).map((x: Row) => [x.points, x.reason]), [[-100, "spent"]]);
  await musteri.post("/api/cart/items", { productId: deneme.urun.id, quantity: 1 });
  assert.equal((await musteri.post("/api/orders", checkout({ ...iletisim, loyaltyPoints: 1 }))).status, 400, "bakiye bitti");

  // Mutabakat: paketlerin net toplamı = ödenen + platformun karşıladığı puan indirimi.
  const uyumsuz = await app.pool.query(
    `SELECT 1 FROM orders o JOIN order_packages op ON op.order_id = o.id WHERE o.id = $1
     GROUP BY o.id HAVING SUM(op.subtotal_cents - op.discount_cents) <> o.total_cents + o.loyalty_discount_cents`,
    [siparis.data.orderId]
  );
  assert.equal(uyumsuz.rowCount, 0);

  // Ödeme, teslim: kazanılan puan ÖDENEN tutardan (950 TL → 95 puan).
  assert.equal((await musteri.post(`/api/orders/${siparis.data.orderId}/payment`, { outcome: "success" })).status, 200);
  const paketYolu = `/api/stores/${deneme.storeId}/orders/${siparis.data.orderNumber}`;
  for (const status of ["preparing", "shipped", "delivered"]) {
    assert.equal((await deneme.magazaci.patch(`${paketYolu}/status`, { status })).status, 200);
  }
  assert.equal((await musteri.get("/api/me/loyalty")).data.balance, 95);

  // Tam iade: kazanılan 95 geri alınır, harcanan 100 geri verilir.
  assert.equal((await deneme.magazaci.patch(`${paketYolu}/status`, { status: "refunded" })).status, 200);
  const son = (await musteri.get("/api/me/loyalty")).data;
  assert.equal(son.balance, 100);
  assert.ok(son.items.some((x: Row) => x.reason === "restored" && x.points === 100));

  // İade kaydı müşterinin ÖDEDİĞİ tutarı yazar; puanla karşılanan kısım ayrı durur.
  const iadeKaydi = async (orderId: string) =>
    (
      await app.pool.query(
        "SELECT SUM(amount_cents)::int AS nakit, SUM(points_cents)::int AS puan FROM refunds WHERE order_id = $1",
        [orderId]
      )
    ).rows[0];
  assert.deepEqual(await iadeKaydi(siparis.data.orderId), { nakit: 95000, puan: 5000 });
  assert.equal((await deneme.magazaci.get(paketYolu)).data.refunded.cents, 95000);

  const bugun = new Intl.DateTimeFormat("en-CA", { timeZone: "Europe/Istanbul" }).format(new Date());
  const magazaRaporu = async () =>
    (await deneme.magazaci.get(`/api/stores/${deneme.storeId}/reconciliation?from=${bugun}&to=${bugun}`)).data;
  const once = await magazaRaporu();

  // İptalde de aynı: ödenen geri döner, puanlar geri verilir.
  // Sepette yukarıda reddedilen siparişin ürünü hâlâ duruyor.
  const ikinci = await musteri.post("/api/orders", checkout({ ...iletisim, loyaltyPoints: 100 }));
  assert.equal(ikinci.status, 201, JSON.stringify(ikinci.data));
  assert.equal((await musteri.post(`/api/orders/${ikinci.data.orderId}/payment`, { outcome: "success" })).status, 200);
  const ikinciYol = `/api/stores/${deneme.storeId}/orders/${ikinci.data.orderNumber}`;
  assert.equal((await deneme.magazaci.patch(`${ikinciYol}/status`, { status: "cancelled" })).status, 200);
  assert.deepEqual(await iadeKaydi(ikinci.data.orderId), { nakit: 95000, puan: 5000 });
  assert.equal((await musteri.get("/api/me/loyalty")).data.balance, 100);

  // Mağaza tarafında iptal edilen satış tümüyle geri alınır (puan kısmı dahil): hakediş değişmez.
  const rapor = await magazaRaporu();
  assert.equal(rapor.totals.sales - once.totals.sales, 100000);
  assert.equal(rapor.totals.refunds - once.totals.refunds, 100000);
  assert.equal(rapor.totals.payout, once.totals.payout);
  assert.ok(!rapor.issues.some((x: Row) => [siparis.data.orderNumber, ikinci.data.orderNumber].includes(x.orderNumber)));
});

test("satın alma siparişi: iskonto ve KDV toplamı belirler, taslakta güncellenir, geçersiz oran reddedilir", opts, async () => {
  const a = await denemeUrunu("40.00", 0);
  const { magazaci, storeId } = a;
  const yol = `/api/stores/${storeId}`;
  const ted = await magazaci.post(`${yol}/suppliers`, { name: `KDV Tedarikçi ${Date.now()}` });
  const kalemler = [{ productId: a.urun.id, quantity: 10, unitCost: "100" }];
  const gov = (ek: Row) => ({ supplierId: ted.data.id, items: kalemler, ...ek });

  assert.equal((await magazaci.post(`${yol}/purchase-orders`, gov({ vatPercent: 18 }))).status, 400, "18 geçerli KDV oranı değil");
  assert.equal((await magazaci.post(`${yol}/purchase-orders`, gov({ discountPercent: 51 }))).status, 400);
  assert.equal((await magazaci.post(`${yol}/purchase-orders`, gov({ discountPercent: 2.5 }))).status, 400);

  // 1000 TL − %10 iskonto = 900; + %20 KDV = 1080.
  const po = await magazaci.post(`${yol}/purchase-orders`, gov({ discountPercent: 10, vatPercent: 20 }));
  assert.equal(po.status, 201, JSON.stringify(po.data));
  const liste = (await magazaci.get(`${yol}/purchase-orders`)).data.items as Row[];
  const satir = liste.find((x) => x.id === po.data.id)!;
  assert.equal(satir.total.cents, 108000);
  assert.equal(satir.discountPercent, 10);
  assert.equal(satir.vatPercent, 20);
  const detay = (await magazaci.get(`${yol}/purchase-orders/${po.data.id}`)).data;
  assert.equal(detay.vatPercent, 20);

  // Taslakta güncellenir; oransız eski sipariş toplamı değişmez (varsayılan 0).
  const guncel = await magazaci.put(`${yol}/purchase-orders/${po.data.id}`, gov({ vatPercent: 10 }));
  assert.equal(guncel.status, 200, JSON.stringify(guncel.data));
  const yeniListe = (await magazaci.get(`${yol}/purchase-orders`)).data.items as Row[];
  assert.equal(yeniListe.find((x) => x.id === po.data.id)!.total.cents, 110000, "iskonto sıfırlandı, KDV %10: 1000 + 100");
  const sade = await magazaci.post(`${yol}/purchase-orders`, gov({}));
  assert.equal((await magazaci.get(`${yol}/purchase-orders`)).data.items.find((x: Row) => x.id === sade.data.id).total.cents, 100000);
});

test("satın alma siparişi: satır KDV'si, onay eşiği (farklı kişi), taslak değişince onay düşer, tedarikçiye e-posta kuralları", opts, async () => {
  const a = await denemeUrunu("40.00", 0);
  const b = await denemeUrunu("40.00", 0);
  const { magazaci, storeId } = a;
  const yol = `/api/stores/${storeId}`;
  const admin = await adminGirisi();
  const ted = await magazaci.post(`${yol}/suppliers`, { name: `Akış Tedarikçi ${Date.now()}`, email: "tedarik@example.com" });
  assert.equal(ted.status, 201, JSON.stringify(ted.data));
  assert.equal((await magazaci.post(`${yol}/suppliers`, { name: `Hatalı ${Date.now()}`, email: "yok" })).status, 400);
  const bos = await magazaci.post(`${yol}/suppliers`, { name: `Epostasız ${Date.now()}` });
  assert.equal(bos.status, 201);
  const gov = (ek: Row, tedarikci = ted.data.id) => ({
    supplierId: tedarikci,
    items: [
      { productId: a.urun.id, quantity: 10, unitCost: "100", vatPercent: 20 },
      { productId: b.urun.id, quantity: 5, unitCost: "100", vatPercent: 10 }
    ],
    ...ek
  });
  const toplamOku = async (id: string) =>
    ((await magazaci.get(`${yol}/purchase-orders`)).data.items as Row[]).find((x) => x.id === id)!.total.cents as number;

  // Satır bazlı KDV: 1500 TL, KDV 200 + 50 = 250 → 1750 TL; %10 iskontoda 1350 + 180 + 45 = 1575 TL.
  assert.equal((await magazaci.post(`${yol}/purchase-orders`, gov({ items: [{ productId: a.urun.id, quantity: 1, unitCost: "1", vatPercent: 18 }] }))).status, 400);
  const po1 = await magazaci.post(`${yol}/purchase-orders`, gov({}));
  assert.equal(po1.status, 201, JSON.stringify(po1.data));
  assert.equal(await toplamOku(po1.data.id), 175000);
  const po2 = await magazaci.post(`${yol}/purchase-orders`, gov({ discountPercent: 10 }));
  assert.equal(await toplamOku(po2.data.id), 157500);

  // E-posta: taslak gönderilmez; verilmişte geçersiz/eksik adres 400; geçerliyse gider ve zamanı yazılır.
  assert.equal((await magazaci.post(`${yol}/purchase-orders/${po1.data.id}/send`, {})).status, 409, "taslak gönderilmez");
  assert.equal((await magazaci.post(`${yol}/purchase-orders/${po1.data.id}/status`, { status: "ordered" })).status, 200);
  assert.equal((await magazaci.post(`${yol}/purchase-orders/${po1.data.id}/send`, { email: "bozuk" })).status, 400);
  // PDF: indirilir, PDF başlığı taşır; girişsiz erişilemez, başka mağaza göremez.
  const pdf = await magazaci.get(`${yol}/purchase-orders/${po1.data.id}/pdf`);
  assert.equal(pdf.status, 200);
  assert.ok((pdf.headers.get("content-type") ?? "").includes("application/pdf"));
  assert.ok((pdf.headers.get("content-disposition") ?? "").includes(".pdf"));
  assert.ok(String(pdf.data.raw).startsWith("%PDF-"), "PDF başlığı");
  assert.equal((await anon.get(`${yol}/purchase-orders/${po1.data.id}/pdf`)).status, 401);
  assert.equal((await magazaci.get(`${yol}/purchase-orders/00000000-0000-4000-8000-000000000000/pdf`)).status, 404);
  assert.equal((await magazaci.get(`${yol}/purchase-orders/${po1.data.id}`)).data.emailedAt, null, "henüz gönderilmedi");
  const gonder = await magazaci.post(`${yol}/purchase-orders/${po1.data.id}/send`, {});
  assert.equal(gonder.status, 200, JSON.stringify(gonder.data));
  assert.equal(gonder.data.emailed, true);
  assert.ok((await magazaci.get(`${yol}/purchase-orders/${po1.data.id}`)).data.emailedAt, "gönderim zamanı yazıldı");
  const po3 = await magazaci.post(`${yol}/purchase-orders`, gov({}, bos.data.id));
  assert.equal((await magazaci.post(`${yol}/purchase-orders/${po3.data.id}/status`, { status: "ordered" })).status, 200);
  assert.equal((await magazaci.post(`${yol}/purchase-orders/${po3.data.id}/send`, {})).status, 400, "tedarikçide e-posta yok, istekte de yok");
  assert.equal((await anon.post(`${yol}/purchase-orders/${po1.data.id}/send`, {})).status, 401);

  // Alıcıyı mağaza seçtiği için gönderim mağaza başına sınırlı (saatte 20).
  // Sınırlı sunucuda giriş hakkı başka testte tükenmiş olabilir; açık oturum taşınır.
  const sinirli = new Client(app.limitedBase);
  Object.assign(sinirli.cookies, magazaci.cookies);
  sinirli.accessToken = magazaci.accessToken;
  for (let i = 0; i < 20; i++) {
    assert.equal((await sinirli.post(`${yol}/purchase-orders/${po1.data.id}/send`, {})).status, 200);
  }
  const fazla = await sinirli.post(`${yol}/purchase-orders/${po1.data.id}/send`, {});
  assert.equal(fazla.status, 429);

  // Onay eşiği: 500 TL ve üstü, oluşturandan farklı yetkilinin onayını ister.
  try {
    assert.equal((await anon.put(`${yol}/purchase-order-approval-threshold`, { threshold: "500" })).status, 401);
    assert.equal((await magazaci.put(`${yol}/purchase-order-approval-threshold`, { threshold: "-5" })).status, 400);
    assert.equal((await magazaci.put(`${yol}/purchase-order-approval-threshold`, { threshold: "500" })).status, 200);
    assert.equal((await magazaci.get(`${yol}/purchase-orders`)).data.approvalThresholdCents, 50000, "ekran eşiği listeden okur");

    const buyuk = await magazaci.post(`${yol}/purchase-orders`, gov({}));
    const ver = () => magazaci.post(`${yol}/purchase-orders/${buyuk.data.id}/status`, { status: "ordered" });
    const reddet = await ver();
    assert.equal(reddet.status, 409, JSON.stringify(reddet.data));
    assert.equal(reddet.data.details?.reason, "approval_required");
    assert.equal((await magazaci.post(`${yol}/purchase-orders/${buyuk.data.id}/approve`, {})).status, 403, "kendi siparişini onaylayamaz");
    await assert.rejects(
      app.pool.query("UPDATE purchase_orders SET approved_by = created_by WHERE id = $1", [buyuk.data.id]),
      /onay_farkli_kisi/
    );

    // Taslak değişince onay düşer; yeniden onay gerekir.
    assert.equal((await admin.post(`${yol}/purchase-orders/${buyuk.data.id}/approve`, {})).status, 200);
    assert.ok((await magazaci.get(`${yol}/purchase-orders/${buyuk.data.id}`)).data.approvedAt, "onay yazıldı");
    assert.equal((await magazaci.put(`${yol}/purchase-orders/${buyuk.data.id}`, gov({ note: "değişti" }))).status, 200);
    assert.equal((await magazaci.get(`${yol}/purchase-orders/${buyuk.data.id}`)).data.approvedAt, null, "düzenleme onayı düşürür");
    assert.equal((await ver()).status, 409);
    assert.equal((await admin.post(`${yol}/purchase-orders/${buyuk.data.id}/approve`, {})).status, 200);
    assert.equal((await ver()).status, 200, "onaylı sipariş verilir");

    // Eşiğin altı onaysız verilir.
    const kucuk = await magazaci.post(`${yol}/purchase-orders`, { supplierId: ted.data.id, items: [{ productId: a.urun.id, quantity: 1, unitCost: "10" }] });
    assert.equal((await magazaci.post(`${yol}/purchase-orders/${kucuk.data.id}/status`, { status: "ordered" })).status, 200);
  } finally {
    assert.equal((await magazaci.put(`${yol}/purchase-order-approval-threshold`, { threshold: null })).status, 200);
  }
});

test("satın alma siparişi: başka mağaza ne görür ne değiştirir (liste, detay, PDF, onay, gönderim, durum, eşik)", opts, async () => {
  const a = await denemeUrunu("40.00", 0);
  const { magazaci, storeId } = a;
  const yol = `/api/stores/${storeId}`;
  const ted = await magazaci.post(`${yol}/suppliers`, { name: `İzolasyon ${Date.now()}`, email: "izole@example.com" });
  const po = await magazaci.post(`${yol}/purchase-orders`, { supplierId: ted.data.id, items: [{ productId: a.urun.id, quantity: 1, unitCost: "10" }] });
  assert.equal(po.status, 201, JSON.stringify(po.data));
  const id = po.data.id as string;

  const baska = new Client(app.base);
  assert.ok((await baska.signIn("oyuncu@donanex.test", DEMO_PASSWORD)).ok);
  const kendi = (await baska.get("/api/me")).data.stores?.[0]?.id as string;
  assert.ok(kendi && kendi !== storeId);

  // Başkasının mağaza yolu: yetki yok.
  for (const [yontem, sonek, govde] of [
    ["get", "purchase-orders", undefined],
    ["get", `purchase-orders/${id}`, undefined],
    ["get", `purchase-orders/${id}/pdf`, undefined],
    ["post", `purchase-orders/${id}/approve`, {}],
    ["post", `purchase-orders/${id}/send`, { email: "x@example.com" }],
    ["post", `purchase-orders/${id}/status`, { status: "cancelled" }],
    ["put", "purchase-order-approval-threshold", { threshold: "1" }]
  ] as const) {
    const r = yontem === "get" ? await baska.get(`${yol}/${sonek}`) : yontem === "post" ? await baska.post(`${yol}/${sonek}`, govde) : await baska.put(`${yol}/${sonek}`, govde);
    assert.equal(r.status, 403, `${yontem} ${sonek}`);
  }

  // Kendi mağaza yolunda başkasının sipariş kimliği: bulunamaz.
  const k = `/api/stores/${kendi}`;
  assert.equal((await baska.get(`${k}/purchase-orders/${id}`)).status, 404);
  assert.equal((await baska.get(`${k}/purchase-orders/${id}/pdf`)).status, 404);
  assert.equal((await baska.post(`${k}/purchase-orders/${id}/approve`, {})).status, 404);
  assert.equal((await baska.post(`${k}/purchase-orders/${id}/send`, { email: "x@example.com" })).status, 404);
  assert.equal((await baska.post(`${k}/purchase-orders/${id}/status`, { status: "cancelled" })).status, 404);
  assert.equal((await magazaci.get(`${yol}/purchase-orders/${id}`)).data.status, "draft", "sipariş dokunulmadı");
});

test("banner sürüm geçmişi: her kayıt ve durum değişimi tetikleyiciyle yazılır, eski hâl okunur, geçmiş değiştirilemez, yetki ister", opts, async () => {
  const admin = await adminGirisi();
  const png = Buffer.from("iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAYAAAAfFcSJAAAADUlEQVR42mNkYPhfDwAChwGA60e6kgAAAABJRU5ErkJggg==", "base64");
  const yukle = await admin.upload("/api/admin/gorseller", png, "image/png");
  assert.equal(yukle.status, 201, JSON.stringify(yukle.data));
  const govde = (title: string) => ({ title, targetPath: "/urunler", imageUrl: yukle.data.imageUrl, imageAlt: "Gorsel", imageRights: "Kendi tasarım" });

  const olustur = await admin.post("/api/admin/banners", govde("Surum A"));
  assert.equal(olustur.status, 201, JSON.stringify(olustur.data));
  const id = olustur.data.id as string;
  const duzenle = await admin.put(`/api/admin/banners/${id}`, { ...govde("Surum B"), version: olustur.data.version });
  assert.equal(duzenle.status, 200, JSON.stringify(duzenle.data));
  const yayin = await admin.post(`/api/admin/banners/${id}/status`, { version: duzenle.data.version, status: "published" });
  assert.equal(yayin.status, 200, JSON.stringify(yayin.data));

  const gecmis = (await admin.get(`/api/admin/banners/${id}/revisions`)).data.items as Row[];
  assert.ok(gecmis.length >= 3, "oluşturma, düzenleme ve yayın ayrı sürüm");
  assert.equal(gecmis[0].status, "published");
  assert.equal(gecmis[0].data.title, "Surum B");
  const eski = gecmis.find((r) => r.data.title === "Surum A");
  assert.ok(eski, "ilk hâl okunabilir");
  assert.equal(eski!.data.imageUrl, yukle.data.imageUrl);
  assert.ok(eski!.actorName, "değiştiren kişi yazılır");

  // Geçmiş değiştirilemez; yetkisiz ve girişsiz okuyamaz.
  await assert.rejects(app.pool.query("UPDATE banner_revisions SET status = 'draft' WHERE banner_id = $1", [id]), /yalnızca eklenebilir/);
  await assert.rejects(app.pool.query("DELETE FROM banner_revisions WHERE banner_id = $1", [id]), /yalnızca eklenebilir/);
  assert.equal((await anon.get(`/api/admin/banners/${id}/revisions`)).status, 401);
  const musteri = new Client(app.base);
  assert.ok((await musteri.signIn("musteri@donanex.test", DEMO_PASSWORD)).ok);
  assert.equal((await musteri.get(`/api/admin/banners/${id}/revisions`)).status, 403);
  assert.equal((await admin.get("/api/admin/banners/00000000-0000-4000-8000-000000000000/revisions")).status, 404);
});

test("banner yerleşimi: şerit banner'ı yalnız kendi alanında görünür, bilinmeyen alan reddedilir", opts, async () => {
  const admin = await adminGirisi();
  const yukle = await admin.upload("/api/admin/gorseller", GECERLI_PNG, "image/png");
  // Vitrin görseli WebP'ye çevrilir; geçerli bir görsel olmayan ya da SVG içerik çözücüye hiç girmez.
  assert.match(yukle.data.imageUrl, /^\/yuklenen\/[0-9a-f]{32}\.webp$/);
  assert.equal(yukle.data.contentType, "image/webp");
  const okunan = await anon.get(yukle.data.imageUrl);
  assert.equal(okunan.status, 200);
  assert.equal(okunan.headers.get("content-type"), "image/webp");
  assert.equal((await admin.upload("/api/admin/gorseller", Buffer.from("<svg onload=alert(1)></svg>"), "image/png")).status, 400);
  const govde = { placement: "home_strip", title: "Serit Test", targetPath: "/urunler", imageUrl: yukle.data.imageUrl, imageAlt: "Gorsel", imageRights: "Kendi tasarım" };
  assert.equal((await admin.post("/api/admin/banners", { ...govde, placement: "kategori_ust" })).status, 400);
  const b = await admin.post("/api/admin/banners", govde);
  assert.equal(b.status, 201, JSON.stringify(b.data));
  assert.equal((await admin.post(`/api/admin/banners/${b.data.id}/status`, { version: b.data.version, status: "published" })).status, 200);
  const serit = (await anon.get("/api/banners?alan=home_strip")).data.items as Row[];
  assert.ok(serit.some((x) => x.title === "Serit Test"));
  const hero = (await anon.get("/api/banners?alan=home_hero")).data.items as Row[];
  assert.ok(!hero.some((x) => x.title === "Serit Test"));
});

test("içerik: footer ayarı panelden yazılır, yayınlanınca vitrinde görünür, taslağa çekilince düşer; boşken data:null (varsayılan)", opts, async () => {
  const admin = await adminGirisi();
  // Panel boşken vitrin 200 ve data:null verir (404 değil: konsolu kirletmesin); istemci koddaki varsayılan footer'a döner. Yönetimde "varsayılan" gelir.
  const bosVitrin = await anon.get("/api/site-settings/footer");
  assert.equal(bosVitrin.status, 200);
  assert.equal(bosVitrin.data.data, null);
  assert.equal((await anon.get("/api/site-settings/bilinmeyen")).status, 400);
  const bos = (await admin.get("/api/admin/site-settings/footer")).data;
  assert.equal(bos.setting.status, "default");
  assert.equal(bos.setting.version, 0);
  assert.equal((await admin.put("/api/admin/site-settings/bilinmeyen", { data: FOOTER_ORNEK })).status, 400);

  // Taslak: vitrinde yok. (Boş yanıt önbelleğe girmiş olabilir; yayın sonrası görünmesi önbellek temizliğini kanıtlar.)
  const taslak = await admin.put("/api/admin/site-settings/footer", { data: FOOTER_ORNEK });
  assert.equal(taslak.status, 200, JSON.stringify(taslak.data));
  assert.equal(taslak.data.version, 1);
  assert.equal((await anon.get("/api/site-settings/footer")).data.data, null);

  const yayin = await admin.put("/api/admin/site-settings/footer", { version: 1, status: "published", data: FOOTER_ORNEK });
  assert.equal(yayin.status, 200, JSON.stringify(yayin.data));
  const vitrin = await anon.get("/api/site-settings/footer");
  assert.equal(vitrin.status, 200);
  assert.equal(vitrin.data.data.contact.phone, "0850 111 22 33");
  assert.equal(vitrin.data.data.groups[0].links[1].href, "/siparis-takip");
  assert.equal(vitrin.data.version, undefined);

  // Yeniden yayınlanan değişiklik hemen görünür (60 sn'lik vitrin önbelleği beklenmez).
  const degisik = { ...FOOTER_ORNEK, tagline: "Yeni cümle." };
  assert.equal((await admin.put("/api/admin/site-settings/footer", { version: 2, status: "published", data: degisik })).status, 200);
  assert.equal((await anon.get("/api/site-settings/footer")).data.data.tagline, "Yeni cümle.");

  // Çakışan düzenleme: eski sürümle yazmak ezmez.
  assert.equal((await admin.put("/api/admin/site-settings/footer", { version: 2, status: "published", data: FOOTER_ORNEK })).status, 409);

  // Geçersiz bağlantı kaydı engeller ve vitrindeki yayını bozmaz.
  for (const kotu of ["javascript:alert(1)", "data:text/html,x", "//kotu.com", "https://kotu.example.com/x"]) {
    const g = { ...FOOTER_ORNEK, groups: [{ title: "G", links: [{ label: "L", href: kotu }] }] };
    assert.equal((await admin.put("/api/admin/site-settings/footer", { version: 3, status: "published", data: g })).status, 400, kotu);
  }
  const kotuSosyal = { ...FOOTER_ORNEK, social: [{ label: "X", url: "http://www.instagram.com/x" }] };
  assert.equal((await admin.put("/api/admin/site-settings/footer", { version: 3, status: "published", data: kotuSosyal })).status, 400);
  assert.equal((await anon.get("/api/site-settings/footer")).data.data.tagline, "Yeni cümle.");

  // Taslağa çekilince vitrin hemen varsayılana düşer; geçmiş tutulur.
  assert.equal((await admin.put("/api/admin/site-settings/footer", { version: 3, status: "draft", data: degisik })).status, 200);
  assert.equal((await anon.get("/api/site-settings/footer")).data.data, null);
  const detay = (await admin.get("/api/admin/site-settings/footer")).data;
  assert.deepEqual(detay.revisions.map((r: Row) => r.version), [4, 3, 2, 1]);
});

test("içerik: mağaza, müşteri ve oturumsuz kullanıcı footer ayarını okuyamaz ya da değiştiremez", opts, async () => {
  const magaza = new Client(app.base);
  assert.ok((await magaza.signIn("teknoloji@donanex.test", DEMO_PASSWORD)).ok);
  const musteri = new Client(app.base);
  assert.ok((await musteri.signIn("musteri@donanex.test", DEMO_PASSWORD)).ok);
  for (const kisi of [magaza, musteri]) {
    assert.equal((await kisi.get("/api/admin/site-settings/footer")).status, 403);
    assert.equal((await kisi.put("/api/admin/site-settings/footer", { status: "published", data: FOOTER_ORNEK })).status, 403);
  }
  assert.equal((await anon.get("/api/admin/site-settings/footer")).status, 401);
  assert.equal((await anon.put("/api/admin/site-settings/footer", { status: "published", data: FOOTER_ORNEK })).status, 401);
});

test("içerik: SSS soru-cevap metni panelden yayınlanır (## soru biçimi), taslağa dönünce varsayılana düşer", opts, async () => {
  const admin = await adminGirisi();
  const govde = "## Kargo ne zaman gelir?\n\nMağaza kargoya verince takip kodu düşer.\n\n## İade nasıl olur?\n\n14 gün içinde başvurun.";
  const ilk = await admin.put("/api/admin/pages/sss", { version: undefined, title: "Sıkça sorulan sorular", body: govde, status: "published" });
  assert.equal(ilk.status, 200, JSON.stringify(ilk.data));
  const vitrin = await anon.get("/api/pages/sss");
  assert.equal(vitrin.status, 200);
  assert.equal(vitrin.data.body, govde);
  assert.equal((await admin.put("/api/admin/pages/sss", { version: ilk.data.version, title: "Sıkça sorulan sorular", body: govde, status: "draft" })).status, 200);
  assert.equal((await anon.get("/api/pages/sss")).status, 404);
});

test("içerik: üst menü panelden yayınlanır, vitrinde hemen görünür; dış adres ve boş menü reddedilir; yetkisiz erişim engellenir", opts, async () => {
  const admin = await adminGirisi();
  assert.equal((await anon.get("/api/site-settings/header")).data.data, null);
  const menu = { links: [{ label: "Tüm ürünler", href: "/urunler", icon: "urunler" }, { label: "Takip", href: "/siparis-takip", icon: "kargo" }] };
  assert.equal((await admin.put("/api/admin/site-settings/header", { status: "published", data: { links: [] } })).status, 400);
  assert.equal((await admin.put("/api/admin/site-settings/header", { status: "published", data: { links: [{ label: "X", href: "https://kotu.example.com" }] } })).status, 400);
  const ilk = await admin.put("/api/admin/site-settings/header", { status: "published", data: menu });
  assert.equal(ilk.status, 200, JSON.stringify(ilk.data));
  const vitrin = await anon.get("/api/site-settings/header");
  assert.equal(vitrin.status, 200);
  assert.equal(vitrin.data.data.links[0].label, "Tüm ürünler");
  assert.equal((await admin.put("/api/admin/site-settings/header", { version: 1, status: "published", data: { links: [{ label: "Yeni", href: "/magazalar" }] } })).status, 200);
  assert.equal((await anon.get("/api/site-settings/header")).data.data.links[0].label, "Yeni");
  assert.equal((await admin.put("/api/admin/site-settings/header", { version: 1, status: "published", data: menu })).status, 409);
  assert.equal((await admin.put("/api/admin/site-settings/header", { version: 2, status: "draft", data: menu })).status, 200);
  assert.equal((await anon.get("/api/site-settings/header")).data.data, null);
  const magaza = new Client(app.base);
  assert.ok((await magaza.signIn("teknoloji@donanex.test", DEMO_PASSWORD)).ok);
  assert.equal((await magaza.put("/api/admin/site-settings/header", { status: "published", data: menu })).status, 403);
  assert.equal((await anon.put("/api/admin/site-settings/header", { status: "published", data: menu })).status, 401);
});

test("içerik: yılbaşı görünümü panelden açılıp kapanır, vitrine hemen yansır; geçmiş tarih ve yetkisiz erişim reddedilir", opts, async () => {
  const admin = await adminGirisi();
  const yol = "/api/admin/site-settings/newyear";
  const vitrin = async () => (await anon.get("/api/site-settings/newyear")).data.data;
  const data = { message: "Mutlu yıllar!", snow: true, endsOn: null };
  assert.equal(await vitrin(), null);
  assert.equal((await admin.put(yol, { status: "published", data: { ...data, endsOn: "2020-01-01" } })).status, 400);
  assert.equal((await admin.put(yol, { status: "published", data })).status, 200);
  assert.deepEqual(await vitrin(), data);
  assert.equal((await admin.put(yol, { version: 1, status: "draft", data })).status, 200);
  assert.equal(await vitrin(), null);
  const magaza = new Client(app.base);
  assert.ok((await magaza.signIn("teknoloji@donanex.test", DEMO_PASSWORD)).ok);
  assert.equal((await magaza.put(yol, { version: 2, status: "published", data })).status, 403);
  assert.equal((await anon.put(yol, { version: 2, status: "published", data })).status, 401);
  assert.equal(await vitrin(), null);
});

/* ------------------------------------------- daha önce hiç çağrılmayan uçlar */

test("OIDC userinfo: jetonun sahibini verir; jetonsuz ve sahte jetonla 401", opts, async () => {
  const musteri = new Client(app.base);
  assert.ok((await musteri.signIn("musteri@donanex.test", DEMO_PASSWORD)).ok);
  const ben = (await musteri.get("/api/me")).data;

  const bilgi = await musteri.get("/oauth/userinfo");
  assert.equal(bilgi.status, 200, JSON.stringify(bilgi.data));
  assert.equal(bilgi.data.sub, ben.id);
  assert.equal(bilgi.data.email, "musteri@donanex.test");
  assert.equal(bilgi.data.name, ben.fullName);
  assert.equal(typeof bilgi.data.email_verified, "boolean");
  assert.deepEqual(Object.keys(bilgi.data).sort(), ["email", "email_verified", "name", "sub"], "parola özeti, rol gibi alanlar sızmaz");

  assert.equal((await anon.get("/oauth/userinfo")).status, 401);
  assert.equal((await anon.get("/oauth/userinfo", { Authorization: "Bearer sahte.jeton.degeri" })).status, 401);
});

test("bekleyen giriş isteği: giriş sayfası istemci adını ve izinleri görür, PKCE ve yönlendirme sızmaz; bilinmeyen istek 404", opts, async () => {
  const challenge = crypto.createHash("sha256").update(crypto.randomBytes(48).toString("base64url")).digest("base64url");
  const authorize = await anon.get(
    `/oauth/authorize?response_type=code&client_id=donanex-web&redirect_uri=${encodeURIComponent(REDIRECT_URI)}` +
      `&scope=${encodeURIComponent("openid profile email")}&state=s1&code_challenge=${challenge}&code_challenge_method=S256`
  );
  const authRequestId = new URL(String(authorize.headers.get("location")), app.base).searchParams.get("auth");
  assert.ok(authRequestId, "authorize giriş sayfasına istek numarasıyla yönlendirir");

  const istek = await anon.get(`/oauth/authorize/request/${authRequestId}`);
  assert.equal(istek.status, 200, JSON.stringify(istek.data));
  assert.equal(typeof istek.data.clientName, "string");
  assert.deepEqual(istek.data.scope, ["openid", "profile", "email"]);
  const govde = JSON.stringify(istek.data);
  assert.ok(!govde.includes(challenge), "code_challenge dışarı verilmez");
  assert.ok(!govde.includes("redirect"), "yönlendirme adresi dışarı verilmez");
  assert.ok(!govde.includes("s1"), "state dışarı verilmez");

  const yok = await anon.get(`/oauth/authorize/request/${crypto.randomUUID()}`);
  assert.equal(yok.status, 404);
  assert.equal(yok.data.details?.reason, "auth_request_expired", "istemci baştan başlaması gerektiğini anlar");
});

test("yönetim bildirimleri: okunmamış sayısı, tek bildirimi okundu işaretleme; yetkisiz erişim yok", opts, async () => {
  const admin = new Client(app.base);
  assert.ok((await admin.signIn(ADMIN_EMAIL, ADMIN_PASSWORD)).ok);
  await admin.post("/api/admin/notifications/read-all");
  assert.equal((await admin.get("/api/admin/notifications/unread-count")).data.unread, 0);

  const email = `okundu${Date.now()}@example.com`;
  const aday = new Client(app.base);
  await aday.post("/api/auth/register", { fullName: "Okundu Adayı", email, password: "AdaySatici1" });
  assert.ok((await aday.signIn(email, "AdaySatici1")).ok);
  const magazaAdi = `Okundu Mağaza ${Date.now()}`;
  const basvuru = await aday.post("/api/me/store-application", {
    name: magazaAdi,
    description: "Okundu testinde açıldı.",
    contactEmail: email,
    phone: "0555 111 22 44"
  });
  assert.equal(basvuru.status, 201, JSON.stringify(basvuru.data));

  const { bildirim } = await bildirimBekle(admin, "/api/admin/notifications", (b) => String(b.body).includes(magazaAdi));
  assert.ok(bildirim, "başvuru yönetimin kutusuna düşer");
  const once = (await admin.get("/api/admin/notifications/unread-count")).data.unread;
  assert.ok(once >= 1);

  const okundu = await admin.post(`/api/admin/notifications/${bildirim.id}/read`);
  assert.equal(okundu.status, 200, JSON.stringify(okundu.data));
  assert.equal(okundu.data.notificationId, bildirim.id);
  assert.equal((await admin.get("/api/admin/notifications/unread-count")).data.unread, once - 1);
  assert.equal((await admin.post(`/api/admin/notifications/${bildirim.id}/read`)).status, 200, "ikinci kez işaretlemek zararsız");
  assert.equal((await admin.get("/api/admin/notifications/unread-count")).data.unread, once - 1);

  assert.equal((await admin.post(`/api/admin/notifications/${crypto.randomUUID()}/read`)).status, 404);
  assert.equal((await admin.post("/api/admin/notifications/gecersiz/read")).status, 400);

  // Başvuru sahibinin kendi kutusundaki bildirim yönetim ucundan işaretlenemez.
  const adayinki = await bildirimBekle(aday, "/api/me/notifications", (b) => b.kind === "store.applied");
  assert.ok(adayinki.bildirim);
  assert.equal((await admin.post(`/api/admin/notifications/${adayinki.bildirim.id}/read`)).status, 404, "başka kutunun bildirimi bulunamaz");

  assert.equal((await aday.get("/api/admin/notifications/unread-count")).status, 403);
  assert.equal((await aday.post(`/api/admin/notifications/${bildirim.id}/read`)).status, 403);
  assert.equal((await anon.get("/api/admin/notifications/unread-count")).status, 401);
});

test("yönetim destek talebine ek yükler; ek ekip olarak işaretlenir, müşteri indirir; müşteri yönetim ucunu kullanamaz", opts, async () => {
  const musteri = new Client(app.base);
  assert.ok((await musteri.signIn("musteri@donanex.test", DEMO_PASSWORD)).ok);
  const acilan = await musteri.post("/api/support/tickets", {
    email: "musteri@donanex.test",
    fullName: "Ayşe Yılmaz",
    subject: `Yönetim eki ${Date.now()}`,
    message: "Yönetimden belge bekliyorum."
  });
  assert.equal(acilan.status, 201, JSON.stringify(acilan.data));
  const ticketId = acilan.data.id;

  const admin = new Client(app.base);
  assert.ok((await admin.signIn(ADMIN_EMAIL, ADMIN_PASSWORD)).ok);
  const ek = await ekYukle(admin, `/api/admin/tickets/${ticketId}/ekler`, KUCUK_PDF, "application/pdf", "Yönetim_Yanıtı.pdf");
  assert.equal(ek.status, 201, JSON.stringify(ek.data));
  assert.equal(ek.data.isStaff, true);
  assert.equal(ek.data.originalName, "Yönetim_Yanıtı.pdf");
  assert.equal(ek.data.fileName, undefined, "diskteki ad istemciye gönderilmez");

  const indirilen = await ekIndir(musteri, `/api/me/tickets/${ticketId}/ekler/${ek.data.id}`);
  assert.equal(indirilen.status, 200);
  assert.ok(indirilen.body.equals(KUCUK_PDF));

  assert.equal(
    (await ekYukle(admin, `/api/admin/tickets/${ticketId}/ekler`, Buffer.from("MZ sahte exe"), "application/pdf", "virus.pdf")).status,
    400,
    "tür baytlardan doğrulanır, uzantıya güvenilmez"
  );
  assert.equal(
    (await ekYukle(admin, `/api/admin/tickets/${crypto.randomUUID()}/ekler`, PNG_1X1, "image/png", "x.png")).status,
    404
  );
  assert.equal((await ekYukle(musteri, `/api/admin/tickets/${ticketId}/ekler`, PNG_1X1, "image/png", "x.png")).status, 403);
  assert.equal((await ekYukle(anon, `/api/admin/tickets/${ticketId}/ekler`, PNG_1X1, "image/png", "x.png")).status, 401);
});

test("canlı bildirim akışı: oturum ister; kanal kapalıyken 503 ve açıklama döner, bağlantı asılı kalmaz", opts, async () => {
  assert.equal((await anon.get("/api/me/notifications/stream")).status, 401);

  const musteri = new Client(app.base);
  assert.ok((await musteri.signIn("musteri@donanex.test", DEMO_PASSWORD)).ok);
  const yanit = await musteri.get("/api/me/notifications/stream");
  assert.equal(yanit.status, 503, "testte Redis aboneliği yok; istemci yoklamaya düşer");
  assert.equal(yanit.data.error, "stream_unavailable");
  assert.match(String(yanit.data.message), /Gerçek zamanlı bildirim/);
});

/* ------------------------------------------ mağaza ayarları ve çalışanlar */

test("mağaza sahibi mağaza bilgilerini günceller; vitrin yeni bilgiyi gösterir, geçersiz girdi reddedilir", opts, async () => {
  const owner = new Client(app.base);
  assert.ok((await owner.signIn("oyuncu@donanex.test", DEMO_PASSWORD)).ok);
  const storeId = (await owner.get("/api/me")).data.stores[0].id;
  const once = (await owner.get(`/api/stores/${storeId}`)).data;
  const geriAl = { name: once.name, description: once.description, contactEmail: once.contactEmail, phone: once.phone };

  try {
    const yeni = {
      name: "  Oyun Dünyası Güncel  ",
      description: "Güncellenen açıklama.",
      contactEmail: "iletisim-guncel@example.com",
      phone: "0212 555 44 33"
    };
    const guncelle = await owner.put(`/api/stores/${storeId}`, yeni);
    assert.equal(guncelle.status, 200);
    assert.equal(guncelle.data.message, "Mağaza bilgileri güncellendi.");

    const panel = (await owner.get(`/api/stores/${storeId}`)).data;
    assert.equal(panel.name, "Oyun Dünyası Güncel", "ad kırpılarak kaydedilir");
    assert.equal(panel.description, "Güncellenen açıklama.");
    assert.equal(panel.contactEmail, "iletisim-guncel@example.com");
    assert.equal(panel.phone, "0212 555 44 33");

    const vitrin = await anon.get(`/api/storefront/stores/${once.slug}`);
    assert.equal(vitrin.status, 200);
    assert.equal(vitrin.data.name, "Oyun Dünyası Güncel", "vitrin yeni adı gösterir");
    assert.equal(vitrin.data.contactEmail, undefined, "iletişim e-postası vitrine sızmaz");

    for (const [alan, deger] of [
      ["phone", "abc"],
      ["contactEmail", "eposta-degil"],
      ["name", ""]
    ] as const) {
      const r = await owner.put(`/api/stores/${storeId}`, { ...yeni, [alan]: deger });
      assert.equal(r.status, 400, `${alan} geçersizse reddedilir`);
    }
    assert.equal((await owner.get(`/api/stores/${storeId}`)).data.name, "Oyun Dünyası Güncel", "reddedilen istek kayıt değiştirmez");

    const teknoloji = new Client(app.base);
    assert.ok((await teknoloji.signIn("teknoloji@donanex.test", DEMO_PASSWORD)).ok);
    const baskaMagaza = (await teknoloji.get("/api/me")).data.stores[0].id;
    assert.equal((await owner.put(`/api/stores/${baskaMagaza}`, yeni)).status, 403, "başka mağazayı güncelleyemez");
    assert.equal((await anon.put(`/api/stores/${storeId}`, yeni)).status, 401);
  } finally {
    await owner.put(`/api/stores/${storeId}`, geriAl);
  }
});

test("mağaza sahibi çalışan ekler ve çıkarır; yetki aynı oturumda hemen değişir", opts, async () => {
  const owner = new Client(app.base);
  assert.ok((await owner.signIn("oyuncu@donanex.test", DEMO_PASSWORD)).ok);
  const storeId = (await owner.get("/api/me")).data.stores[0].id;

  const email = `calisan${Date.now()}@example.com`;
  await anon.post("/api/auth/register", { fullName: "Yeni Çalışan", email, password: "CalisanParola1" });
  const aday = new Client(app.base);
  assert.ok((await aday.signIn(email, "CalisanParola1")).ok);
  assert.equal((await aday.get(`/api/stores/${storeId}/products`)).status, 403, "eklenmeden önce erişemez");

  const erken = await owner.post(`/api/stores/${storeId}/members`, { email, roleCode: "STORE_STAFF" });
  assert.equal(erken.status, 409, "doğrulanmamış adrese yetki verilmez");
  assert.match(erken.data.message, /doğrulanmamış/);
  assert.equal((await aday.get(`/api/stores/${storeId}/products`)).status, 403);

  const posta = await app.outbox.waitFor((m) => m.to === email && m.subject.includes("hoş geldiniz"));
  assert.ok(posta, "kayıt e-postası");
  const jeton = posta.text.match(/#token=([a-f0-9]{64})/)![1];
  assert.equal((await anon.post("/api/auth/email/verify", { token: jeton })).status, 200);

  const ekle = await owner.post(`/api/stores/${storeId}/members`, { email, roleCode: "STORE_STAFF" });
  assert.equal(ekle.status, 200);
  assert.equal(ekle.data.email, email);
  assert.equal(ekle.data.roleCode, "STORE_STAFF");
  assert.equal(ekle.data.removed, false);
  assert.equal(ekle.data.message, "Çalışan eklendi.");

  const liste = (await owner.get(`/api/stores/${storeId}/members`)).data.items;
  assert.equal(liste[0].isOwner, true, "sahip listenin başında");
  assert.equal(liste[0].email, "oyuncu@donanex.test");
  const yeni = liste.find((m: { email: string }) => m.email === email);
  assert.ok(yeni, "yeni çalışan listede");
  assert.equal(yeni.roleCode, "STORE_STAFF");
  assert.equal(yeni.isOwner, false);

  assert.equal((await aday.get(`/api/stores/${storeId}/products`)).status, 200, "yeniden giriş gerekmeden erişir");
  assert.equal((await aday.get(`/api/stores/${storeId}/members`)).status, 403, "çalışan çalışan yönetemez");

  const cikar = await owner.post(`/api/stores/${storeId}/members`, { email, roleCode: "STORE_STAFF", remove: true });
  assert.equal(cikar.status, 200);
  assert.equal(cikar.data.removed, true);
  assert.equal(cikar.data.message, "Çalışan çıkarıldı.");
  assert.equal((await aday.get(`/api/stores/${storeId}/products`)).status, 403, "çıkarılınca erişimi hemen düşer");
  const sonra = (await owner.get(`/api/stores/${storeId}/members`)).data.items;
  assert.ok(!sonra.some((m: { email: string }) => m.email === email));
});

test("çalışan yönetimi kuralları: sahip çıkarılamaz, yönetici rolü atanamaz, bilinmeyen kişi 404, başka mağaza 403", opts, async () => {
  const owner = new Client(app.base);
  assert.ok((await owner.signIn("oyuncu@donanex.test", DEMO_PASSWORD)).ok);
  const storeId = (await owner.get("/api/me")).data.stores[0].id;
  const uye = (yol: string, govde: Record<string, unknown>) => owner.post(yol, govde);

  const sahip = await uye(`/api/stores/${storeId}/members`, { email: "oyuncu@donanex.test", roleCode: "STORE_OWNER", remove: true });
  assert.equal(sahip.status, 409);
  assert.match(sahip.data.message, /sahibi mağazadan çıkarılamaz/);

  const yonetici = await uye(`/api/stores/${storeId}/members`, { email: "musteri@donanex.test", roleCode: "SYSTEM_ADMIN" });
  assert.equal(yonetici.status, 400, "mağaza sahibi kimseyi sistem yöneticisi yapamaz");
  assert.match(yonetici.data.message, /atanamaz/);
  const musteri = new Client(app.base);
  assert.ok((await musteri.signIn("musteri@donanex.test", DEMO_PASSWORD)).ok);
  assert.equal((await musteri.get("/api/admin/users")).status, 403, "reddedilen istek yetki vermez");

  const bilinmeyen = await uye(`/api/stores/${storeId}/members`, { email: `yok${Date.now()}@example.com`, roleCode: "STORE_STAFF" });
  assert.equal(bilinmeyen.status, 404);
  assert.equal((await uye(`/api/stores/${storeId}/members`, { email: "eposta-degil", roleCode: "STORE_STAFF" })).status, 400);

  const teknoloji = new Client(app.base);
  assert.ok((await teknoloji.signIn("teknoloji@donanex.test", DEMO_PASSWORD)).ok);
  const baskaMagaza = (await teknoloji.get("/api/me")).data.stores[0].id;
  assert.equal(
    (await uye(`/api/stores/${baskaMagaza}/members`, { email: "musteri@donanex.test", roleCode: "STORE_STAFF" })).status,
    403,
    "başka mağazaya çalışan ekleyemez"
  );
  assert.equal((await owner.get(`/api/stores/${baskaMagaza}/members`)).status, 403);
  assert.equal(
    (await teknoloji.get(`/api/stores/${baskaMagaza}/members`)).data.items.some(
      (m: { email: string }) => m.email === "musteri@donanex.test"
    ),
    false
  );
  assert.equal((await anon.post(`/api/stores/${storeId}/members`, { email: "musteri@donanex.test" })).status, 401);
});

/* ----------------------------------------------------------- jeton iptali */

test("jeton iptali: yenileme jetonu ailesiyle düşer; bozuk ya da bilinmeyen jeton bir şey söylemez", opts, async () => {
  const client = new Client(app.base);
  assert.ok((await client.signIn("ahmet@donanex.test", DEMO_PASSWORD)).ok);
  const ilk = client.cookies.dnx_rt;
  assert.match(ilk, /^[a-f0-9]{64}$/);

  for (const token of ["kisa", "f".repeat(64), 42]) {
    const r = await new Client(app.base).form("/oauth/revoke", { token: String(token) });
    assert.equal(r.status, 200, "RFC 7009: geçersiz jeton da 200 döner");
    assert.deepEqual(r.data, { revoked: true }, "jetonun var olup olmadığı sızmaz");
  }
  const yenile = () => client.form("/oauth/token", { grant_type: "refresh_token", client_id: "donanex-web" });
  assert.equal((await yenile()).status, 200, "bilinmeyen jetonun iptali gerçek oturuma dokunmaz");
  const guncel = client.cookies.dnx_rt;
  assert.notEqual(guncel, ilk);

  // Jetonu bilen biri (ör. çıkış yapan başka sekme) gövdeyle iptal eder.
  assert.equal((await new Client(app.base).form("/oauth/revoke", { token: guncel })).status, 200);
  assert.equal((await yenile()).status, 401, "iptal edilen jetonla yenilenemez");

  // Çerezdeki jeton: gövde boşsa çerez iptal edilir.
  const ikinci = new Client(app.base);
  assert.ok((await ikinci.signIn("ahmet@donanex.test", DEMO_PASSWORD)).ok);
  const ikinciYenile = () => ikinci.form("/oauth/token", { grant_type: "refresh_token", client_id: "donanex-web" });
  assert.equal((await ikinciYenile()).status, 200);
  const eskiIkinci = ikinci.cookies.dnx_rt;
  assert.equal((await ikinciYenile()).status, 200);
  assert.equal((await ikinci.form("/oauth/revoke", {})).status, 200);
  assert.equal((await ikinciYenile()).status, 401, "çerezdeki jeton iptal edildi");
  const aile = await new Client(app.base).form("/oauth/token", {
    grant_type: "refresh_token",
    client_id: "donanex-web",
    refresh_token: eskiIkinci
  });
  assert.equal(aile.status, 401, "aynı ailenin eski jetonu da düşer");
});

/* ------------------------------------------------ giriş kodu yeniden gönder */

test("giriş kodu yeniden gönderilir: yeni kod gelir, eski kod ölür, deneme sayacı sıfırlanır; sınır ve süre aşımı", opts, async () => {
  const email = `yeniden${Date.now()}@example.com`;
  await anon.post("/api/auth/register", { fullName: "Yeniden Kod", email, password: "YenidenKod12" });
  assert.ok(await app.outbox.waitFor((m) => m.to === email));
  const client = new Client(app.base);
  const { yanit, sira } = await parolaAdimi(client, email, "YenidenKod12");
  const challengeId = yanit.data.challengeId;
  const eskiKod = (await client.loginCode(email, sira))!;
  const dogrula = (code: string) => client.post("/api/auth/sign-in/verify", { challengeId, code });
  const yanlisKod = (k: string) => (k === "000000" ? "111111" : "000000");

  const ilkYanlis = await dogrula(yanlisKod(eskiKod));
  assert.equal(ilkYanlis.status, 401);
  assert.match(ilkYanlis.data.message, /4 deneme/);

  const geri = (sql: string) => app.pool.query(`UPDATE login_challenges SET ${sql} WHERE id = $1`, [challengeId]);
  await geri("last_sent_at = NOW() - INTERVAL '31 seconds'");
  const sira2 = app.outbox.messages.length;
  const yeniden = await client.post("/api/auth/sign-in/resend", { challengeId });
  assert.equal(yeniden.status, 200);
  assert.deepEqual(yeniden.data, { resent: true, retryAfterSeconds: 30 });
  const yeniKod = (await client.loginCode(email, sira2))!;
  assert.match(yeniKod, /^\d{6}$/);
  const satir = (await app.pool.query("SELECT sends, attempts FROM login_challenges WHERE id = $1", [challengeId])).rows[0];
  assert.equal(satir.sends, 2);
  assert.equal(satir.attempts, 0, "yeni kodda deneme hakkı yenilenir");

  const hemen = await client.post("/api/auth/sign-in/resend", { challengeId });
  assert.equal(hemen.status, 409, "yeni gönderimden sonra yine beklemek gerekir");
  assert.match(hemen.data.message, /(29|30) saniye/);

  if (eskiKod !== yeniKod) {
    const eski = await dogrula(eskiKod);
    assert.equal(eski.status, 401, "eski kod artık geçmez");
    assert.match(eski.data.message, /4 deneme/, "sayaç sıfırlandığı için yine 4 hak kalır");
  }

  await geri("sends = 5, last_sent_at = NOW() - INTERVAL '1 minute'");
  const sinir = await client.post("/api/auth/sign-in/resend", { challengeId });
  assert.equal(sinir.status, 409);
  assert.match(sinir.data.message, /en fazla kod gönderildi/);

  await geri("sends = 1, expires_at = NOW() - INTERVAL '1 second'");
  const suresi = await client.post("/api/auth/sign-in/resend", { challengeId });
  assert.equal(suresi.status, 401, "süresi dolan girişe kod gönderilmez");
  assert.match(suresi.data.message, /süresi doldu/);

  await geri("expires_at = NOW() + INTERVAL '5 minutes'");
  const gec = await dogrula(yeniKod);
  assert.equal(gec.status, 200, "yeniden gönderilen kodla giriş yapılır");
  assert.equal(gec.data.user.email, email);
});

/* ------------------------------------------------ takip kodu kalıcılığı */

test("takip kodu şifreli saklanır; geçmişte ve detayda aynı kalır; takip sorgusu bulur", opts, async () => {
  const product = await firstProduct(2);
  const buyer = new Client(app.base);
  await buyer.signIn("musteri@donanex.test", DEMO_PASSWORD);
  await buyer.post("/api/cart/items", { productId: product.id, quantity: 1 });
  const order = await buyer.post("/api/orders", checkout());
  const { orderId, orderNumber, trackingCode } = order.data;
  assert.match(trackingCode, /^[a-f0-9]{64}$/);

  // Veritabanı: açık kod yok (şifreli), özet de yerinde.
  const kayit = await app.pool.query("SELECT tracking_code_enc, tracking_code_hash FROM orders WHERE id = $1", [orderId]);
  assert.ok(String(kayit.rows[0].tracking_code_enc).startsWith("enc:"), "kod şifreli saklanır");
  assert.ok(!String(kayit.rows[0].tracking_code_enc).includes(trackingCode));
  assert.match(kayit.rows[0].tracking_code_hash, /^[a-f0-9]{64}$/);

  // Detay (kimlik ve numara ile) ve geçmiş aynı kodu verir; tekrar okununca değişmez.
  for (let i = 0; i < 2; i++) {
    assert.equal((await buyer.get(`/api/me/orders/${orderId}`)).data.trackingCode, trackingCode);
    assert.equal((await buyer.get(`/api/me/orders/${orderNumber}`)).data.trackingCode, trackingCode);
    const liste = await buyer.get("/api/me/orders?pageSize=50");
    assert.equal(liste.data.items.find((o: { id: string }) => o.id === orderId).trackingCode, trackingCode);
  }
  assert.equal("trackingCodeEnc" in (await buyer.get(`/api/me/orders/${orderId}`)).data, false);

  // Takip sayfası: kodla bulunur; yapıştırmadan gelen boşluk/büyük harf bozmaz; yanıtta kod dönmez.
  const bulunan = await anon.post("/api/orders/track", { orderNumber, trackingCode });
  assert.equal(bulunan.status, 200);
  assert.equal(bulunan.data.orderNumber, orderNumber);
  assert.equal("trackingCode" in bulunan.data, false);
  const bozuk = await anon.post("/api/orders/track", {
    orderNumber: ` ${orderNumber.toLowerCase()} `,
    trackingCode: ` ${trackingCode.toUpperCase().slice(0, 32)}\n${trackingCode.toUpperCase().slice(32)} `
  });
  assert.equal(bozuk.status, 200, "boşluklu/büyük harfli kopya yine bulunur");

  // Eski sipariş (açık kod hiç saklanmamış): kayıt durur, takip özetle sürer, kod gösterilmez.
  await app.pool.query("UPDATE orders SET tracking_code_enc = NULL WHERE id = $1", [orderId]);
  assert.equal((await buyer.get(`/api/me/orders/${orderId}`)).data.trackingCode, null);
  assert.equal((await anon.post("/api/orders/track", { orderNumber, trackingCode })).status, 200);
});

/* ------------------------------------------------ kategori ve marka kimliği */

test("ürün: var olmayan ya da bozuk kategori ve marka kimliği 500 değil 400 döner", opts, async () => {
  const { magazaci, storeId, urun, govde } = await denemeUrunu();
  for (const alan of ["categoryId", "brandId"]) {
    for (const deger of [crypto.randomUUID(), "bozuk"]) {
      const ekle = await magazaci.post(`/api/stores/${storeId}/products`, { ...govde, sku: `K-${Date.now()}`, [alan]: deger });
      assert.equal(ekle.status, 400, `ekleme ${alan}=${deger}`);
      const guncelle = await magazaci.put(`/api/stores/${storeId}/products/${urun.id}`, { ...govde, [alan]: deger });
      assert.equal(guncelle.status, 400, `güncelleme ${alan}=${deger}`);
    }
  }
});

/* ------------------------------------------------ mağaza yalıtımı (tarama) */

/*
 * Dosyanın SONUNDA durur: yukarıdaki testlerin başka mağazalarda açtığı gerçek
 * kayıtları kullanır. Saldırgan kendi mağazasının adresi altında başka
 * mağazanın kimliklerini dener; izin denetimi geçer, sahiplik geçmemelidir.
 */
test("mağaza yalıtımı: iç içe kimlik alan hiçbir uç başka mağazanın kaydını okutmaz ya da değiştirtmez", opts, async () => {
  const saldirgan = new Client(app.base);
  assert.ok((await saldirgan.signIn("oyuncu@donanex.test", DEMO_PASSWORD)).ok);
  const kendi = (await saldirgan.get("/api/me")).data.stores[0].id as string;
  const yol = `/api/stores/${kendi}`;

  const eksik: string[] = [];
  const birini = async (ad: string, sql: string) => {
    const satir = (await app.pool.query(sql, [kendi])).rows[0];
    if (!satir) eksik.push(ad);
    return (satir ?? { id: crypto.randomUUID(), reference: "YOK", ek: crypto.randomUUID() }) as Row;
  };
  const yabanci = (tablo: string) => `SELECT * FROM ${tablo} WHERE store_id <> $1 ORDER BY id LIMIT 1`;

  const urun = (await birini("ürün", yabanci("products"))).id;
  const paket = (await birini("paket", yabanci("order_packages"))).id;
  const tedarikci = (await birini("tedarikçi", yabanci("suppliers"))).id;
  const kabul = (await birini("mal kabul", yabanci("goods_receipts"))).reference;
  const po = await birini("satın alma siparişi", yabanci("purchase_orders"));
  const kupon = (await birini("kupon", yabanci("coupons"))).id;
  const iade = (await birini("iade", yabanci("return_requests"))).reference;
  const garanti = (await birini("garanti", yabanci("warranty_claims"))).reference;
  const talep = (await birini("destek talebi", yabanci("support_tickets"))).id;
  const ek = await birini(
    "talep eki",
    "SELECT a.ticket_id AS id, a.id AS ek FROM support_attachments a JOIN support_tickets t ON t.id = a.ticket_id WHERE t.store_id IS DISTINCT FROM $1 LIMIT 1"
  );
  const yorum = (
    await birini("yorum", "SELECT r.id FROM product_reviews r JOIN products p ON p.id = r.product_id WHERE p.store_id <> $1 LIMIT 1")
  ).id;
  assert.deepEqual(eksik, [], "tarama için her türden bir yabancı kayıt olmalı");

  const fotograf = async () =>
    JSON.stringify(
      (
        await app.pool.query(
          `SELECT (SELECT row_to_json(x) FROM products x WHERE id = $1) AS urun,
                  (SELECT row_to_json(x) FROM order_packages x WHERE id = $2) AS paket,
                  (SELECT row_to_json(x) FROM suppliers x WHERE id = $3) AS tedarikci,
                  (SELECT row_to_json(x) FROM purchase_orders x WHERE id = $4) AS po,
                  (SELECT row_to_json(x) FROM coupons x WHERE id = $5) AS kupon,
                  (SELECT row_to_json(x) FROM return_requests x WHERE reference = $6) AS iade,
                  (SELECT row_to_json(x) FROM warranty_claims x WHERE reference = $7) AS garanti,
                  (SELECT row_to_json(x) FROM support_tickets x WHERE id = $8) AS talep`,
          [urun, paket, tedarikci, po.id, kupon, iade, garanti, talep]
        )
      ).rows[0]
    );
  const once = await fotograf();

  const urunGovde = { name: "Ele geçirildi", description: "x", price: "1.00", stock: 1, sku: `X-${Date.now()}`, imageUrl: "/images/urunler/ssd.png", status: "active" };
  const poGovde = { supplierId: tedarikci, items: [{ productId: urun, quantity: 1, unitCost: "1" }] };
  const denemeler: [string, () => Promise<{ status: number; data: any }>][] = [
    ["GET ürün", () => saldirgan.get(`${yol}/products/${urun}`)],
    ["PUT ürün", () => saldirgan.put(`${yol}/products/${urun}`, urunGovde)],
    ["PATCH ürün durumu", () => saldirgan.patch(`${yol}/products/${urun}/status`, { status: "archived" })],
    ["DELETE ürün", () => saldirgan.delete(`${yol}/products/${urun}`)],
    ["GET stok hareketleri", () => saldirgan.get(`${yol}/products/${urun}/stock-movements`)],
    ["GET fiyat geçmişi", () => saldirgan.get(`${yol}/products/${urun}/price-history`)],
    ["GET maliyet geçmişi", () => saldirgan.get(`${yol}/products/${urun}/cost-history`)],
    ["GET varyantlar", () => saldirgan.get(`${yol}/products/${urun}/variants`)],
    ["POST varyant grubu", () => saldirgan.post(`${yol}/products/${urun}/variant-group`, { name: "X", axes: ["Renk"], options: { Renk: "Mavi" } })],
    ["POST varyant", () => saldirgan.post(`${yol}/products/${urun}/variants`, { ...urunGovde, options: { Renk: "Mavi" } })],
    ["PUT varyant", () => saldirgan.put(`${yol}/products/${urun}/variant`, { options: { Renk: "Mavi" } })],
    ["GET paket", () => saldirgan.get(`${yol}/orders/${paket}`)],
    ["PATCH paket durumu", () => saldirgan.patch(`${yol}/orders/${paket}/status`, { status: "cancelled" })],
    ["PATCH kargo", () => saldirgan.patch(`${yol}/orders/${paket}/shipping`, { carrier: "X", trackingNumber: "1" })],
    ["PATCH tedarikçi", () => saldirgan.patch(`${yol}/suppliers/${tedarikci}`, { name: "Ele geçirildi" })],
    ["GET mal kabul", () => saldirgan.get(`${yol}/goods-receipts/${kabul}`)],
    ["GET satın alma", () => saldirgan.get(`${yol}/purchase-orders/${po.reference}`)],
    ["GET satın alma PDF", () => saldirgan.get(`${yol}/purchase-orders/${po.id}/pdf`)],
    ["PUT satın alma", () => saldirgan.put(`${yol}/purchase-orders/${po.id}`, poGovde)],
    ["POST satın alma durumu", () => saldirgan.post(`${yol}/purchase-orders/${po.id}/status`, { status: "cancelled" })],
    ["POST satın alma onayı", () => saldirgan.post(`${yol}/purchase-orders/${po.id}/approve`, {})],
    ["POST satın alma gönder", () => saldirgan.post(`${yol}/purchase-orders/${po.id}/send`, {})],
    ["PATCH kupon", () => saldirgan.patch(`${yol}/coupons/${kupon}`, { active: false })],
    ["GET iade", () => saldirgan.get(`${yol}/returns/${iade}`)],
    ["POST iade kararı", () => saldirgan.post(`${yol}/returns/${iade}/decision`, { decision: "approve" })],
    ["POST iade tamamla", () => saldirgan.post(`${yol}/returns/${iade}/complete`, { items: [] })],
    ["GET garanti", () => saldirgan.get(`${yol}/warranty-claims/${garanti}`)],
    ["POST garanti kararı", () => saldirgan.post(`${yol}/warranty-claims/${garanti}/decision`, { decision: "approve" })],
    ["POST garanti sonucu", () => saldirgan.post(`${yol}/warranty-claims/${garanti}/resolve`, { resolution: "refunded" })],
    ["GET talep", () => saldirgan.get(`${yol}/tickets/${talep}`)],
    ["PUT talep", () => saldirgan.put(`${yol}/tickets/${talep}`, { status: "closed", reply: "x" })],
    ["GET talep eki", () => saldirgan.get(`${yol}/tickets/${ek.id}/ekler/${ek.ek}`)],
    ["POST yorum yanıtı", () => saldirgan.post(`${yol}/reviews/${yorum}/reply`, { body: "Rakip yanıtı." })],
    ["POST talep eki", () => saldirgan.upload(`${yol}/tickets/${talep}/ekler`, GECERLI_PNG, "image/png")]
  ];

  const sizan: string[] = [];
  for (const [ad, dene] of denemeler) {
    const yanit = await dene();
    // Başarılı ama BOŞ liste sızıntı değildir; dolu yanıt ya da yazma başarısı sızıntıdır.
    const bos = ad.startsWith("GET") && yanit.status === 200 && Array.isArray(yanit.data?.items) && yanit.data.items.length === 0;
    if (yanit.status >= 500 || (yanit.status < 400 && !bos)) sizan.push(`${ad}: ${yanit.status}`);
  }
  assert.deepEqual(sizan, []);
  assert.equal(await fotograf(), once, "yabancı kayıtlar değişmedi");

  // Bildirim ucu "bulunamadı" demeyebilir; ölçüt yabancı satırın okunmamış kalması.
  const bildirim = (
    await app.pool.query("SELECT id FROM notifications WHERE scope = 'store' AND scope_id <> $1 AND read_at IS NULL LIMIT 1", [kendi])
  ).rows[0];
  assert.ok(bildirim, "yabancı okunmamış bildirim olmalı");
  await saldirgan.post(`${yol}/notifications/${bildirim.id}/read`, {});
  assert.equal((await app.pool.query("SELECT read_at FROM notifications WHERE id = $1", [bildirim.id])).rows[0].read_at, null);
});
