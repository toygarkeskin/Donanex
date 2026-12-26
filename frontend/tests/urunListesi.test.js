// @vitest-environment jsdom
import { describe, it, expect, beforeEach, afterEach, vi } from "vitest";
import { flushPromises } from "@vue/test-utils";

vi.mock("../src/lib/api", async (orijinal) => {
  const gercek = await orijinal();
  const cagri = vi.fn();
  const api = Object.assign(cagri, { get: vi.fn(), post: vi.fn(), put: vi.fn(), patch: vi.fn(), delete: vi.fn() });
  return { ...gercek, api, refreshAccessToken: vi.fn(() => Promise.resolve(null)), oturumIziVar: () => false };
});

import { api } from "../src/lib/api";
import ProductsView from "../src/views/shop/ProductsView.vue";
import { ac, yanitla, para } from "./destek.js";

const URUNLER = {
  items: [1, 2, 3].map((n) => ({ id: `p${n}`, name: `Ürün ${n}`, slug: `urun-${n}`, storeSlug: "m", storeName: "Mağaza", price: para(1000 * n), stock: 5, imageUrl: "/a.png" })),
  total: 45, page: 1, pages: 3
};
const KATEGORILER = { items: [{ id: "k1", slug: "laptop", name: "Dizüstü Bilgisayar" }, { id: "k2", slug: "monitor", name: "Monitör" }] };
const MAGAZALAR = { items: [{ id: "m1", slug: "teknoloji-evi", name: "Teknoloji Evi" }] };
const MARKALAR = { items: [{ id: "b1", slug: "msi", name: "MSI" }] };

function liste(urunler = URUNLER, query = {}) {
  yanitla(api, { "/categories": KATEGORILER, "/storefront/stores": MAGAZALAR, "/brands": MARKALAR, "/products": urunler });
  return ac(ProductsView, { query });
}
const urunIstegi = () => api.get.mock.calls.map((c) => c[0]).filter((y) => y.startsWith("/products")).at(-1);
const parametreler = () => Object.fromEntries(new URLSearchParams(urunIstegi().split("?")[1]));

beforeEach(() => {
  vi.clearAllMocks();
  vi.spyOn(console, "warn").mockImplementation(() => {});
  window.scrollTo = () => {};
});
afterEach(() => vi.restoreAllMocks());

describe("ProductsView: adres çubuğu → API sorgusu", () => {
  it("filtresiz açılış: en yeniler, 1. sayfa, sayfa başına 20", async () => {
    await liste();
    expect(parametreler()).toEqual({ sort: "newest", page: "1", pageSize: "20" });
  });

  it("adresteki bütün filtreler sunucu sorgusuna çevrilir", async () => {
    await liste(URUNLER, { ara: "ekran", kategori: "laptop,monitor", magaza: "teknoloji-evi", marka: "msi", min: "100", max: "500", stokta: "true", sirala: "price_asc", sayfa: "2" });
    expect(parametreler()).toEqual({
      q: "ekran", category: "laptop,monitor", store: "teknoloji-evi", brand: "msi",
      minPrice: "100", maxPrice: "500", inStock: "true", sort: "price_asc", page: "2", pageSize: "20"
    });
  });

  it("'stokta' yalnızca tam 'true' ise açılır; geçersiz sayfa 1'e düşer", async () => {
    await liste(URUNLER, { stokta: "evet", sayfa: "abc" });
    expect(parametreler().inStock).toBeUndefined();
    expect(parametreler().page).toBe("1");
  });

  it("kategori tek değer olarak da (başlık şeridinden) kabul edilir", async () => {
    await liste(URUNLER, { kategori: "laptop" });
    expect(parametreler().category).toBe("laptop");
  });
});

describe("ProductsView: başlık ve rozetler", () => {
  it("tek kategori seçiliyse başlık kategori adıdır", async () => {
    const { w } = await liste(URUNLER, { kategori: "laptop" });
    expect(w.find("h1").text()).toBe("Dizüstü Bilgisayar");
  });

  it("arama varsa başlık aranan terimdir", async () => {
    const { w } = await liste(URUNLER, { ara: "rtx" });
    expect(w.find("h1").text()).toBe('"rtx" için sonuçlar');
  });

  it("birden çok kategoride başlık genel 'Ürünler'e döner", async () => {
    const { w } = await liste(URUNLER, { kategori: "laptop,monitor" });
    expect(w.find("h1").text()).toBe("Ürünler");
  });

  it("açık filtreler okunur adlarıyla rozet olarak görünür", async () => {
    const { w } = await liste(URUNLER, { kategori: "laptop", magaza: "teknoloji-evi", marka: "msi", min: "100", stokta: "true" });
    const metin = w.text();
    for (const beklenen of ["Dizüstü Bilgisayar", "Teknoloji Evi", "MSI", "En az 100 ₺", "Stokta olanlar"]) {
      expect(metin).toContain(beklenen);
    }
  });

  it("mağaza süzgeci yüzden fazla mağazada kalan sayfaları da ister", async () => {
    yanitla(api, {
      "/categories": KATEGORILER,
      "/storefront/stores?pageSize=100&page=2": { items: [{ id: "m2", slug: "son", name: "Son Mağaza" }], total: 101, page: 2, pages: 2 },
      "/storefront/stores": { ...MAGAZALAR, total: 101, page: 1, pages: 2 },
      "/brands": MARKALAR,
      "/products": URUNLER
    });
    const { w } = await ac(ProductsView, { query: { magaza: "son" } });
    expect(w.text()).toContain("Teknoloji Evi");
    expect(w.text()).toContain("Son Mağaza");
  });

  it("bilinmeyen kategori kısa adı olduğu gibi rozet olur (çökmez)", async () => {
    const { w } = await liste(URUNLER, { kategori: "yok-boyle" });
    expect(w.text()).toContain("yok-boyle");
  });
});

describe("ProductsView: sonuçlar", () => {
  it("hızlı sıralama değişiminde geç gelen ESKİ yanıt yenisinin üzerine yazmaz", async () => {
    const bekleyen = [];
    yanitla(api, { "/categories": KATEGORILER, "/storefront/stores": MAGAZALAR, "/brands": MARKALAR, "/products": URUNLER });
    const varsayilan = api.get.getMockImplementation();
    api.get.mockImplementation((yol) => (yol.startsWith("/products")
      ? new Promise((r) => bekleyen.push({ yol, bitir: r }))
      : varsayilan(yol)));
    const { w } = await ac(ProductsView, {});
    await w.find("select[aria-label=Sıralama]").setValue("price_desc");
    await flushPromises();
    expect(bekleyen).toHaveLength(2);
    const urun = (ad) => ({ items: [{ id: ad, name: ad, slug: ad, storeSlug: "m", storeName: "Mağaza", price: para(1000), stock: 5, imageUrl: "/a.png" }], total: 1, page: 1, pages: 1 });
    bekleyen[1].bitir(urun("Yeni Sıralama Ürünü"));
    await flushPromises();
    bekleyen[0].bitir(urun("Eski Yanıt Ürünü"));
    await flushPromises();
    expect(w.text()).toContain("Yeni Sıralama Ürünü");
    expect(w.text()).not.toContain("Eski Yanıt Ürünü");
  });

  it("sonuç sayısı ve ürün kartları çizilir", async () => {
    const { w } = await liste();
    expect(w.text()).toContain("45 ürün");
    for (const ad of ["Ürün 1", "Ürün 2", "Ürün 3"]) expect(w.text()).toContain(ad);
  });

  it("sonuç yoksa boş durum ve 'Sonuç yok' çizilir", async () => {
    const { w } = await liste({ items: [], total: 0, page: 1, pages: 1 });
    expect(w.text()).toContain("Aramanıza uygun ürün bulunamadı");
    expect(w.text()).toContain("Sonuç yok");
  });
});

describe("ProductsView: filtre değişince", () => {
  it("sıralama değişince adres güncellenir (geçmişe eklenmeden), sayfa 1'e döner ve yeniden yüklenir", async () => {
    const { w, yonlendirici } = await liste(URUNLER, { sayfa: "2" });
    await w.find("select[aria-label=Sıralama]").setValue("price_desc");
    await flushPromises();
    const son = yonlendirici.replace.mock.calls.at(-1)[0];
    expect(son.query).toEqual({ sirala: "price_desc" });
    expect(parametreler()).toMatchObject({ sort: "price_desc", page: "1" });
  });

  it("sayfa değişince adreste 'sayfa' yazılır; 1. sayfada yazılmaz", async () => {
    const { w, yonlendirici } = await liste();
    await w.findAll("button").find((b) => b.text().includes("Sonraki")).trigger("click");
    await flushPromises();
    expect(yonlendirici.replace.mock.calls.at(-1)[0].query).toEqual({ sayfa: "2" });
    expect(parametreler().page).toBe("2");
  });

  it("'Filtreleri temizle' bütün filtreleri sıfırlar ve adresi boşaltır", async () => {
    const { w, yonlendirici } = await liste(URUNLER, { kategori: "laptop", min: "100", sirala: "price_asc" });
    await w.findAll("button").find((b) => b.text() === "Filtreleri temizle").trigger("click");
    await flushPromises();
    expect(yonlendirici.replace.mock.calls.at(-1)[0].query).toEqual({});
    expect(parametreler()).toEqual({ sort: "newest", page: "1", pageSize: "20" });
  });

  it("fiyat yazarken istek 350 ms bekletilir (her tuşta sunucuya gitmez)", async () => {
    try {
      const { w } = await liste();
      vi.useFakeTimers({ toFake: ["setTimeout", "clearTimeout"] });
      const onceki = api.get.mock.calls.length;
      await w.find("input[aria-label='En az fiyat']").setValue("1");
      await w.find("input[aria-label='En az fiyat']").setValue("12");
      await w.find("input[aria-label='En az fiyat']").setValue("120");
      const fiyatli = () => api.get.mock.calls.map((c) => c[0]).filter((y) => y.includes("minPrice="));
      vi.advanceTimersByTime(300);
      expect(fiyatli()).toHaveLength(0);
      vi.advanceTimersByTime(100);
      await flushPromises();
      expect(fiyatli()).toHaveLength(1);
      expect(fiyatli()[0]).toContain("minPrice=120");
      expect(onceki).toBeGreaterThan(0);
    } finally {
      vi.useRealTimers();
    }
  });
});

describe("ProductsView: öne çıkanlar", () => {
  const vitrin = (w) => w.find('section[aria-label="Öne çıkan ürünler"]');

  it("süzgeçsiz ilk sayfada listedeki ürünlerle dolar; ayrı istek atılmaz, sepete ekle düğmesi yoktur", async () => {
    const { w } = await liste();
    expect(vitrin(w).text()).toContain("Ürün 1");
    // Vitrin için ayrı istek yok: ürün istekleri yalnızca liste sorgusu (önceki testlerin gecikmeli aramaları dahil).
    for (const [yol] of api.get.mock.calls.filter((c) => c[0].startsWith("/products"))) expect(yol).toContain("pageSize=20");
    expect(w.text()).not.toContain("Sepete ekle");
  });

  it("süzgeç, sıralama ya da sonraki sayfada gösterilmez", async () => {
    for (const query of [{ kategori: "laptop" }, { sirala: "price_asc" }, { sayfa: "2" }, { ara: "x" }]) {
      const { w } = await liste(URUNLER, query);
      expect(vitrin(w).exists()).toBe(false);
    }
  });
});
