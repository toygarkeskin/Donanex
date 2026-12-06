"use strict";

import test from "node:test";
import assert from "node:assert/strict";

import { sitemapXml, robotsTxt, llmsTxt, urunYolu, ENGELLENEN_YOLLAR, BILGI_YOLLARI } from "../../src/presentation/http/routes/seo.routes";

test("sitemap: adresler kaçışlanır, yinelenenler atılır, geçersiz tarih yazılmaz", () => {
  const xml = sitemapXml("https://ornek.test", [
    { yol: "/urunler?kategori=a&b" },
    { yol: "/urunler?kategori=a&b" },
    { yol: "/x", lastmod: "2026-01-02T03:04:05.000Z" },
    { yol: "/y", lastmod: "bozuk-tarih" }
  ]);
  assert.match(xml, /^<\?xml version="1.0" encoding="UTF-8"\?>/);
  assert.equal(xml.match(/<url>/g)?.length, 3, "yinelenen tek kez");
  assert.ok(xml.includes("<loc>https://ornek.test/urunler?kategori=a&amp;b</loc>"));
  assert.ok(xml.includes("<lastmod>2026-01-02T03:04:05.000Z</lastmod>"));
  assert.ok(!xml.includes("bozuk-tarih") && !xml.includes("Invalid"));
});

test("ürün adresi: slug'daki özel karakterler kodlanır", () => {
  assert.equal(urunYolu("mağaza", "a b/c"), "/urunler/ma%C4%9Faza/a%20b%2Fc");
});

test("robots.txt: kişisel alanlar kapalı, herkese açık içerik açık, harita adresi var", () => {
  const txt = robotsTxt("https://ornek.test");
  assert.match(txt, /^User-agent: \*\nAllow: \/\n/);
  for (const yol of ENGELLENEN_YOLLAR) assert.ok(txt.includes(`Disallow: ${yol}\n`), yol);
  for (const yol of ["/yonetim", "/hesabim", "/sepet", "/odeme", "/api/"]) assert.ok(txt.includes(`Disallow: ${yol}`));
  assert.ok(!/Disallow: \/urunler/.test(txt) && !/Disallow: \/sss/.test(txt));
  assert.ok(txt.trimEnd().endsWith("Sitemap: https://ornek.test/sitemap.xml"));
});

test("llms.txt: dizine kapalı sayfaları önermez, yalnız mutlak adres verir", () => {
  const txt = llmsTxt("https://ornek.test");
  assert.match(txt, /^# Donanex\n/);
  assert.ok(txt.includes("(https://ornek.test/urunler)"));
  for (const yol of ["/sepet", "/odeme", "/hesabim", "/yonetim"]) assert.ok(!txt.includes(`https://ornek.test${yol})`), yol);
  assert.equal(BILGI_YOLLARI.length, 9);
});
