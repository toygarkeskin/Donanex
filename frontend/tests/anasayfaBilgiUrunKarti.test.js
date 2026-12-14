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
import ProductCard from "../src/components/ProductCard.vue";
import HomeView from "../src/views/shop/HomeView.vue";
import BilgiView from "../src/views/shop/BilgiView.vue";
import StoreRedirect from "../src/views/store/StoreRedirect.vue";
import NotFoundView from "../src/views/NotFoundView.vue";
import { ac, yanitla, para, hata, temizle } from "./destek.js";

const UYE = { id: "u1", fullName: "Ada", email: "a@x.test", roles: ["CUSTOMER"], isSystemAdmin: false, stores: [] };
const SAHIP = {
  ...UYE,
  roles: ["STORE_OWNER"],
  stores: [
    { id: "m1", slug: "ilk-magaza", name: "İlk" },
    { id: "m2", slug: "ikinci-magaza", name: "İkinci" }
  ]
};

const urun = (ek = {}) => ({
  id: "p1",
  slug: "klavye",
  name: "Logitech MX Keys",
  brandName: "Logitech",
  brandSlug: "logitech",
  storeSlug: "m1",
  storeName: "Mağaza Bir",
  price: para(350000),
  stock: 20,
  variantCount: 1,
  imageUrl: "/a.png",
  previewUrls: [],
  publishedAt: new Date(Date.now() - 3 * 86400000).toISOString(),
  ...ek
});

beforeEach(() => {
  vi.clearAllMocks();
  vi.spyOn(console, "warn").mockImplementation(() => {});
});
afterEach(() => {
  temizle();
  vi.restoreAllMocks();
});

describe("Ürün kartı", () => {
  const kart = (product, gorunum) => ac(ProductCard, { props: { product, ...(gorunum ? { gorunum } : {}) } });

  it("ad, fiyat ve markayı gösterir; marka adı kendi bağlantısıdır, ad tekrarlanmaz", async () => {
    const { w } = await kart(urun());
    expect(w.text()).toContain("Logitech");
    expect(w.text()).toContain("MX Keys");
    expect(w.text()).not.toContain("Logitech Logitech");
    expect(w.text()).toContain("3.500,00");
  });

  it("ne listede ne vitrinde 'x gün önce' gibi yayın zamanı yazılır", async () => {
    for (const gorunum of ["liste", "vitrin"]) {
      const { w } = await kart(urun(), gorunum);
      expect(w.text()).not.toMatch(/önce/);
      expect(w.text()).not.toMatch(/gün|saat|dakika/);
      temizle();
    }
  });

  it("mağaza adı yalnızca liste görünümünde yazılır", async () => {
    const liste = await kart(urun(), "liste");
    expect(liste.w.text()).toContain("Mağaza Bir");
    temizle();
    const vitrin = await kart(urun(), "vitrin");
    expect(vitrin.w.text()).not.toContain("Mağaza Bir");
  });

  it("stok 5 ve altındaysa 'Son N ürün', 0 ise 'Stokta yok' rozeti çıkar; vitrinde hiç çıkmaz", async () => {
    expect((await kart(urun({ stock: 3 }))).w.text()).toContain("Son 3 ürün");
    temizle();
    expect((await kart(urun({ stock: 0 }))).w.text()).toContain("Stokta yok");
    temizle();
    expect((await kart(urun({ stock: 20 }))).w.text()).not.toContain("Son ");
    temizle();
    expect((await kart(urun({ stock: 1 }), "vitrin")).w.text()).not.toContain("Son 1 ürün");
  });

  it("puan yalnızca yorum varsa gösterilir", async () => {
    const { w } = await kart(urun({ ratingAverage: 4.5, ratingCount: 3 }));
    expect(w.text()).toContain("4,5");
    expect(w.text()).toContain("(3)");
    expect(w.find('[aria-label="5 üzerinden 4,5 puan"]').exists()).toBe(true);
    temizle();
    const yorumsuz = await kart(urun({ ratingAverage: null, ratingCount: 0 }));
    expect(yorumsuz.w.find('[aria-label$="puan"]').exists()).toBe(false);
  });

  it("'Rafta yeni' şeridi son 30 günde yayınlanan üründe çıkar", async () => {
    expect((await kart(urun())).w.text()).toContain("Rafta yeni");
    temizle();
    const eski = new Date(Date.now() - 40 * 86400000).toISOString();
    expect((await kart(urun({ publishedAt: eski }))).w.text()).not.toContain("Rafta yeni");
  });

  it("birden çok seçenek varsa '2 seçenek' yazar, tek seçenekte yazmaz", async () => {
    expect((await kart(urun({ variantCount: 2 }))).w.text()).toContain("2 seçenek");
    temizle();
    expect((await kart(urun({ variantCount: 1 }))).w.text()).not.toContain("seçenek");
  });

  it("marka adı ürün adının başındaysa tekrar yazılmaz; markasız üründe ad olduğu gibi yazılır", async () => {
    const a = await kart(urun({ name: "Logitech MX Keys" }));
    expect(a.w.find("h3").text().match(/Logitech/g)?.length).toBe(1);
    temizle();
    const b = await kart(urun({ name: "Genel Kablo", brandName: null, brandSlug: null }));
    expect(b.w.find("h3").text()).toBe("Genel Kablo");
  });

  it("çok fotoğraflı üründe fare gezinince fotoğraf değişir, çıkınca ilkine döner; dokunmatik etkilemez", async () => {
    const { w } = await kart(urun({ imageUrl: "/1.png", previewUrls: ["/1.png", "/2.png", "/3.png"] }));
    const baglanti = w.find("a.relative");
    baglanti.element.getBoundingClientRect = () => ({ left: 0, width: 300, top: 0, height: 300, right: 300, bottom: 300 });
    expect(w.find("img").attributes("src")).toBe("/1.png");
    await baglanti.trigger("pointermove", { clientX: 290, pointerType: "mouse" });
    expect(w.find("img").attributes("src")).toBe("/3.png");
    await baglanti.trigger("pointerleave");
    expect(w.find("img").attributes("src")).toBe("/1.png");
    await baglanti.trigger("pointermove", { clientX: 290, pointerType: "touch" });
    expect(w.find("img").attributes("src")).toBe("/1.png");
  });
});

describe("Ana sayfa", () => {
  const kategori = (id, ad, say = 4) => ({ id, slug: ad.toLowerCase(), name: ad, imageUrl: "/k.png", productCount: say });
  const yukle = (ek = {}, kullanici = null) => {
    yanitla(api, {
      "/products": { items: [urun(), urun({ id: "p2", slug: "mouse", name: "Mouse" })], total: 128 },
      "/storefront/stores": { items: [{ id: "m1", slug: "m1", name: "Mağaza Bir", productCount: 9 }], total: 1 },
      "/categories": { items: [kategori("k1", "Klavye"), kategori("k2", "Boş", 0)] },
      "/brands": { items: [{ id: "b1", slug: "asus", name: "Asus", productCount: 2 }, { id: "b2", slug: "msi", name: "MSI", productCount: 8 }] },
      "/banners?alan=home_hero": { items: [] },
      "/banners?alan=home_strip": { items: [] },
      ...ek
    });
    return ac(HomeView, { kullanici });
  };

  it("son gelen ürünler 12 adetlik istekle alınır ve hiçbir kartta yayın zamanı yazmaz", async () => {
    const { w } = await yukle();
    expect(api.get).toHaveBeenCalledWith("/products?pageSize=12");
    expect(w.text()).toContain("Logitech");
    expect(w.text()).not.toMatch(/gün önce|saat önce|az önce/);
  });

  it("kategori vitrininde yalnızca ürünü olan kategoriler çıkar; sayıları yazılır", async () => {
    const { w } = await yukle();
    expect(w.text()).toContain("Kategorilere göz at");
    expect(w.text()).toContain("Klavye");
    expect(w.text()).toContain("4 ürün");
    expect(w.text()).not.toContain("Boş");
  });

  it("ürünü olan kategori yoksa kategori bölümü hiç çizilmez", async () => {
    const { w } = await yukle({ "/categories": { items: [kategori("k2", "Boş", 0)] } });
    expect(w.text()).not.toContain("Kategorilere göz at");
  });

  it("markalar ürün sayısına göre büyükten küçüğe dizilir", async () => {
    const { w } = await yukle();
    const metin = w.text();
    expect(metin.indexOf("MSI")).toBeLessThan(metin.indexOf("ASUS") === -1 ? metin.indexOf("Asus") : metin.indexOf("ASUS"));
  });

  it("mağaza varsa 'Mağazalar' bölümü çizilir, yoksa çizilmez", async () => {
    const var_ = await yukle();
    expect(var_.w.findAll("h2").some((h) => h.text() === "Mağazalar")).toBe(true);
    temizle();
    const { w } = await yukle({ "/storefront/stores": { items: [], total: 0 } });
    expect(w.findAll("h2").some((h) => h.text() === "Mağazalar")).toBe(false);
  });

  it("afiş ve şerit istekleri başarısız olsa da ana sayfa açılır", async () => {
    const { w } = await yukle({ "/banners?alan=home_hero": hata("yok"), "/banners?alan=home_strip": hata("yok") });
    expect(w.text()).toContain("Kategorilere göz at");
  });

  it("mağazası olmayan ziyaretçiye 'Mağazanı Donanex'te aç', mağaza sahibine 'Mağazan seni bekliyor' önerilir", async () => {
    const a = await yukle({}, UYE);
    expect(a.w.text()).toContain("Mağazanı Donanex'te aç");
    temizle();
    const b = await yukle({}, SAHIP);
    expect(b.w.text()).toContain("Mağazan seni bekliyor");
    expect(b.w.text()).toContain("Panele git");
  });

  it("Nasıl çalışır bölümünde dört adım vardır", async () => {
    const { w } = await yukle();
    expect(w.text()).toContain("Nasıl çalışır?");
    for (const adim of ["Mağazaları gez", "Tek sepete ekle", "Tek seferde öde", "Paketini takip et"]) expect(w.text()).toContain(adim);
  });
});

describe("Bilgi sayfası", () => {
  const bilgi = (props = { anahtar: "hakkimizda" }, yanit = {}) => {
    // Özel (uzun) yol önce: yanitla ilk eşleşen anahtarı (startsWith) kullanır.
    const tablo = { "/pages/hakkimizda": hata("yok"), "/pages": { items: [] }, ...yanit };
    yanitla(api, Object.fromEntries(Object.entries(tablo).sort(([a], [b]) => b.length - a.length)));
    return ac(BilgiView, { props });
  };

  it("panelde yayın yoksa koddaki varsayılan metin çizilir; hukuki metinde örnek metin uyarısı ve şirket bilgileri durur", async () => {
    const { w } = await bilgi();
    expect(w.find("h1").text()).toBe("Hakkımızda");
    expect(w.text()).not.toContain("Gerçek bir şirket adına satış yapılmaz");
    temizle();
    yanitla(api, { "/pages/kvkk": hata("yok"), "/pages": { items: [] } });
    const k = await ac(BilgiView, { props: { anahtar: "kvkk" } });
    expect(k.w.find("h1").text()).toBe("KVKK Aydınlatma Metni");
    expect(k.w.text()).toContain("Gerçek bir şirket adına satış yapılmaz");
    expect(k.w.text()).toContain("Şirket bilgileri");
    expect(k.w.text()).toContain("Gerçek satışa geçilirken doldurulacak.");
  });

  it("panelden yayınlanan metin varsayılanın yerine geçer; bölümler çevrilir; örnek metin uyarısı kalkar", async () => {
    const { w } = await bilgi({ anahtar: "kvkk" }, {
      "/pages/kvkk": { title: "Biz Kimiz", description: "Kısa tanıtım", body: "## Misyon\n\nİlk paragraf\n\n- Madde bir\n- Madde iki" }
    });
    expect(w.find("h1").text()).toBe("Biz Kimiz");
    expect(w.text()).toContain("Kısa tanıtım");
    expect(w.text()).toContain("Misyon");
    expect(w.text()).toContain("İlk paragraf");
    expect(w.text()).toContain("Madde bir");
    expect(w.text()).not.toContain("Gerçek bir şirket adına satış yapılmaz");
    expect(w.text()).not.toContain("Şirket bilgileri");
  });

  it("yayınlanan metindeki HTML kaçışlanır; etiket olarak çalışmaz", async () => {
    const { w } = await bilgi(undefined, {
      "/pages/hakkimizda": { title: "Başlık", body: "<img src=x onerror=alert(1)>\n\n<script>alert(2)</script>" }
    });
    expect(w.find("article img").exists()).toBe(false);
    expect(w.find("article script").exists()).toBe(false);
    expect(w.text()).toContain("<script>alert(2)</script>");
  });

  it("başlığı boş ya da gövdesi metin olmayan yanıt yok sayılır; varsayılan metin kalır", async () => {
    const a = await bilgi(undefined, { "/pages/hakkimizda": { title: "  ", body: "x" } });
    expect(a.w.find("h1").text()).toBe("Hakkımızda");
    temizle();
    const b = await bilgi(undefined, { "/pages/hakkimizda": { title: "Var", body: 5 } });
    expect(b.w.find("h1").text()).toBe("Hakkımızda");
  });

  it("özel sayfa (ozel) panelde yoksa 'Sayfa bulunamadı' ve ana sayfa bağlantısı çıkar", async () => {
    yanitla(api, { "/pages/yok": hata("yok"), "/pages": { items: [] } });
    const { w } = await ac(BilgiView, { props: { anahtar: "yok", ozel: true } });
    expect(w.find("h1").text()).toBe("Sayfa bulunamadı");
    expect(w.text()).toContain("Ana sayfaya dön");
  });

  it("özel sayfa varsa yayınlanan metni gösterir; örnek metin uyarısı çıkmaz", async () => {
    yanitla(api, { "/pages/kampanya": { title: "Kampanya", body: "Güzel haber" }, "/pages": { items: [] } });
    const { w } = await ac(BilgiView, { props: { anahtar: "kampanya", ozel: true } });
    expect(w.find("h1").text()).toBe("Kampanya");
    expect(w.text()).toContain("Güzel haber");
    expect(w.text()).not.toContain("Gerçek bir şirket adına satış yapılmaz");
  });

  it("'Diğer sayfalar' listesi bu sayfayı içermez; panelden eklenen sayfaları içerir", async () => {
    const { w } = await bilgi(undefined, { "/pages": { items: [{ slug: "kampanya", title: "Kampanyalar" }] } });
    const aside = w.find("aside").text();
    expect(aside).toContain("Kampanyalar");
    expect(aside).toContain("KVKK");
    expect(aside).not.toContain("Hakkımızda");
  });

  it("sayfa listesi yüklenemezse sayfa yine açılır", async () => {
    const { w } = await bilgi(undefined, { "/pages": hata("yok") });
    expect(w.find("h1").text()).toBe("Hakkımızda");
  });

  it("sayfa değişmişken geç gelen eski sayfanın yanıtı yeni sayfanın üstüne yazılmaz", async () => {
    let eskiyiBitir;
    api.get.mockImplementation((yol) => {
      if (yol === "/pages/hakkimizda") return new Promise((r) => (eskiyiBitir = r));
      if (yol === "/pages/kvkk") return Promise.resolve({ title: "KVKK Güncel", body: "Yeni" });
      return Promise.resolve({ items: [] });
    });
    const { w } = await ac(BilgiView, { props: { anahtar: "hakkimizda" } });
    await w.setProps({ anahtar: "kvkk" });
    await flushPromises();
    expect(w.find("h1").text()).toBe("KVKK Güncel");
    eskiyiBitir({ title: "ESKİ SAYFA", body: "Eski" });
    await flushPromises();
    expect(w.find("h1").text()).toBe("KVKK Güncel");
    expect(w.text()).not.toContain("ESKİ SAYFA");
  });

  it("anahtar değişince yeni sayfa istenir", async () => {
    yanitla(api, { "/pages/hakkimizda": hata("yok"), "/pages/kvkk": { title: "KVKK Aydınlatma", body: "Metin" }, "/pages": { items: [] } });
    const { w } = await ac(BilgiView, { props: { anahtar: "hakkimizda" } });
    await w.setProps({ anahtar: "kvkk" });
    await flushPromises();
    expect(api.get).toHaveBeenCalledWith("/pages/kvkk");
    expect(w.find("h1").text()).toBe("KVKK Aydınlatma");
  });
});

describe("Mağaza yönlendirmesi ve 404", () => {
  it("/magaza adresi kişiyi ilk mağazasının paneline yönlendirir", async () => {
    const { yonlendirici } = await ac(StoreRedirect, { kullanici: SAHIP });
    expect(yonlendirici.replace).toHaveBeenCalledWith({ name: "store-dashboard", params: { storeSlug: "ilk-magaza" } });
  });

  it("mağazası olmayan kişi mağaza başvurusuna gönderilir", async () => {
    const { yonlendirici } = await ac(StoreRedirect, { kullanici: UYE });
    expect(yonlendirici.replace).toHaveBeenCalledWith({ name: "account-store-application" });
  });

  it("404 sayfası başlığı ve ana sayfaya dönüş bağlantısını gösterir", async () => {
    const { w } = await ac(NotFoundView);
    expect(w.find("h1").text()).toBe("Sayfa bulunamadı");
    expect(w.text()).toContain("Ana sayfaya dön");
  });
});
