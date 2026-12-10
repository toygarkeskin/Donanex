// @vitest-environment jsdom
// Arama motoru etiketleri (kanonik adres, dizin dışı tutma, sosyal etiketler, JSON-LD), gösterge hesapları ve hesap rotaları.
import { describe, it, expect, beforeEach, afterEach, vi } from "vitest";
import { mount } from "@vue/test-utils";
import { nextTick, reactive } from "vue";
import { routeLocationKey } from "vue-router";
import { seri, egilim, sonHafta } from "../src/lib/gosterge";
import { useHesapRotalari } from "../src/lib/hesapRotalari";

const meta = (secici) => document.head.querySelector(secici)?.getAttribute("content") ?? null;
const ozellik = (ad) => meta(`meta[property="${ad}"]`);
const ad = (isim) => meta(`meta[name="${isim}"]`);
const adrese = (yol) => window.history.replaceState(null, "", yol);
let sb;

beforeEach(async () => {
  document.head.innerHTML = "";
  document.title = "";
  adrese("/");
  vi.resetModules();
  vi.stubEnv("VITE_SITE_URL", "https://donanex.com/");
  sb = await import("../src/lib/sayfaBilgisi");
});
afterEach(() => {
  vi.unstubAllEnvs();
});

describe("Sayfa başlığı ve açıklaması", () => {
  it("başlık site adıyla birleşir; boş ya da metin olmayan başlıkta yalnızca site adı kalır", () => {
    sb.basligiAyarla("  Ekran kartları  ");
    expect(document.title).toBe("Ekran kartları — Donanex");
    for (const bos of ["", "   ", undefined, null, 42]) {
      sb.basligiAyarla(bos);
      expect(document.title).toBe("Donanex");
    }
  });

  it("açıklama etiketini bir kez oluşturur, sonra günceller; boşsa tanıtım cümlesi, uzunsa 160 karakter", () => {
    sb.aciklamayiAyarla("  Ekran kartı fırsatları  ");
    expect(document.head.querySelectorAll('meta[name="description"]')).toHaveLength(1);
    expect(ad("description")).toBe("Ekran kartı fırsatları");

    sb.aciklamayiAyarla("");
    expect(document.head.querySelectorAll('meta[name="description"]')).toHaveLength(1);
    expect(ad("description")).toMatch(/^Donanex — çok satıcılı teknoloji mağazası/);

    sb.aciklamayiAyarla("a".repeat(200));
    expect(ad("description")).toBe("a".repeat(160));
  });
});

describe("Kanonik adres ve arama sonucu sayfaları", () => {
  it("sondaki eğik çizgiyi atar, kökü korur; yalnızca ürün listesindeki kategori parametresi kalır", () => {
    expect(sb.kanonikAdres("/")).toBe("https://donanex.com/");
    expect(sb.kanonikAdres("/magazalar/")).toBe("https://donanex.com/magazalar");
    expect(sb.kanonikAdres("/magazalar//")).toBe("https://donanex.com/magazalar");
    expect(sb.kanonikAdres("/urunler/", "?kategori=ekran-karti&sayfa=2&siralama=fiyat&ara=rtx")).toBe(
      "https://donanex.com/urunler?kategori=ekran-karti"
    );
    expect(sb.kanonikAdres("/urunler", "?sayfa=2")).toBe("https://donanex.com/urunler");
    expect(sb.kanonikAdres("/magaza/oyuncu", "?kategori=ekran-karti")).toBe("https://donanex.com/magaza/oyuncu");
  });

  it("site adresi verilmemişse sayfanın kendi kökünü kullanır", async () => {
    vi.stubEnv("VITE_SITE_URL", "");
    vi.resetModules();
    const yeni = await import("../src/lib/sayfaBilgisi");
    expect(yeni.kanonikAdres("/sss")).toBe(`${window.location.origin}/sss`);
  });

  it("arama, sayfalama ve sıralama parametreleri arama sonucu sayılır; kategori sayılmaz", () => {
    for (const anahtar of ["ara", "q", "sayfa", "siralama", "sort", "page"]) {
      expect(sb.aramaSonucuMu(`?${anahtar}=1`)).toBe(true);
    }
    expect(sb.aramaSonucuMu("?kategori=ekran-karti")).toBe(false);
    expect(sb.aramaSonucuMu("")).toBe(false);
    expect(sb.aramaSonucuMu("?kategori=x&sayfa=2")).toBe(true);
  });
});

describe("Sayfa kimliği: canonical, Open Graph, X ve robots", () => {
  it("bütün etiketleri bir kez yazar; görsel yoksa marka görseli mutlak adresle gelir", () => {
    adrese("/urunler/?kategori=ssd&sayfa=3");
    sb.sayfayiTanimla("SSD'ler", "Hızlı depolama");
    sb.sayfayiTanimla("SSD'ler", "Hızlı depolama");

    const linkler = document.head.querySelectorAll('link[rel="canonical"]');
    expect(linkler).toHaveLength(1);
    expect(linkler[0].getAttribute("href")).toBe("https://donanex.com/urunler?kategori=ssd");
    expect(document.head.querySelectorAll('meta[property="og:title"]')).toHaveLength(1);

    expect(ozellik("og:title")).toBe("SSD'ler — Donanex");
    expect(ozellik("og:description")).toBe("Hızlı depolama");
    expect(ozellik("og:url")).toBe("https://donanex.com/urunler?kategori=ssd");
    expect(ozellik("og:type")).toBe("website");
    expect(ozellik("og:locale")).toBe("tr_TR");
    expect(ozellik("og:image")).toBe("https://donanex.com/images/paylasim.png");
    expect(ad("twitter:title")).toBe("SSD'ler — Donanex");
    expect(ad("twitter:description")).toBe("Hızlı depolama");
    expect(ad("twitter:card")).toBe("summary_large_image");
    expect(ad("twitter:image")).toBe("https://donanex.com/images/paylasim.png");
    expect(ad("robots")).toBeNull();
  });

  it("sayfanın görseli ve türü verilirse onları yazar; göreli görsel mutlağa çevrilir", () => {
    sb.sayfaKimliginiYaz({ gorsel: "/uploads/rtx.webp", tur: "product" });
    expect(ozellik("og:image")).toBe("https://donanex.com/uploads/rtx.webp");
    expect(ozellik("og:type")).toBe("product");

    sb.sayfaKimliginiYaz({ gorsel: "https://cdn.example.com/a.png" });
    expect(ozellik("og:image")).toBe("https://cdn.example.com/a.png");
    expect(ad("twitter:image")).toBe("https://cdn.example.com/a.png");
  });

  it("dizin dışı sayfa robots etiketi alır; tekrar dizine girince etiket kalkar", () => {
    sb.sayfaKimliginiYaz({ indeksle: false });
    expect(ad("robots")).toBe("noindex, nofollow");
    sb.sayfaKimliginiYaz({ indeksle: true });
    expect(ad("robots")).toBeNull();
    expect(document.head.querySelector('meta[name="robots"]')).toBeNull();
  });

  it("bulunamayan kayıt sayfası dizin dışı kalır; aynı sayfadaki sonraki başlık güncellemesi bunu geri açmaz", () => {
    sb.dizinDurumunuAyarla(true);
    sb.sayfayiTanimla("Ürün bulunamadı", "", { indeksle: false });
    expect(ad("robots")).toBe("noindex, nofollow");
    sb.sayfayiTanimla("Ürün bulunamadı (2)", "");
    expect(ad("robots")).toBe("noindex, nofollow", "gezinme olmadan dizin durumu korunur");

    sb.dizinDurumunuAyarla(true);
    sb.sayfayiTanimla("Ana sayfa", "");
    expect(ad("robots")).toBeNull();

    sb.dizinDurumunuAyarla(false);
    sb.sayfayiTanimla("Arama: rtx", "");
    expect(ad("robots")).toBe("noindex, nofollow", "router'ın kararı başlık yazılırken de geçerli");
    sb.sayfayiTanimla("Arama: rtx", "", { indeksle: true });
    expect(ad("robots")).toBe("noindex, nofollow", "sayfa kendini dizine açamaz; karar router'ın");
  });
});

describe("Yapılandırılmış veri (JSON-LD)", () => {
  it("aynı kimlikle bir blok tutar ve günceller; null verilince siler", () => {
    sb.yapilandirilmisVeri("urun", { "@type": "Product", name: "RTX" });
    sb.yapilandirilmisVeri("urun", { "@type": "Product", name: "RTX 4070" });
    const bloklar = document.head.querySelectorAll('script[type="application/ld+json"][data-sayfa="urun"]');
    expect(bloklar).toHaveLength(1);
    expect(JSON.parse(bloklar[0].textContent)).toEqual({ "@type": "Product", name: "RTX 4070" });

    sb.yapilandirilmisVeri("urun", null);
    expect(document.head.querySelector('script[data-sayfa="urun"]')).toBeNull();
  });

  it("veri içindeki </script> bloğu erken kapatamaz", () => {
    const veri = { name: "</script><script>alert(1)</script>" };
    sb.yapilandirilmisVeri("urun", veri);
    const metin = document.head.querySelector('script[data-sayfa="urun"]').textContent;
    expect(metin).not.toContain("<");
    expect(metin).toContain("\\u003c/script>");
    expect(JSON.parse(metin)).toEqual(veri);
  });

  it("temizlik yalnızca sayfaya ait blokları siler", () => {
    const sabit = document.createElement("script");
    sabit.type = "application/ld+json";
    sabit.textContent = "{}";
    document.head.appendChild(sabit);
    sb.yapilandirilmisVeri("urun", { a: 1 });
    sb.yapilandirilmisVeri("kirinti", { b: 2 });

    sb.yapilandirilmisVeriyiTemizle();
    expect(document.head.querySelectorAll("script[data-sayfa]")).toHaveLength(0);
    expect(document.head.contains(sabit)).toBe(true);
  });

  it("kurum verisi sitenin kökünü ve arama adresini kullanır", () => {
    const [kurum, site] = sb.kurumVerisi();
    expect(kurum).toMatchObject({ "@type": "Organization", name: "Donanex", url: "https://donanex.com/", logo: "https://donanex.com/icon.svg" });
    expect(site).toMatchObject({ "@type": "WebSite", url: "https://donanex.com/", inLanguage: "tr-TR" });
    expect(site.potentialAction.target.urlTemplate).toBe("https://donanex.com/urunler?ara={search_term_string}");
    expect(site.potentialAction["query-input"]).toBe("required name=search_term_string");
  });
});

describe("Gösterge hesapları", () => {
  const GUNLER = (onceki, son) =>
    [...onceki, ...son].map((deger, i) => ({ date: `2026-03-${String(i + 1).padStart(2, "0")}`, orders: deger, revenueCents: deger * 100 }));

  it("seri: ölçüte göre sipariş ya da ciro; eksik değer 0, veri yoksa boş", () => {
    const gunler = [
      { date: "2026-03-01", orders: 3, revenueCents: 1500 },
      { date: "2026-03-02", orders: "yok", revenueCents: "250" }
    ];
    expect(seri(gunler, "orders")).toEqual([
      { date: "2026-03-01", deger: 3 },
      { date: "2026-03-02", deger: 0 }
    ]);
    expect(seri(gunler, "revenue")).toEqual([
      { date: "2026-03-01", deger: 1500 },
      { date: "2026-03-02", deger: 250 }
    ]);
    expect(seri(null, "orders")).toEqual([]);
  });

  it("eğilim: son yedi günü önceki yediyle yüzde olarak karşılaştırır", () => {
    const gunler = GUNLER([10, 10, 10, 10, 20, 20, 20], [20, 20, 20, 20, 30, 30, 30]);
    expect(egilim(gunler, "orders")).toBe(((170 - 100) / 100) * 100);
    expect(egilim(gunler, "revenue")).toBe(70);
    expect(egilim(GUNLER([10, 0, 0, 0, 0, 0, 0], [5, 0, 0, 0, 0, 0, 0]), "orders")).toBe(-50);
  });

  it("eğilim: on dört günden az veri ya da önceki hafta sıfırsa hesaplanmaz", () => {
    expect(egilim(GUNLER([1, 1, 1, 1, 1, 1], [1, 1, 1, 1, 1, 1, 1]), "orders")).toBeNull();
    expect(egilim(GUNLER([0, 0, 0, 0, 0, 0, 0], [5, 5, 5, 5, 5, 5, 5]), "orders")).toBeNull();
    expect(egilim(null, "orders")).toBeNull();
  });

  it("son hafta yalnızca son yedi günü toplar", () => {
    const gunler = GUNLER([100, 100, 100, 100, 100, 100, 100], [1, 2, 3, 4, 5, 6, 7]);
    expect(sonHafta(gunler, "orders")).toBe(28);
    expect(sonHafta(gunler, "revenue")).toBe(2800);
    expect(sonHafta(undefined, "orders")).toBe(0);
  });
});

describe("Hesap rotaları", () => {
  const kur = (rota) => {
    let sonuc;
    mount(
      {
        setup() {
          sonuc = useHesapRotalari();
          return () => null;
        }
      },
      { global: { provide: { [routeLocationKey]: rota } } }
    );
    return sonuc;
  };

  it("yönetim, mağaza ve müşteri paneli kendi ayar ve güvenlik sayfasına gider", () => {
    expect(kur(reactive({ meta: { panel: "admin" }, params: {} })).value).toEqual({
      ayarlar: { name: "admin-account-settings" },
      guvenlik: { name: "admin-account-security" }
    });
    expect(kur(reactive({ meta: { panel: "store" }, params: { storeSlug: "oyuncu" } })).value).toEqual({
      ayarlar: { name: "store-account-settings", params: { storeSlug: "oyuncu" } },
      guvenlik: { name: "store-account-security", params: { storeSlug: "oyuncu" } }
    });
    const musteri = { ayarlar: { name: "account-settings" }, guvenlik: { name: "account-security" } };
    expect(kur(reactive({ meta: {}, params: {} })).value).toEqual(musteri);
    expect(kur(reactive({ params: {} })).value).toEqual(musteri);
    expect(kur(reactive({ meta: { panel: "store" }, params: {} })).value).toEqual(musteri, "mağaza adı yoksa kırık bağlantı üretilmez");
  });

  it("rota değişince bağlantılar da değişir", async () => {
    const rota = reactive({ meta: { panel: "store" }, params: { storeSlug: "oyuncu" } });
    const sonuc = kur(rota);
    rota.params = { storeSlug: "teknoloji" };
    await nextTick();
    expect(sonuc.value.ayarlar.params.storeSlug).toBe("teknoloji");
    rota.meta = { panel: "admin" };
    await nextTick();
    expect(sonuc.value.ayarlar).toEqual({ name: "admin-account-settings" });
  });
});
