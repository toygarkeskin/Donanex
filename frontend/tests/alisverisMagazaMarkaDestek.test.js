// @vitest-environment jsdom
import { describe, it, expect, beforeEach, afterEach, vi } from "vitest";
import { flushPromises } from "@vue/test-utils";

vi.mock("../src/lib/api", async (orijinal) => {
  const gercek = await orijinal();
  const cagri = vi.fn();
  const api = Object.assign(cagri, {
    get: vi.fn(),
    post: vi.fn(),
    put: vi.fn(),
    patch: vi.fn(),
    delete: vi.fn(),
    uploadNamed: vi.fn()
  });
  return { ...gercek, api, refreshAccessToken: vi.fn(() => Promise.resolve(null)), oturumIziVar: () => false };
});

import { api } from "../src/lib/api";
import TrackOrderView from "../src/views/shop/TrackOrderView.vue";
import StoreView from "../src/views/shop/StoreView.vue";
import BrandView from "../src/views/shop/BrandView.vue";
import SupportView from "../src/views/shop/SupportView.vue";
import { ac, yanitla, para, hata, temizle } from "./destek.js";

const UYE = { id: "u1", fullName: "Ada Yılmaz", email: "ada@x.test", roles: ["CUSTOMER"], isSystemAdmin: false, stores: [] };
const dugme = (w, ad) => w.findAll("button").find((b) => b.text().includes(ad));

const urun = (id, ad) => ({
  id,
  slug: `urun-${id}`,
  name: ad,
  storeSlug: "m1",
  storeName: "Mağaza Bir",
  price: para(150000),
  stock: 5,
  imageUrl: "/x.png"
});

beforeEach(() => {
  vi.clearAllMocks();
  vi.spyOn(console, "warn").mockImplementation(() => {});
  sessionStorage.clear();
});
afterEach(() => {
  temizle();
  vi.restoreAllMocks();
});

describe("Sipariş takibi", () => {
  const SIPARIS = {
    orderNumber: "DX-100",
    placedAt: "2026-03-01T10:00:00Z",
    status: "paid",
    total: para(250000),
    packages: [
      {
        id: "p1",
        storeName: "Mağaza Bir",
        status: "shipped",
        subtotal: para(250000),
        total: para(250000),
        carrier: "Yurtiçi",
        trackingNumber: "TRK123",
        trackingUrl: "https://kargo.test/TRK123",
        items: [{ productId: "x1", name: "Klavye", quantity: 2, unitPrice: para(125000), lineTotal: para(250000) }]
      }
    ]
  };

  it("sipariş no büyük harfe çevrilip boşlukları kırpılarak, takip kodu kırpılarak gönderilir; sonuç çizilir", async () => {
    api.post.mockResolvedValue(SIPARIS);
    const { w } = await ac(TrackOrderView);
    await w.find("#orderNumber").setValue("  dx-100 ");
    await w.find("#trackingCode").setValue("  kod-abc  ");
    await w.find("form").trigger("submit");
    await flushPromises();
    expect(api.post).toHaveBeenCalledWith("/orders/track", { orderNumber: "DX-100", trackingCode: "kod-abc" });
    expect(w.text()).toContain("DX-100");
    expect(w.text()).toContain("Ödendi");
    expect(w.text()).toContain("Klavye");
    expect(w.text()).toContain("TRK123");
  });

  it("sunucu hata dönerse mesaj gösterilir ve eski sonuç kalmaz", async () => {
    api.post.mockResolvedValueOnce(SIPARIS).mockRejectedValueOnce(hata("Sipariş bulunamadı."));
    const { w } = await ac(TrackOrderView);
    await w.find("#orderNumber").setValue("DX-100");
    await w.find("#trackingCode").setValue("a");
    await w.find("form").trigger("submit");
    await flushPromises();
    expect(w.text()).toContain("Klavye");
    await w.find("form").trigger("submit");
    await flushPromises();
    expect(w.text()).toContain("Sipariş bulunamadı.");
    expect(w.text()).not.toContain("Klavye");
  });

  it("sorgu sürerken düğme kapanır ve 'Sorgulanıyor…' yazar", async () => {
    let bitir;
    api.post.mockReturnValue(new Promise((r) => (bitir = r)));
    const { w } = await ac(TrackOrderView);
    await w.find("#orderNumber").setValue("DX-100");
    await w.find("#trackingCode").setValue("a");
    await w.find("form").trigger("submit");
    const d = dugme(w, "Sorgulanıyor");
    expect(d).toBeTruthy();
    expect(d.attributes("disabled")).toBeDefined();
    bitir(SIPARIS);
    await flushPromises();
    expect(dugme(w, "Siparişi sorgula").attributes("disabled")).toBeUndefined();
  });

  it("ödeme sonrası sekmede saklanan sipariş no ve takip kodu forma kendiliğinden gelir", async () => {
    sessionStorage.setItem("donanex.order.o1", JSON.stringify({ orderNumber: "DX-777", trackingCode: "SAKLI-KOD" }));
    const { w } = await ac(TrackOrderView);
    expect(w.find("#orderNumber").element.value).toBe("DX-777");
    expect(w.find("#trackingCode").element.value).toBe("SAKLI-KOD");
  });

  it("adreste ?no= varsa yalnızca o siparişin kaydı kullanılır; eşleşmeyen kayıt forma yazılmaz", async () => {
    sessionStorage.setItem("donanex.order.a", JSON.stringify({ orderNumber: "DX-1", trackingCode: "KOD-1" }));
    sessionStorage.setItem("donanex.order.b", JSON.stringify({ orderNumber: "DX-2", trackingCode: "KOD-2" }));
    const { w } = await ac(TrackOrderView, { query: { no: "DX-2" } });
    expect(w.find("#orderNumber").element.value).toBe("DX-2");
    expect(w.find("#trackingCode").element.value).toBe("KOD-2");
  });

  it("?no= verilmiş ama kayıtlı sipariş başkasınınsa takip kodu boş kalır", async () => {
    sessionStorage.setItem("donanex.order.a", JSON.stringify({ orderNumber: "DX-1", trackingCode: "KOD-1" }));
    const { w } = await ac(TrackOrderView, { query: { no: "DX-9" } });
    expect(w.find("#orderNumber").element.value).toBe("DX-9");
    expect(w.find("#trackingCode").element.value).toBe("");
  });

  it("güvenli olmayan kargo bağlantısı (javascript:) çizilmez, https çizilir", async () => {
    const guvensiz = { ...SIPARIS, packages: [{ ...SIPARIS.packages[0], trackingUrl: "javascript:alert(1)" }] };
    api.post.mockResolvedValueOnce(guvensiz);
    const a = await ac(TrackOrderView);
    await a.w.find("#orderNumber").setValue("DX-100");
    await a.w.find("#trackingCode").setValue("k");
    await a.w.find("form").trigger("submit");
    await flushPromises();
    expect(a.w.html()).not.toContain("javascript:");
    expect(a.w.findAll("a").some((x) => x.attributes("href") === "https://kargo.test/TRK123")).toBe(false);
    temizle();

    api.post.mockResolvedValueOnce(SIPARIS);
    const b = await ac(TrackOrderView);
    await b.w.find("#orderNumber").setValue("DX-100");
    await b.w.find("#trackingCode").setValue("k");
    await b.w.find("form").trigger("submit");
    await flushPromises();
    expect(b.w.findAll("a").some((x) => x.attributes("href") === "https://kargo.test/TRK123")).toBe(true);
  });
});

describe("Mağaza sayfası", () => {
  const MAGAZA = { slug: "m1", name: "Mağaza Bir", description: "Bilgisayar parçaları", productCount: 42, logoUrl: null };

  it("mağaza ve ürünleri yüklenir; ürün isteği mağaza süzgeciyle ve sayfa boyutu 20 ile atılır", async () => {
    yanitla(api, {
      "/storefront/stores/m1": MAGAZA,
      "/products": { items: [urun("1", "Ekran Kartı"), urun("2", "Mouse")], total: 2, page: 1, pages: 1 }
    });
    const { w } = await ac(StoreView, { params: { slug: "m1" } });
    expect(w.find("h1").text()).toBe("Mağaza Bir");
    expect(w.text()).toContain("Bilgisayar parçaları");
    expect(w.text()).toContain("42 ürün satışta");
    expect(w.text()).toContain("Ekran Kartı");
    expect(w.text()).toContain("Mouse");
    expect(api.get).toHaveBeenCalledWith("/products?store=m1&page=1&pageSize=20");
  });

  it("mağazada ürün yoksa boş durum çıkar", async () => {
    yanitla(api, { "/storefront/stores/m1": MAGAZA, "/products": { items: [], total: 0, page: 1, pages: 1 } });
    const { w } = await ac(StoreView, { params: { slug: "m1" } });
    expect(w.text()).toContain("Bu mağazada henüz ürün yok");
  });

  it("mağaza bulunamazsa 'Mağaza bulunamadı' ve mağazalara dönüş bağlantısı çıkar; ürün istenmez", async () => {
    yanitla(api, { "/storefront/stores/yok": hata("Bulunamadı") });
    const { w } = await ac(StoreView, { params: { slug: "yok" } });
    expect(w.find("h1").text()).toBe("Mağaza bulunamadı");
    expect(w.text()).toContain("Mağazalara dön");
    expect(api.get.mock.calls.some(([yol]) => yol.startsWith("/products"))).toBe(false);
  });

  it("'Sonraki' sayfa düğmesi ikinci sayfayı ister", async () => {
    yanitla(api, {
      "/storefront/stores/m1": MAGAZA,
      "/products": (yol) =>
        yol.includes("page=2")
          ? { items: [urun("3", "Klavye")], total: 21, page: 2, pages: 2 }
          : { items: [urun("1", "Ekran Kartı")], total: 21, page: 1, pages: 2 }
    });
    const { w } = await ac(StoreView, { params: { slug: "m1" } });
    expect(w.text()).toContain("sayfa 1 / 2");
    await dugme(w, "Sonraki").trigger("click");
    await flushPromises();
    expect(api.get).toHaveBeenCalledWith("/products?store=m1&page=2&pageSize=20");
    expect(w.text()).toContain("Klavye");
  });

  it("üçüncü sayfadayken mağaza değişirse sayfa 1'e dönüp yeni mağazayı yükler", async () => {
    yanitla(api, {
      "/storefront/stores/m1": MAGAZA,
      "/storefront/stores/m2": { ...MAGAZA, slug: "m2", name: "Mağaza İki" },
      "/products": (yol) => ({ items: [urun("1", "Ekran Kartı")], total: 60, page: Number(/page=(\d+)/.exec(yol)[1]), pages: 3 })
    });
    const { w, yonlendirici } = await ac(StoreView, { params: { slug: "m1" } });
    await dugme(w, "Sonraki").trigger("click");
    await flushPromises();
    await dugme(w, "Sonraki").trigger("click");
    await flushPromises();
    expect(api.get).toHaveBeenCalledWith("/products?store=m1&page=3&pageSize=20");
    api.get.mockClear();
    yonlendirici.currentRoute.value.params.slug = "m2";
    await flushPromises();
    expect(w.find("h1").text()).toBe("Mağaza İki");
    expect(api.get).toHaveBeenCalledWith("/products?store=m2&page=1&pageSize=20");
    expect(api.get.mock.calls.some(([y]) => y.includes("store=m2") && y.includes("page=3"))).toBe(false);
  });
});

describe("Marka sayfası", () => {
  const MARKA = {
    slug: "asus",
    name: "Asus",
    description: "Tayvan merkezli üretici",
    productCount: 9,
    verified: false,
    stores: [{ slug: "m1", name: "Mağaza Bir", productCount: 4 }]
  };

  it("marka, ürünleri ve satan mağazalar çizilir; ürünler marka süzgeciyle istenir", async () => {
    yanitla(api, { "/brands/asus": MARKA, "/products": { items: [urun("1", "Asus Dual RTX")] } });
    const { w } = await ac(BrandView, { params: { slug: "asus" } });
    expect(w.find("h1").text()).toBe("Asus");
    expect(w.text()).toContain("Tayvan merkezli üretici");
    expect(w.text()).toContain("Asus Dual RTX");
    expect(w.text()).toContain("Bu markayı satan mağazalar");
    expect(w.text()).toContain("Mağaza Bir");
    expect(api.get).toHaveBeenCalledWith("/products?brand=asus&pageSize=20");
  });

  it("'Doğrulanmış marka' rozeti yalnızca sunucu verified=true derse çıkar", async () => {
    yanitla(api, { "/brands/asus": MARKA, "/products": { items: [] } });
    const a = await ac(BrandView, { params: { slug: "asus" } });
    expect(a.w.text()).not.toContain("Doğrulanmış marka");
    temizle();
    yanitla(api, { "/brands/asus": { ...MARKA, verified: true }, "/products": { items: [] } });
    const b = await ac(BrandView, { params: { slug: "asus" } });
    expect(b.w.text()).toContain("Doğrulanmış marka");
  });

  it("marka bulunamazsa 'Marka bulunamadı' ve ürünlere dönüş bağlantısı çıkar", async () => {
    yanitla(api, { "/brands/yok": hata("Bulunamadı") });
    const { w } = await ac(BrandView, { params: { slug: "yok" } });
    expect(w.find("h1").text()).toBe("Marka bulunamadı");
    expect(w.text()).toContain("Ürünlere dön");
  });

  it("slug değişince yeni marka yüklenir", async () => {
    yanitla(api, {
      "/brands/asus": MARKA,
      "/brands/msi": { ...MARKA, slug: "msi", name: "MSI", stores: [] },
      "/products": { items: [] }
    });
    const { w, yonlendirici } = await ac(BrandView, { params: { slug: "asus" } });
    yonlendirici.currentRoute.value.params.slug = "msi";
    await flushPromises();
    expect(w.find("h1").text()).toBe("MSI");
    expect(w.text()).not.toContain("Bu markayı satan mağazalar");
  });

  it("slug'daki özel karakterler ürün isteğinde kodlanır", async () => {
    yanitla(api, { "/brands/": { ...MARKA, slug: "a&b" }, "/products": { items: [] } });
    await ac(BrandView, { params: { slug: "a&b" } });
    expect(api.get).toHaveBeenCalledWith("/products?brand=a%26b&pageSize=20");
  });
});

describe("Destek formu", () => {
  const dolu = async (w) => {
    await w.find("#subject").setValue("Kargom gelmedi");
    await w.find("#message").setValue("Üç gündür bekliyorum.");
  };
  const dosya = (ad, tur, boyut = 100) => {
    const f = new File(["x"], ad, { type: tur });
    Object.defineProperty(f, "size", { value: boyut });
    return f;
  };
  const sec = async (w, ...dosyalar) => {
    const girdi = w.find('input[type="file"]');
    Object.defineProperty(girdi.element, "files", { value: dosyalar, configurable: true });
    await girdi.trigger("change");
  };

  it("misafir: ad ve e-posta boş gelir, dosya eklenemeyeceği söylenir; talep gönderilince konu/mesaj temizlenir", async () => {
    api.post.mockResolvedValue({ id: "t1" });
    const { w } = await ac(SupportView);
    expect(w.find("#email").element.value).toBe("");
    expect(w.text()).toContain("Dosya eklemek için giriş yapmanız gerekir.");
    expect(w.find('input[type="file"]').exists()).toBe(false);
    await w.find("#fullName").setValue("Misafir");
    await w.find("#email").setValue("m@x.test");
    await dolu(w);
    await w.find("form").trigger("submit");
    await flushPromises();
    expect(api.post).toHaveBeenCalledWith("/support/tickets", {
      email: "m@x.test",
      fullName: "Misafir",
      subject: "Kargom gelmedi",
      message: "Üç gündür bekliyorum."
    });
    expect(w.text()).toContain("Talebiniz alındı");
    expect(w.find("#subject").element.value).toBe("");
    expect(w.find("#message").element.value).toBe("");
    expect(w.find("#email").element.value).toBe("m@x.test");
  });

  it("giriş yapmış üyede ad ve e-posta hesaptan dolu gelir", async () => {
    const { w } = await ac(SupportView, { kullanici: UYE });
    expect(w.find("#fullName").element.value).toBe("Ada Yılmaz");
    expect(w.find("#email").element.value).toBe("ada@x.test");
    expect(w.find('input[type="file"]').exists()).toBe(true);
  });

  it("üye: geçerli ekler talepten sonra talebin ek adresine yüklenir; başarı mesajı ek sayısını söyler", async () => {
    api.post.mockResolvedValue({ id: "t9" });
    api.uploadNamed.mockResolvedValue({});
    const { w } = await ac(SupportView, { kullanici: UYE });
    await dolu(w);
    await sec(w, dosya("a.png", "image/png"), dosya("b.pdf", "application/pdf"));
    await w.find("form").trigger("submit");
    await flushPromises();
    expect(api.uploadNamed).toHaveBeenCalledTimes(2);
    expect(api.uploadNamed.mock.calls[0][0]).toBe("/me/tickets/t9/ekler");
    expect(w.text()).toContain("2 dosya eklendi.");
  });

  it("desteklenmeyen tür ve 5 MB'ı aşan dosya listeye girmez, nedeni yazılır", async () => {
    const { w } = await ac(SupportView, { kullanici: UYE });
    await sec(w, dosya("not.txt", "text/plain"));
    expect(w.text()).toContain("not.txt: yalnızca PNG, JPEG, WebP ve PDF eklenebilir.");
    await sec(w, dosya("dev.png", "image/png", 6 * 1024 * 1024));
    expect(w.text()).toContain("dev.png: en fazla 5 MB olabilir (6.0 MB).");
    expect(w.findAll("ul li").length).toBe(0);
  });

  it("en fazla 5 dosya eklenebilir; altıncısı reddedilir", async () => {
    const { w } = await ac(SupportView, { kullanici: UYE });
    await sec(w, ...Array.from({ length: 6 }, (_, i) => dosya(`d${i}.png`, "image/png")));
    expect(w.text()).toContain("En fazla 5 dosya eklenebilir.");
    expect(w.findAll("ul li").length).toBe(5);
  });

  it("bir ek yüklenemezse talep yine alınır, eksik dosya adıyla uyarılır", async () => {
    api.post.mockResolvedValue({ id: "t2" });
    api.uploadNamed.mockResolvedValueOnce({}).mockRejectedValueOnce(hata("Dosya çok büyük"));
    const { w } = await ac(SupportView, { kullanici: UYE });
    await dolu(w);
    await sec(w, dosya("iyi.png", "image/png"), dosya("kotu.png", "image/png"));
    await w.find("form").trigger("submit");
    await flushPromises();
    expect(w.text()).toContain("Talebiniz alındı");
    expect(w.text()).toContain("1 dosya eklendi.");
    expect(w.text()).toContain("Bazı dosyalar eklenemedi");
    expect(w.text()).toContain("kotu.png (Dosya çok büyük)");
  });

  it("talep açılamazsa hata gösterilir, başarı kutusu çıkmaz ve yazılan metin korunur", async () => {
    api.post.mockRejectedValue(hata("Çok sık talep gönderdiniz."));
    const { w } = await ac(SupportView, { kullanici: UYE });
    await dolu(w);
    await w.find("form").trigger("submit");
    await flushPromises();
    expect(w.text()).toContain("Çok sık talep gönderdiniz.");
    expect(w.text()).not.toContain("Talebiniz alındı");
    expect(w.find("#message").element.value).toBe("Üç gündür bekliyorum.");
    expect(api.uploadNamed).not.toHaveBeenCalled();
  });
});
