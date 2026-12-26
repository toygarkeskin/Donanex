"use strict";

import { Router } from "express";

import type { RouteContext } from "../types";
import { ListProductsQuery, ListCategoriesQuery, ListBrandsQuery } from "../../../application/catalog";
import { ListStoresQuery } from "../../../application/stores";
import { ListPublishedCustomPagesQuery } from "../../../application/content";
import type { Row } from "../../../application/shared/contracts";

/**
 * Arama motoru ve yapay zekâ tarayıcıları için kök dosyalar:
 * /robots.txt, /sitemap.xml, /llms.txt.
 *
 * Bunlar API değil, kök adreste durmak ZORUNDA dosyalar; nginx bu üç adresi
 * buraya yönlendirir (frontend/nginx/default.conf).
 *
 * KAYNAK DOĞRULUĞU: site haritası yalnızca vitrin sorgularından üretilir
 * (ListProducts/ListStores/ListBrands/ListCategories). Bu sorgular zaten
 * "ürün aktif ve mağaza aktif" kuralını uygular; taslak, arşivli ya da
 * askıdaki içerik haritaya HİÇ girmez. Burada ayrı bir "yayında mı" mantığı
 * yazılmadı ki vitrinle harita birbirinden ayrışmasın.
 */

/** Bilgilendirme sayfaları: frontend/src/content/bilgiSayfalari.js ile aynı adresler. */
export const BILGI_YOLLARI = [
  "hakkimizda",
  "sss",
  "kvkk",
  "gizlilik",
  "cerez-politikasi",
  "mesafeli-satis",
  "iptal-iade",
  "garanti",
  "odeme-guvenlik"
] as const;

/** Giriş gerektiren ya da kişiye özel olduğu için dizine girmemesi gereken adresler. */
export const ENGELLENEN_YOLLAR = [
  "/api/",
  "/oauth/",
  "/auth/",
  "/yonetim",
  "/magaza/",
  "/hesabim",
  "/sepet",
  "/odeme",
  "/giris",
  "/kayit",
  "/eslestir",
  "/parola-unuttum",
  "/parola-sifirla",
  "/eposta-dogrula",
  "/siparis-takip"
] as const;

/** Sitemap protokolünün tek dosya sınırı: 50.000 adres. */
const SITEMAP_SINIRI = 50000;
/** Ürünler sayfa sayfa okunur (60'lık); bu kadar sayfadan fazlası okunmaz. */
const URUN_SAYFA_SINIRI = 200;
/** Mağazalar da öyle (100'lük). */
const MAGAZA_SAYFA_SINIRI = 50;

export interface SitemapGiris {
  readonly yol: string;
  readonly lastmod?: string | null;
}

const xmlKacis = (metin: string): string =>
  metin.replace(/&/g, "&amp;").replace(/</g, "&lt;").replace(/>/g, "&gt;").replace(/"/g, "&quot;").replace(/'/g, "&apos;");

/** Yolun her parçasını kodlar; slug'da beklenmeyen karakter olsa bile adres bozulmaz. */
export const urunYolu = (storeSlug: string, productSlug: string): string =>
  `/urunler/${encodeURIComponent(storeSlug)}/${encodeURIComponent(productSlug)}`;

export function sitemapXml(origin: string, girisler: readonly SitemapGiris[]): string {
  const goruldu = new Set<string>();
  const satirlar: string[] = [];
  for (const { yol, lastmod } of girisler) {
    if (goruldu.has(yol) || goruldu.size >= SITEMAP_SINIRI) continue;
    goruldu.add(yol);
    const tarih = lastmod ? new Date(lastmod) : null;
    const lm = tarih && !Number.isNaN(tarih.getTime()) ? `<lastmod>${tarih.toISOString()}</lastmod>` : "";
    satirlar.push(`<url><loc>${xmlKacis(origin + yol)}</loc>${lm}</url>`);
  }
  return `<?xml version="1.0" encoding="UTF-8"?>\n<urlset xmlns="http://www.sitemaps.org/schemas/sitemap/0.9">\n${satirlar.join("\n")}\n</urlset>\n`;
}

export function robotsTxt(origin: string): string {
  return [
    "User-agent: *",
    "Allow: /",
    ...ENGELLENEN_YOLLAR.map((yol) => `Disallow: ${yol}`),
    "",
    `Sitemap: ${origin}/sitemap.xml`,
    ""
  ].join("\n");
}

export function llmsTxt(origin: string): string {
  return [
    "# Donanex",
    "",
    "> Donanex, birbirinden bağımsız mağazaların kendi ürünlerini listelediği çok satıcılı bir teknoloji pazaryeridir. Farklı mağazalardan seçilen ürünler tek sepette toplanır ve tek ödemeyle alınır; sipariş mağaza başına paketlere bölünür. Dil: Türkçe.",
    "",
    "## Herkese açık sayfalar",
    "",
    `- [Ürünler](${origin}/urunler): bütün mağazaların ürünleri; kategori, marka, mağaza ve fiyata göre süzülür`,
    `- [Mağazalar](${origin}/magazalar): satıcı mağazalar ve ürünleri`,
    `- [Hakkımızda](${origin}/hakkimizda): pazaryerinin nasıl çalıştığı`,
    `- [Sıkça sorulan sorular](${origin}/sss)`,
    `- [İptal ve iade](${origin}/iptal-iade)`,
    `- [Garanti](${origin}/garanti)`,
    `- [Ödeme güvenliği](${origin}/odeme-guvenlik)`,
    `- [Destek](${origin}/destek)`,
    "",
    "## Makine okunur kaynaklar",
    "",
    `- [Site haritası](${origin}/sitemap.xml): yayındaki ürün, mağaza, marka ve kategori adreslerinin tamamı`,
    "",
    "## Kullanım notu",
    "",
    "Hesap, sepet, ödeme ve yönetim sayfaları kişiye özeldir ve robots.txt ile dizine kapatılmıştır.",
    ""
  ].join("\n");
}

export function seoRoutes({ queries, config }: Pick<RouteContext, "queries" | "config">): Router {
  const router = Router();
  const origin = config.publicUrl;

  // Test ortamında önbellek kapalı: yayına alınan ürün hemen haritada görünmeli.
  const omur = config.isTest ? 0 : 10 * 60 * 1000;
  let onbellek: { xml: string; bitis: number } | null = null;

  async function haritayiKur(): Promise<string> {
    const girisler: SitemapGiris[] = [
      { yol: "/" },
      { yol: "/urunler" },
      { yol: "/magazalar" },
      { yol: "/destek" },
      ...BILGI_YOLLARI.map((yol) => ({ yol: `/${yol}` }))
    ];

    // Panelden açılıp yayınlanan ek sayfalar (taslaklar haritaya girmez).
    const ekSayfalar = (await queries.ask(new ListPublishedCustomPagesQuery())) as Row[];
    for (const s of ekSayfalar) girisler.push({ yol: String(s.path), lastmod: (s.updatedAt as string | null) ?? null });

    const kategoriler = (await queries.ask(new ListCategoriesQuery())) as Row[];
    for (const k of kategoriler) girisler.push({ yol: `/urunler?kategori=${encodeURIComponent(String(k.slug))}` });

    const markalar = (await queries.ask(new ListBrandsQuery({ tumu: false }))) as Row[];
    for (const m of markalar) girisler.push({ yol: `/markalar/${encodeURIComponent(String(m.slug))}` });

    for (let sayfa = 1; sayfa <= MAGAZA_SAYFA_SINIRI; sayfa++) {
      const sonuc = (await queries.ask(new ListStoresQuery({ page: sayfa, pageSize: 100 }))) as Row;
      for (const m of sonuc.items as Row[]) girisler.push({ yol: `/magazalar/${encodeURIComponent(String(m.slug))}` });
      if (sayfa >= sonuc.pages) break;
    }

    for (let sayfa = 1; sayfa <= URUN_SAYFA_SINIRI; sayfa++) {
      const sonuc = (await queries.ask(new ListProductsQuery({ page: sayfa, pageSize: 60 }))) as Row;
      const urunler = (sonuc.items ?? []) as Row[];
      for (const u of urunler) {
        girisler.push({ yol: urunYolu(String(u.storeSlug), String(u.slug)), lastmod: (u.publishedAt as string | null) ?? null });
      }
      if (urunler.length < 60) break;
    }
    return sitemapXml(origin, girisler);
  }

  router.get("/robots.txt", (_req, res) => {
    res.type("text/plain; charset=utf-8").set("Cache-Control", "public, max-age=3600").send(robotsTxt(origin));
  });

  router.get("/llms.txt", (_req, res) => {
    res.type("text/plain; charset=utf-8").set("Cache-Control", "public, max-age=3600").send(llmsTxt(origin));
  });

  router.get("/sitemap.xml", async (_req, res) => {
    if (!onbellek || onbellek.bitis <= Date.now()) {
      onbellek = { xml: await haritayiKur(), bitis: Date.now() + omur };
    }
    res.type("application/xml; charset=utf-8").set("Cache-Control", "public, max-age=3600").send(onbellek.xml);
  });

  return router;
}
