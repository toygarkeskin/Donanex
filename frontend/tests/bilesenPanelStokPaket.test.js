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
import PanelArama from "../src/components/PanelArama.vue";
import StokGecmisi from "../src/components/StokGecmisi.vue";
import AlisFiyatiGecmisi from "../src/components/AlisFiyatiGecmisi.vue";
import OrderPackages from "../src/components/OrderPackages.vue";
import GeriTusu from "../src/components/GeriTusu.vue";
import PaginationBar from "../src/components/PaginationBar.vue";
import { ac, yanitla, para, hata, temizle } from "./destek.js";

beforeEach(() => {
  vi.clearAllMocks();
  vi.spyOn(console, "warn").mockImplementation(() => {});
});
afterEach(() => {
  temizle();
  window.history.replaceState(null, "");
  vi.restoreAllMocks();
});

describe("Panel sayfa araması", () => {
  const OGELER = [
    { label: "Siparişler", grup: "Mağaza", to: { name: "store-orders" }, icon: "kargo" },
    { label: "İadeler", grup: "Mağaza", to: { name: "store-returns" }, icon: "iade" },
    { label: "Kullanıcılar", grup: "Yönetim", to: { name: "admin-users" }, icon: "hesap" }
  ];
  const arama = () => ac(PanelArama, { props: { ogeler: OGELER } });
  const pencere = (w) => w.find("[role=dialog]");
  const tusla = (ek) => document.dispatchEvent(new KeyboardEvent("keydown", { bubbles: true, cancelable: true, ...ek }));
  const secili = (w) => w.find("li button.bg-brand-50").text();

  it("düğmeyle açılır, yazı kutusu odaklanır ve tüm sayfalar listelenir", async () => {
    const { w } = await arama();
    await w.find("button[aria-label='Panelde sayfa ara']").trigger("click");
    await flushPromises();
    expect(pencere(w).exists()).toBe(true);
    expect(document.activeElement).toBe(w.find("input[aria-label='Sayfa adı']").element);
    expect(w.findAll("li button")).toHaveLength(3);
  });

  it("Ctrl+K ve Cmd+K açıp kapatır; varsayılan tarayıcı kısayolu engellenir", async () => {
    const { w } = await arama();
    const olay = new KeyboardEvent("keydown", { key: "k", ctrlKey: true, cancelable: true });
    document.dispatchEvent(olay);
    await flushPromises();
    expect(olay.defaultPrevented).toBe(true);
    expect(pencere(w).exists()).toBe(true);
    tusla({ key: "K", metaKey: true });
    await flushPromises();
    expect(pencere(w).exists()).toBe(false);
  });

  it("ad ya da grup adına göre Türkçe harf kurallarıyla süzer (İ → i)", async () => {
    const { w } = await arama();
    await w.find("button[aria-label='Panelde sayfa ara']").trigger("click");
    await w.find("input").setValue("iade");
    expect(w.findAll("li button").map((b) => b.text())).toEqual([expect.stringContaining("İadeler")]);
    await w.find("input").setValue("YÖNETİM");
    expect(w.findAll("li button").map((b) => b.text())).toEqual([expect.stringContaining("Kullanıcılar")]);
  });

  it("eşleşme yoksa bilgi yazılır ve Enter bir yere götürmez", async () => {
    const { w, yonlendirici } = await arama();
    await w.find("button[aria-label='Panelde sayfa ara']").trigger("click");
    await w.find("input").setValue("zzz");
    expect(w.text()).toContain("Eşleşen sayfa yok.");
    await w.find("form").trigger("submit");
    expect(yonlendirici.push).not.toHaveBeenCalled();
    expect(pencere(w).exists()).toBe(true);
  });

  it("ok tuşları seçimi döndürür; Enter seçili sayfaya gider ve pencereyi kapatır", async () => {
    const { w, yonlendirici } = await arama();
    await w.find("button[aria-label='Panelde sayfa ara']").trigger("click");
    const girdi = w.find("input");
    expect(secili(w)).toContain("Siparişler");
    await girdi.trigger("keydown", { key: "ArrowUp" });
    expect(secili(w)).toContain("Kullanıcılar");
    await girdi.trigger("keydown", { key: "ArrowDown" });
    expect(secili(w)).toContain("Siparişler");
    await girdi.trigger("keydown", { key: "ArrowDown" });
    await w.find("form").trigger("submit");
    expect(yonlendirici.push).toHaveBeenCalledWith({ name: "store-returns" });
    expect(pencere(w).exists()).toBe(false);
  });

  it("yazı değişince seçim başa döner; yeniden açılınca arama temizlenir", async () => {
    const { w } = await arama();
    await w.find("button[aria-label='Panelde sayfa ara']").trigger("click");
    await w.find("input").trigger("keydown", { key: "ArrowDown" });
    await w.find("input").setValue("ma");
    expect(secili(w)).toContain("Siparişler");
    tusla({ key: "Escape" });
    await flushPromises();
    expect(pencere(w).exists()).toBe(false);
    await w.find("button[aria-label='Panelde sayfa ara']").trigger("click");
    expect(w.find("input").element.value).toBe("");
  });

  it("arka plana tıklamak kapatır; pencerenin içine tıklamak kapatmaz; tıklanan sayfaya gidilir", async () => {
    const { w, yonlendirici } = await arama();
    await w.find("button[aria-label='Panelde sayfa ara']").trigger("click");
    await pencere(w).trigger("click");
    expect(pencere(w).exists()).toBe(true);
    await w.find("div.fixed").trigger("click");
    expect(pencere(w).exists()).toBe(false);
    await w.find("button[aria-label='Panelde sayfa ara']").trigger("click");
    await w.findAll("li button")[2].trigger("click");
    expect(yonlendirici.push).toHaveBeenCalledWith({ name: "admin-users" });
  });

  it("kapalıyken Escape bir şey yapmaz; bileşen kalkınca kısayol dinleyicisi kaldırılır", async () => {
    const { w } = await arama();
    tusla({ key: "Escape" });
    expect(pencere(w).exists()).toBe(false);
    const kaldir = vi.spyOn(document, "removeEventListener");
    temizle();
    expect(kaldir).toHaveBeenCalledWith("keydown", expect.any(Function));
  });
});

describe("Stok geçmişi", () => {
  const hareket = (id, ek = {}) => ({
    id,
    delta: 5,
    reason: "goods_receipt",
    reference: "MK-1",
    stockAfter: 15,
    createdAt: "2026-02-01T10:00:00Z",
    actorName: "Ada",
    ...ek
  });
  const goster = (yanit, props = {}) => {
    yanitla(api, { "/stores/s1/products/p1/stock-movements": yanit });
    return ac(StokGecmisi, { props: { storeId: "s1", productId: "p1", ...props } });
  };

  it("defter toplamı stokla tutuyorsa yeşil onay, tutmuyorsa kırmızı uyarı yazılır", async () => {
    const a = await goster({ items: [], ledgerTotal: 10, currentStock: 10, page: 1, pages: 1, total: 0 });
    expect(a.w.text()).toContain("Defter toplamı 10 · stok 10");
    expect(a.w.text()).toContain("✓ tutuyor");
    expect(a.w.find("p.text-emerald-700").exists()).toBe(true);
    expect(a.w.text()).toContain("Henüz hareket yok.");
    temizle();
    const b = await goster({ items: [hareket("h1")], ledgerTotal: 12, currentStock: 10, page: 1, pages: 1, total: 1 });
    expect(b.w.text()).toContain("uyuşmuyor, destek ekibine bildirin");
    expect(b.w.find("p.text-red-700").exists()).toBe(true);
  });

  it("artış '+' ve yeşil, azalış kırmızı; neden Türkçe adıyla, bilinmeyen neden olduğu gibi yazılır", async () => {
    const { w } = await goster({
      items: [
        hareket("h1"),
        hareket("h2", { delta: -2, reason: "order_placed", reference: "D-9", stockAfter: 13, actorName: null }),
        hareket("h3", { delta: 1, reason: "yeni_neden", reference: null })
      ],
      ledgerTotal: 14,
      currentStock: 14,
      page: 1,
      pages: 1,
      total: 3
    });
    const satirlar = w.findAll("li");
    expect(satirlar[0].text()).toContain("+5");
    expect(satirlar[0].find("span.text-emerald-700").exists()).toBe(true);
    expect(satirlar[0].text()).toMatch(/Mal kabul\s+· MK-1/);
    expect(satirlar[0].text()).toContain("Ada");
    expect(satirlar[0].text()).toContain("stok 15");
    expect(satirlar[1].text()).toContain("-2");
    expect(satirlar[1].text()).not.toContain("+-2");
    expect(satirlar[1].find("span.text-red-700").exists()).toBe(true);
    expect(satirlar[1].text()).toContain("Sipariş");
    expect(satirlar[2].text()).toContain("yeni_neden");
  });

  it("istek hatası gösterilir", async () => {
    const { w } = await goster(hata("Yetkiniz yok."));
    expect(w.text()).toContain("Yetkiniz yok.");
  });

  it("sayfa değişince o sayfa istenir; yenile değişince yeniden yüklenir; tek sayfada sayfa çubuğu çıkmaz", async () => {
    const { w } = await goster({ items: [hareket("h1")], ledgerTotal: 5, currentStock: 5, page: 1, pages: 2, total: 30 });
    w.findComponent(PaginationBar).vm.$emit("change", 2);
    await flushPromises();
    expect(api.get).toHaveBeenLastCalledWith("/stores/s1/products/p1/stock-movements?page=2");
    const onceki = api.get.mock.calls.length;
    await w.setProps({ yenile: 3 });
    await flushPromises();
    expect(api.get.mock.calls.length).toBe(onceki + 1);
    temizle();
    const tek = await goster({ items: [hareket("h1")], ledgerTotal: 5, currentStock: 5, page: 1, pages: 1, total: 1 });
    expect(tek.w.findComponent(PaginationBar).exists()).toBe(false);
  });
});

describe("Alış fiyatı geçmişi", () => {
  const kabul = (ek = {}) => ({
    reference: "MK-1",
    supplierName: "Tedarikçi A",
    invoiceNumber: "F-77",
    createdAt: "2026-02-01T10:00:00Z",
    unitCost: para(75000),
    quantity: 4,
    ...ek
  });
  const veri = (ek = {}) => ({
    items: [kabul()],
    lastCost: para(75000),
    averageCost: para(75000),
    totalQuantity: 4,
    price: para(100000),
    page: 1,
    pages: 1,
    total: 1,
    ...ek
  });
  const goster = (yanit) => {
    yanitla(api, { "/stores/s1/products/p1/cost-history": yanit });
    return ac(AlisFiyatiGecmisi, { props: { storeId: "s1", productId: "p1" } });
  };
  const kar = (w) => w.findAll("dd").at(3);

  it("mal kabul yoksa nereden ekleneceği söylenir", async () => {
    const { w } = await goster(veri({ items: [] }));
    expect(w.text()).toContain("Henüz mal kabul yok.");
  });

  it("son alış, ortalama, adet ve brüt kâr payı yazılır: (satış − ortalama) / satış", async () => {
    const { w } = await goster(veri());
    expect(w.text()).toContain("₺750,00");
    expect(w.text()).toContain("4 adet");
    expect(w.text()).toContain("Tedarikçi A");
    expect(w.text()).toContain("fatura F-77");
    expect(kar(w).text()).toBe("%25");
  });

  it("kâr payı bir ondalığa yuvarlanır ve Türkçe virgülle yazılır", async () => {
    const { w } = await goster(veri({ averageCost: para(66666), price: para(100000) }));
    expect(kar(w).text()).toBe("%33,3");
  });

  it("zararda kâr payı eksi ve kırmızıdır", async () => {
    const { w } = await goster(veri({ averageCost: para(120000) }));
    expect(kar(w).text()).toBe("%-20");
    expect(kar(w).classes()).toContain("text-red-700");
  });

  it("satış fiyatı yoksa ya da sıfırsa veya ortalama yoksa kâr payı '—' olur", async () => {
    const a = await goster(veri({ price: para(0) }));
    expect(kar(a.w).text()).toBe("—");
    temizle();
    const b = await goster(veri({ averageCost: null }));
    expect(kar(b.w).text()).toBe("—");
  });

  it("istek hatası gösterilir; sayfa değişince o sayfa istenir", async () => {
    const a = await goster(hata("Bulunamadı."));
    expect(a.w.text()).toContain("Bulunamadı.");
    temizle();
    const { w } = await goster(veri({ pages: 2, total: 12 }));
    w.findComponent(PaginationBar).vm.$emit("change", 2);
    await flushPromises();
    expect(api.get).toHaveBeenLastCalledWith("/stores/s1/products/p1/cost-history?page=2");
  });
});

describe("Sipariş paketleri", () => {
  const gelecek = new Date(Date.now() + 5 * 86400000).toISOString();
  const gecmis = new Date(Date.now() - 5 * 86400000).toISOString();
  const paket = (ek = {}) => ({
    id: "pk1",
    storeName: "Mağaza Bir",
    status: "delivered",
    subtotal: para(200000),
    total: para(200000),
    discount: null,
    couponCode: null,
    items: [{ productId: "p1", name: "Klavye", variantLabel: "Siyah", quantity: 2, unitPrice: para(100000), lineTotal: para(200000) }],
    carrier: null,
    trackingNumber: null,
    trackingUrl: null,
    returnableUntil: null,
    warrantyUntil: null,
    returns: [],
    warrantyClaims: [],
    refunded: null,
    ...ek
  });
  const goster = (packages, ek = {}) => ac(OrderPackages, { props: { packages, ...ek } });

  it("mağaza adı, durum, kalem, seçenek ve satır tutarı yazılır; showStore kapalıysa mağaza adı çıkmaz", async () => {
    const a = await goster([paket()]);
    expect(a.w.text()).toContain("Mağaza Bir");
    expect(a.w.text()).toContain("Teslim edildi");
    expect(a.w.text()).toContain("Siyah");
    expect(a.w.text()).toContain("2 × ₺1.000,00");
    temizle();
    const b = await goster([paket()], { showStore: false });
    expect(b.w.text()).not.toContain("Mağaza Bir");
  });

  it("kupon indirimi varsa ara toplam üstü çizili, indirimli toplam ve kupon kodu yazılır", async () => {
    const { w } = await goster([paket({ discount: para(20000), couponCode: "YAZ10", total: para(180000) })]);
    expect(w.find("s").text()).toBe("₺2.000,00");
    expect(w.text()).toContain("₺1.800,00");
    expect(w.text()).toContain("YAZ10");
    expect(w.text()).toContain("−₺200,00");
  });

  it("kargo takip bağlantısı yalnızca http/https ise ve noopener noreferrer ile çıkar", async () => {
    const a = await goster([paket({ carrier: "Aras", trackingNumber: "123", trackingUrl: "https://kargo.test/123" })]);
    const bag = a.w.find("a[href='https://kargo.test/123']");
    expect(bag.attributes("target")).toBe("_blank");
    expect(bag.attributes("rel")).toBe("noopener noreferrer");
    expect(a.w.text()).toContain("Aras");
    temizle();
    const b = await goster([paket({ carrier: "Aras", trackingNumber: "123", trackingUrl: "javascript:alert(1)" })]);
    expect(b.w.find("a").exists()).toBe(false);
    expect(b.w.text()).toContain("123");
  });

  it("iade süresi içinde teslim edilmiş pakette 'İade talebi oluştur' paketi yayar", async () => {
    const p = paket({ returnableUntil: gelecek });
    const { w } = await goster([p], { iadeIstenebilir: true });
    expect(w.text()).toContain("Son iade tarihi");
    await w.findAll("button").find((b) => b.text() === "İade talebi oluştur").trigger("click");
    expect(w.emitted("iade")[0][0]).toMatchObject({ id: "pk1" });
  });

  it("iade süresi dolmuşsa tarih yazılır ama düğme çıkmaz; açık iade talebi varken de düğme çıkmaz", async () => {
    const a = await goster([paket({ returnableUntil: gecmis })], { iadeIstenebilir: true });
    expect(a.w.text()).toContain("tarihinde doldu");
    expect(a.w.text()).not.toContain("İade talebi oluştur");
    temizle();
    const b = await goster(
      [paket({ returnableUntil: gelecek, returns: [{ id: "r1", status: "requested", items: [{ productId: "p1", quantity: 1 }] }] })],
      { iadeIstenebilir: true }
    );
    expect(b.w.text()).not.toContain("İade talebi oluştur");
  });

  it("iade istenemeyen yerlerde (mağaza ekranı gibi) iade/garanti düğmeleri ve süre satırları çıkmaz; iade listesi çıkar", async () => {
    const { w } = await goster([
      paket({
        returnableUntil: gelecek,
        warrantyUntil: gelecek,
        returns: [{ id: "r1", status: "completed", reason: "defective", items: [{ productId: "p1", quantity: 1 }] }]
      })
    ]);
    expect(w.text()).not.toContain("İade talebi oluştur");
    expect(w.text()).not.toContain("Arıza bildir");
    expect(w.text()).not.toContain("Son iade tarihi");
    expect(w.text()).not.toContain("Garanti bitişi");
  });

  it("iade süresi geçmiş ama garanti süresindeyse 'Arıza bildir (garanti)' paketi yayar; garanti de dolmuşsa çıkmaz", async () => {
    const a = await goster([paket({ returnableUntil: gecmis, warrantyUntil: gelecek })], { iadeIstenebilir: true });
    await a.w.findAll("button").find((b) => b.text() === "Arıza bildir (garanti)").trigger("click");
    expect(a.w.emitted("garanti")[0][0]).toMatchObject({ id: "pk1" });
    temizle();
    const b = await goster([paket({ returnableUntil: gecmis, warrantyUntil: gecmis })], { iadeIstenebilir: true });
    expect(b.w.text()).not.toContain("Arıza bildir");
  });

  it("teslim edilmemiş pakette iade düğmesi çıkmaz; yapılan toplam iade yazılır", async () => {
    const a = await goster([paket({ status: "shipped", returnableUntil: gelecek })], { iadeIstenebilir: true });
    expect(a.w.text()).not.toContain("İade talebi oluştur");
    temizle();
    const b = await goster([paket({ refunded: para(50000), returns: [{ id: "r1", status: "completed", items: [], reason: "defective" }] })]);
    expect(b.w.text()).toContain("Bu paket için toplam iade: ₺500,00");
  });
});

describe("Geri tuşu", () => {
  it("kök sayfalarda görünmez, diğerlerinde görünür", async () => {
    const { w, yonlendirici } = await ac(GeriTusu);
    expect(w.find("button").exists()).toBe(true);
    for (const ad of ["home", "products", "stores", "cart", "store-dashboard", "admin-dashboard"]) {
      yonlendirici.currentRoute.value.name = ad;
      await flushPromises();
      expect(w.find("button").exists()).toBe(false);
    }
    yonlendirici.currentRoute.value.name = "product";
    await flushPromises();
    expect(w.find("button").exists()).toBe(true);
  });

  it("geçmiş varsa bir geri gider; yoksa (doğrudan açılan bağlantı) ana sayfaya gider", async () => {
    const { w, yonlendirici } = await ac(GeriTusu);
    await w.find("button").trigger("click");
    expect(yonlendirici.back).not.toHaveBeenCalled();
    expect(yonlendirici.push).toHaveBeenCalledWith({ name: "home" });
    window.history.replaceState({ back: "/urunler" }, "");
    await w.find("button").trigger("click");
    expect(yonlendirici.back).toHaveBeenCalledTimes(1);
  });
});
