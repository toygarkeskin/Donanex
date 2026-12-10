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
import { useToastStore } from "../src/stores/toast.js";
import ProductView from "../src/views/shop/ProductView.vue";
import { ac, yanitla, para, hata } from "./destek.js";

const URUN = {
  id: "p1", name: "RTX 4070", slug: "rtx-4070-12gb", storeSlug: "teknoloji-evi", storeName: "Teknoloji Evi",
  price: para(2499990), stock: 20, sku: "EK-001", imageUrl: "/a.png", galleryUrls: [], description: "12 GB bellek",
  categorySlug: "ekran-karti", brandName: "MSI", variantAxes: [], variants: [], variantOptions: {}
};
const PARAMS = { storeSlug: "teknoloji-evi", productSlug: "rtx-4070-12gb" };

function sayfa(urun, params = PARAMS) {
  // Belirli adresler önce, en sonda kalan her istek (yorum, soru, benzer ürün) boş liste.
  yanitla(api, { "/products/teknoloji-evi/": urun, "/": { items: [], total: 0, page: 1, pages: 1, average: 0, count: 0 } });
  return ac(ProductView, { params });
}

const jsonLd = () => JSON.parse(document.head.querySelector('script[data-sayfa="urun"]')?.textContent ?? "null");

beforeEach(() => {
  vi.clearAllMocks();
  vi.spyOn(console, "warn").mockImplementation(() => {});
  window.scrollTo = () => {};
  document.head.innerHTML = "";
});
afterEach(() => vi.restoreAllMocks());

describe("ProductView: görünüm", () => {
  it("ürün adı, fiyat, stok ve stok kodu çizilir; başlık ürün adıyla yazılır", async () => {
    const { w } = await sayfa(URUN);
    expect(w.text()).toContain("RTX 4070");
    expect(w.text()).toContain("24.999,90");
    expect(w.text()).toContain("Stokta 20 adet");
    expect(w.text()).toContain("EK-001");
    expect(document.title).toContain("RTX 4070");
  });

  it("ürün bulunamazsa 'bulunamadı' çizilir, sayfa dizine kapatılır ve ürün verisi silinir", async () => {
    yanitla(api, { "/products/": hata("yok") });
    const { w } = await ac(ProductView, { params: PARAMS });
    expect(w.find("h1").text()).toBe("Ürün bulunamadı");
    expect(document.head.querySelector('meta[name="robots"]')?.getAttribute("content")).toBe("noindex, nofollow");
    expect(jsonLd()).toBeNull();
  });

  it("stok 5 ve altındaysa 'son ürün' uyarısı, üstündeyse uyarı çıkmaz", async () => {
    expect((await sayfa({ ...URUN, stock: 3 })).w.text()).toContain("Son 3 ürün");
    expect((await sayfa({ ...URUN, stock: 6 })).w.text()).not.toContain("Son 6 ürün");
  });

  it("stokta yoksa ekleme düğmesi çizilmez, uyarı çıkar", async () => {
    const { w } = await sayfa({ ...URUN, stock: 0 });
    expect(w.text()).toContain("stokta yok");
    expect(w.findAll("button").some((b) => b.text() === "Sepete ekle")).toBe(false);
  });

  it("adet sınırı stok ile 99'un küçüğüdür", async () => {
    expect((await sayfa({ ...URUN, stock: 7 })).w.find("#quantity").attributes("max")).toBe("7");
    expect((await sayfa({ ...URUN, stock: 500 })).w.find("#quantity").attributes("max")).toBe("99");
  });
});

describe("ProductView: yeniden yükleme", () => {
  const urunIstegi = () => api.get.mock.calls.filter(([yol]) => yol.startsWith("/products/teknoloji-evi/")).length;

  // Her test kendi parametre kopyasını kullanır: PARAMS paylaşılan sabit, değiştirilirse sonraki testleri bozar.
  it("adres çubuğundaki #yorumlar gibi hash değişimi ürünü yeniden yüklemez", async () => {
    const { yonlendirici } = await sayfa(URUN, { ...PARAMS });
    expect(urunIstegi()).toBe(1);
    const rota = yonlendirici.currentRoute.value;
    rota.hash = "#yorumlar";
    rota.fullPath = "/urunler/teknoloji-evi/rtx-4070-12gb#yorumlar";
    await flushPromises();
    expect(urunIstegi()).toBe(1);
  });

  it("başka bir ürüne (varyanta) geçilince yeniden yüklenir", async () => {
    const { yonlendirici } = await sayfa(URUN, { ...PARAMS });
    yonlendirici.currentRoute.value.params.productSlug = "rtx-4070-16gb";
    await flushPromises();
    expect(urunIstegi()).toBe(2);
  });

  it("sayfadan çıkarken parametreler kalkarsa boş adrese istek atılmaz", async () => {
    const { yonlendirici } = await sayfa(URUN, { ...PARAMS });
    const params = yonlendirici.currentRoute.value.params;
    delete params.storeSlug;
    delete params.productSlug;
    await flushPromises();
    expect(urunIstegi()).toBe(1);
  });
});

describe("ProductView: arama motoru verisi (JSON-LD)", () => {
  it("fiyat, stok durumu, marka ve satıcı yazılır; yorum yoksa puan yazılmaz", async () => {
    await sayfa(URUN);
    const veri = jsonLd();
    expect(veri["@type"]).toBe("Product");
    expect(veri.offers.price).toBe("24999.90");
    expect(veri.offers.availability).toContain("InStock");
    expect(veri.offers.seller.name).toBe("Teknoloji Evi");
    expect(veri.brand.name).toBe("MSI");
    expect(veri.aggregateRating).toBeUndefined();
  });

  it("stok yoksa OutOfStock yazılır", async () => {
    await sayfa({ ...URUN, stock: 0 });
    expect(jsonLd().offers.availability).toContain("OutOfStock");
  });

  it("'<' karakteri kaçışlanır: ürün açıklaması script bloğunu erken kapatamaz", async () => {
    await sayfa({ ...URUN, name: "</script><b>x" });
    const ham = document.head.querySelector('script[data-sayfa="urun"]').textContent;
    expect(ham).not.toContain("</script>");
    expect(jsonLd().name).toBe("</script><b>x");
  });
});

describe("ProductView: sepete ekleme", () => {
  it("seçilen adetle sunucuya gönderir ve başarı bildirimi gösterir", async () => {
    const { w } = await sayfa(URUN);
    api.post.mockResolvedValue({ items: [], itemCount: 3 });
    await w.find("#quantity").setValue(3);
    await w.findAll("button").find((b) => b.text() === "Sepete ekle").trigger("click");
    await flushPromises();
    expect(api.post).toHaveBeenCalledWith("/cart/items", { productId: "p1", quantity: 3 });
    expect(useToastStore().items.map((i) => i.message)).toContain("RTX 4070 sepete eklendi.");
  });

  it("sunucu reddederse (stok yetersiz) hata bildirimi gösterilir", async () => {
    const { w } = await sayfa(URUN);
    api.post.mockRejectedValue(new Error("Stok yetersiz"));
    await w.findAll("button").find((b) => b.text() === "Sepete ekle").trigger("click");
    await flushPromises();
    expect(useToastStore().items.map((i) => i.message)).toContain("Stok yetersiz");
  });
});

describe("ProductView: varyantlar", () => {
  const RENKLI = {
    ...URUN, variantAxes: ["Renk"], variantOptions: { Renk: "Siyah" },
    variants: [
      { id: "p1", slug: "rtx-4070-12gb", options: { Renk: "Siyah" }, stock: 5 },
      { id: "p2", slug: "rtx-4070-12gb-beyaz", options: { Renk: "Beyaz" }, stock: 0 },
      { id: "p3", slug: "rtx-4070-12gb-gri", options: { Renk: "Gri" }, stock: 2 }
    ]
  };

  it("her değer için bir düğme çizilir; stoksuz değer üstü çizili, seçili değer işaretli", async () => {
    const { w } = await sayfa(RENKLI);
    const dugmeler = w.findAll("[role=radio]");
    expect(dugmeler.map((d) => d.text())).toEqual(["Siyah", "Beyaz", "Gri"]);
    expect(dugmeler[0].attributes("aria-checked")).toBe("true");
    expect(dugmeler[1].classes()).toContain("line-through");
    expect(dugmeler[2].classes()).not.toContain("line-through");
  });

  it("başka değer seçilince kardeş ürünün adresine yönlenir (geçmişe eklenmeden)", async () => {
    const { w, yonlendirici } = await sayfa(RENKLI);
    await w.findAll("[role=radio]")[2].trigger("click");
    expect(yonlendirici.replace).toHaveBeenCalledWith({
      name: "product", params: { storeSlug: "teknoloji-evi", productSlug: "rtx-4070-12gb-gri" }
    });
  });

  it("zaten seçili değere tıklamak yönlendirmez", async () => {
    const { w, yonlendirici } = await sayfa(RENKLI);
    await w.findAll("[role=radio]")[0].trigger("click");
    expect(yonlendirici.replace).not.toHaveBeenCalled();
  });

  it("tek varyantlı üründe seçici çizilmez", async () => {
    const { w } = await sayfa({ ...RENKLI, variants: [RENKLI.variants[0]] });
    expect(w.find("[role=radiogroup]").exists()).toBe(false);
  });

  it("iki eksenli üründe diğer eksen korunarak eşleşen varyant seçilir", async () => {
    const urun = {
      ...URUN, variantAxes: ["Renk", "Bellek"], variantOptions: { Renk: "Siyah", Bellek: "8 GB" },
      variants: [
        { id: "a", slug: "siyah-8", options: { Renk: "Siyah", Bellek: "8 GB" }, stock: 1 },
        { id: "b", slug: "siyah-16", options: { Renk: "Siyah", Bellek: "16 GB" }, stock: 1 },
        { id: "c", slug: "beyaz-16", options: { Renk: "Beyaz", Bellek: "16 GB" }, stock: 1 }
      ]
    };
    const { w, yonlendirici } = await sayfa({ ...urun, slug: "siyah-8" });
    const beyaz = w.findAll("[role=radio]").find((d) => d.text() === "Beyaz");
    await beyaz.trigger("click");
    // Beyaz+8 GB yok: Beyaz değerine sahip ilk varyant (beyaz-16) seçilir.
    expect(yonlendirici.replace.mock.calls[0][0].params.productSlug).toBe("beyaz-16");
  });
});
