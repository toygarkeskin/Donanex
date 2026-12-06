"use strict";

/**
 * Arama motoru dosyaları: robots.txt, sitemap.xml, llms.txt.
 * Asıl sınanan: harita YALNIZ yayındaki içeriği taşır; taslak ürün girmez.
 */
import test from "node:test";
import assert from "node:assert/strict";

import { enabled, skip, startHarness, Client, DEMO_PASSWORD } from "./helpers";

const opts = { skip };
type Harness = Awaited<ReturnType<typeof startHarness>>;

let app: Harness;
let magazaci: Client;
let storeId: string;

test.before(async () => {
  if (!enabled) return;
  app = await startHarness();
  magazaci = new Client(app.base);
  assert.ok((await magazaci.signIn("teknoloji@donanex.test", DEMO_PASSWORD)).ok);
  storeId = (await magazaci.get("/api/me")).data.stores[0].id;
});

test.after(async () => {
  if (app) await app.stop();
});

const metin = async (yol: string) => {
  const res = await fetch(`${app.base}${yol}`);
  return { status: res.status, type: res.headers.get("content-type") ?? "", body: await res.text() };
};

test("robots.txt: düz metin, kişisel alanlar kapalı, harita adresi mutlak", opts, async () => {
  const res = await metin("/robots.txt");
  assert.equal(res.status, 200);
  assert.match(res.type, /^text\/plain/);
  assert.ok(res.body.includes("Disallow: /yonetim") && res.body.includes("Disallow: /hesabim"));
  assert.ok(res.body.includes("Sitemap: http://localhost:8090/sitemap.xml"));
});

test("llms.txt: markdown başlığıyla düz metin döner", opts, async () => {
  const res = await metin("/llms.txt");
  assert.equal(res.status, 200);
  assert.match(res.type, /^text\/plain/);
  assert.match(res.body, /^# Donanex/);
});

test("sitemap.xml: yalnız yayındaki ürünü içerir; taslak girmez, yayına alınınca girer, arşivlenince çıkar", opts, async () => {
  const ad = `Harita Deneme ${Date.now()}`;
  const taslak = await magazaci.post(`/api/stores/${storeId}/products`, {
    name: ad,
    description: "Site haritası denemesi.",
    price: "99.90",
    stock: 3,
    imageUrl: "/images/urun-gorseli-yok.svg",
    status: "draft"
  });
  assert.equal(taslak.status, 201, JSON.stringify(taslak.data));

  const slug = (await magazaci.get(`/api/stores/${storeId}/products?pageSize=100&q=${encodeURIComponent(ad)}`)).data.items[0].slug as string;

  let harita = await metin("/sitemap.xml");
  assert.equal(harita.status, 200);
  assert.match(harita.type, /^application\/xml/);
  assert.ok(!harita.body.includes(`/${slug}<`), "taslak haritada yok");

  assert.equal((await magazaci.patch(`/api/stores/${storeId}/products/${taslak.data.id}/status`, { status: "active" })).status, 200);
  harita = await metin("/sitemap.xml");
  assert.ok(harita.body.includes(`/${slug}</loc>`), "yayına alınan ürün haritada");
  assert.ok(harita.body.includes("<loc>http://localhost:8090/urunler</loc>"));
  assert.ok(harita.body.includes("<loc>http://localhost:8090/sss</loc>"));
  assert.ok(!harita.body.includes("/yonetim") && !harita.body.includes("/sepet") && !harita.body.includes("/hesabim"));

  await magazaci.patch(`/api/stores/${storeId}/products/${taslak.data.id}/status`, { status: "draft" });
  harita = await metin("/sitemap.xml");
  assert.ok(!harita.body.includes(`/${slug}</loc>`), "taslağa alınan ürün haritadan çıkar");
});

test("sitemap.xml: tüm adresler tek kaynaktan (PUBLIC_URL) mutlak ve iyi biçimlidir", opts, async () => {
  const { body } = await metin("/sitemap.xml");
  const adresler = [...body.matchAll(/<loc>([^<]+)<\/loc>/g)].map((m) => m[1]);
  assert.ok(adresler.length > 12, "bilgi sayfaları + demo katalog");
  for (const a of adresler) assert.ok(a.startsWith("http://localhost:8090/"), a);
  assert.equal(new Set(adresler).size, adresler.length, "yinelenen adres yok");
  assert.ok(adresler.some((a) => /\/markalar\//.test(a)) && adresler.some((a) => /\/magazalar\//.test(a)));
});

test("bilinmeyen API yolu 404 JSON; kök dosyalar API sınırlayıcısı altında", opts, async () => {
  const res = await fetch(`${app.base}/api/yok-boyle-bir-sey`);
  assert.equal(res.status, 404);
  assert.equal(((await res.json()) as { error: string }).error, "not_found");
});
