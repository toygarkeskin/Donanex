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
import ReturnsView from "../src/views/store/ReturnsView.vue";
import WarrantyView from "../src/views/store/WarrantyView.vue";
import GoodsReceiptDetailView from "../src/views/store/GoodsReceiptDetailView.vue";
import { ac, yanitla, para, hata, temizle } from "./destek.js";

const KULLANICI = {
  id: "u1",
  fullName: "Sahip",
  email: "s@donanex.test",
  roles: ["STORE_OWNER"],
  isSystemAdmin: false,
  stores: [{ id: "m1", slug: "teknoloji-evi", name: "Teknoloji Evi" }]
};
const PARAM = { storeSlug: "teknoloji-evi" };
const sekme = (w, ad) => w.findAll("[role=tab]").find((b) => b.text() === ad);
const dugme = (w, ad) => w.findAll("button").find((b) => b.text().includes(ad));

beforeEach(() => {
  vi.clearAllMocks();
  vi.spyOn(console, "warn").mockImplementation(() => {});
});
afterEach(() => {
  temizle();
  vi.restoreAllMocks();
});

/* ---------------------------------------------------------------- iadeler */

const IADE = (ek = {}) => ({
  id: "r1",
  reference: "IA-001",
  orderNumber: "DX-1",
  customerName: "Ada Yılmaz",
  status: "requested",
  reason: "defective",
  total: para(300000),
  refund: null,
  createdAt: "2026-03-01T10:00:00Z",
  items: [
    { name: "SSD", quantity: 1 },
    { name: "RAM", quantity: 2 }
  ],
  ...ek
});

describe("İadeler listesi", () => {
  const sonIstek = () => api.get.mock.calls.at(-1)[0];

  it("talepler listelenir: referans, durum, sebep, kalemler ve tutar; istek mağaza kimliğiyle atılır", async () => {
    yanitla(api, { "/stores/m1/returns": { items: [IADE()], total: 1, page: 1, pages: 1 } });
    const { w } = await ac(ReturnsView, { params: PARAM, kullanici: KULLANICI });
    expect(w.text()).toContain("IA-001");
    expect(w.text()).toContain("İnceleniyor");
    expect(w.text()).toContain("DX-1 · Ada Yılmaz · Ürün arızalı / çalışmıyor");
    expect(w.text()).toContain("1 × SSD, 2 × RAM");
    expect(w.text()).toContain("3.000,00");
    expect(sonIstek()).toBe("/stores/m1/returns?page=1");
  });

  it("tamamlanmış iadede tutar olarak iade edilen miktar, bekleyende talep toplamı yazılır", async () => {
    yanitla(api, {
      "/stores/m1/returns": {
        items: [IADE({ id: "a", reference: "IA-A", status: "completed", refund: para(100000) }), IADE({ id: "b", reference: "IA-B", refund: null })],
        total: 2,
        page: 1,
        pages: 1
      }
    });
    const { w } = await ac(ReturnsView, { params: PARAM, kullanici: KULLANICI });
    const satirlar = w.findAll("li");
    expect(satirlar[0].text()).toContain("1.000,00");
    expect(satirlar[0].text()).not.toContain("3.000,00");
    expect(satirlar[1].text()).toContain("3.000,00");
  });

  it("bilinmeyen sebep kodu olduğu gibi yazılır (boş kalmaz)", async () => {
    yanitla(api, { "/stores/m1/returns": { items: [IADE({ reason: "yeni_sebep" })], total: 1, page: 1, pages: 1 } });
    const { w } = await ac(ReturnsView, { params: PARAM, kullanici: KULLANICI });
    expect(w.text()).toContain("yeni_sebep");
  });

  it("durum sekmesi süzgeci ekler ve sayfayı 1'e alır; 'Hepsi' süzgeci kaldırır", async () => {
    yanitla(api, { "/stores/m1/returns": { items: [IADE()], total: 1, page: 1, pages: 1 } });
    const { w } = await ac(ReturnsView, { params: PARAM, kullanici: KULLANICI });
    await sekme(w, "Tamamlanan").trigger("click");
    await flushPromises();
    expect(sonIstek()).toBe("/stores/m1/returns?status=completed&page=1");
    expect(sekme(w, "Tamamlanan").attributes("aria-selected")).toBe("true");
    expect(sekme(w, "Hepsi").attributes("aria-selected")).toBe("false");
    await sekme(w, "Hepsi").trigger("click");
    await flushPromises();
    expect(sonIstek()).toBe("/stores/m1/returns?page=1");
  });

  it("3. sayfadayken sekme değişirse sayfa 1'e döner", async () => {
    yanitla(api, {
      "/stores/m1/returns": (yol) => ({ items: [IADE()], total: 60, page: Number(/page=(\d+)/.exec(yol)[1]), pages: 3 })
    });
    const { w } = await ac(ReturnsView, { params: PARAM, kullanici: KULLANICI });
    await dugme(w, "Sonraki").trigger("click");
    await flushPromises();
    await dugme(w, "Sonraki").trigger("click");
    await flushPromises();
    expect(sonIstek()).toBe("/stores/m1/returns?page=3");
    await sekme(w, "Bekleyen").trigger("click");
    await flushPromises();
    expect(sonIstek()).toBe("/stores/m1/returns?status=requested&page=1");
  });

  it("liste boşsa 'İade talebi yok' çıkar", async () => {
    yanitla(api, { "/stores/m1/returns": { items: [], total: 0, page: 1, pages: 1 } });
    const { w } = await ac(ReturnsView, { params: PARAM, kullanici: KULLANICI });
    expect(w.text()).toContain("İade talebi yok");
  });
});

/* ----------------------------------------------------------------- garanti */

const GARANTI = (ek = {}) => ({
  id: "g1",
  reference: "GR-001",
  orderNumber: "DX-2",
  customerName: "Can Demir",
  status: "requested",
  productName: "Klavye",
  quantity: 2,
  description: "Tuşlar basmıyor",
  resolution: null,
  createdAt: "2026-03-02T10:00:00Z",
  ...ek
});

describe("Garanti listesi", () => {
  const sonIstek = () => api.get.mock.calls.at(-1)[0];

  it("talepler listelenir: referans, durum, adet × ürün, sipariş, müşteri ve arıza açıklaması", async () => {
    yanitla(api, { "/stores/m1/warranty-claims": { items: [GARANTI()], total: 1, page: 1, pages: 1 } });
    const { w } = await ac(WarrantyView, { params: PARAM, kullanici: KULLANICI });
    expect(w.text()).toContain("GR-001");
    expect(w.text()).toContain("İnceleniyor");
    expect(w.text()).toContain("2 × Klavye");
    expect(w.text()).toContain("DX-2 · Can Demir · Tuşlar basmıyor");
    expect(sonIstek()).toBe("/stores/m1/warranty-claims?page=1");
  });

  it("sonuç yalnızca sonuçlanmış talepte yazılır; kod Türkçe karşılığına çevrilir", async () => {
    yanitla(api, {
      "/stores/m1/warranty-claims": {
        items: [GARANTI({ id: "a", reference: "GR-A", status: "resolved", resolution: "replaced" }), GARANTI({ id: "b", reference: "GR-B" })],
        total: 2,
        page: 1,
        pages: 1
      }
    });
    const { w } = await ac(WarrantyView, { params: PARAM, kullanici: KULLANICI });
    const satirlar = w.findAll("li");
    expect(satirlar[0].text()).toContain("Yenisiyle değiştirildi");
    expect(satirlar[1].text()).not.toContain("Yenisiyle değiştirildi");
    expect(satirlar[1].text()).not.toContain("Onarıldı");
  });

  it("'Sonuçlanan' sekmesi resolved süzgeci gönderir", async () => {
    yanitla(api, { "/stores/m1/warranty-claims": { items: [GARANTI()], total: 1, page: 1, pages: 1 } });
    const { w } = await ac(WarrantyView, { params: PARAM, kullanici: KULLANICI });
    await sekme(w, "Sonuçlanan").trigger("click");
    await flushPromises();
    expect(sonIstek()).toBe("/stores/m1/warranty-claims?status=resolved&page=1");
  });

  it("3. sayfadayken sekme değişirse sayfa 1'e döner", async () => {
    yanitla(api, {
      "/stores/m1/warranty-claims": (yol) => ({ items: [GARANTI()], total: 60, page: Number(/page=(\d+)/.exec(yol)[1]), pages: 3 })
    });
    const { w } = await ac(WarrantyView, { params: PARAM, kullanici: KULLANICI });
    await dugme(w, "Sonraki").trigger("click");
    await flushPromises();
    await dugme(w, "Sonraki").trigger("click");
    await flushPromises();
    await sekme(w, "Reddedilen").trigger("click");
    await flushPromises();
    expect(sonIstek()).toBe("/stores/m1/warranty-claims?status=rejected&page=1");
  });

  it("liste boşsa 'Garanti talebi yok' çıkar", async () => {
    yanitla(api, { "/stores/m1/warranty-claims": { items: [], total: 0, page: 1, pages: 1 } });
    const { w } = await ac(WarrantyView, { params: PARAM, kullanici: KULLANICI });
    expect(w.text()).toContain("Garanti talebi yok");
  });
});

/* --------------------------------------------------------- mal kabul ayrıntı */

const KABUL = (ek = {}) => ({
  reference: "MK-001",
  createdAt: "2026-03-03T10:00:00Z",
  supplierName: "Tedarik A.Ş.",
  supplierTaxNumber: "1234567890",
  invoiceNumber: "FT-55",
  invoiceDate: "2026-03-02T00:00:00Z",
  createdBy: "Sahip",
  note: "Koli hasarsız",
  totalCost: para(500000),
  items: [{ productId: "p1", name: "SSD 1TB", quantity: 5, unitCost: para(100000), lineTotal: para(500000), sku: "SSD-1T" }],
  ...ek
});
const kabulAc = (kayit) => {
  yanitla(api, { "/stores/m1/goods-receipts/MK-001": kayit });
  return ac(GoodsReceiptDetailView, { params: { ...PARAM, receiptRef: "MK-001" }, kullanici: KULLANICI });
};

describe("Mal kabul ayrıntısı", () => {
  it("tedarikçi, fatura, kaydeden, not, kalemler ve toplam alış çizilir", async () => {
    const { w } = await kabulAc(KABUL());
    expect(w.text()).toContain("MK-001");
    expect(w.text()).toContain("Tedarik A.Ş.");
    expect(w.text()).toContain("VKN 1234567890");
    expect(w.text()).toContain("FT-55");
    expect(w.text()).toContain("Sahip");
    expect(w.text()).toContain("Koli hasarsız");
    expect(w.text()).toContain("SSD 1TB");
    expect(w.text()).toContain("5 × ₺1.000,00");
    expect(w.text()).toContain("SSD-1T");
    expect(w.text()).toContain("Toplam alış");
    expect(w.text()).toContain("5.000,00");
    expect(api.get).toHaveBeenCalledWith("/stores/m1/goods-receipts/MK-001");
  });

  it("fatura, vergi no, kaydeden ve not yoksa: fatura ve kaydeden '—' olur, vergi no ve not hiç çizilmez", async () => {
    const { w } = await kabulAc(KABUL({ supplierTaxNumber: null, invoiceNumber: null, invoiceDate: null, createdBy: null, note: null }));
    expect(w.text()).not.toContain("VKN");
    expect(w.text()).not.toContain("Koli hasarsız");
    expect(w.text().match(/—/g)?.length).toBe(2);
  });

  it("kalem SKU'su yoksa nokta ve boş SKU çizilmez", async () => {
    const { w } = await kabulAc(KABUL({ items: [{ productId: "p1", name: "SSD 1TB", quantity: 1, unitCost: para(100000), lineTotal: para(100000), sku: null }] }));
    expect(w.text()).toContain("1 × ₺1.000,00");
    expect(w.text()).not.toContain("·");
  });

  it("yükleme hatası uyarı olarak gösterilir ve ayrıntı çizilmez", async () => {
    yanitla(api, { "/stores/m1/goods-receipts/MK-001": hata("Kayıt bulunamadı.") });
    const { w } = await ac(GoodsReceiptDetailView, { params: { ...PARAM, receiptRef: "MK-001" }, kullanici: KULLANICI });
    expect(w.text()).toContain("Kayıt bulunamadı.");
    expect(w.text()).not.toContain("Toplam alış");
  });

  it("kaydın değiştirilemeyeceği ve düzeltme yolu yazar", async () => {
    const { w } = await kabulAc(KABUL());
    expect(w.text()).toContain("Bu kayıt değiştirilemez.");
    expect(w.text()).toContain("ürün formundaki stokla düzeltin");
  });

  it("adresteki kayıt numarası değişince yeni kayıt istenir", async () => {
    yanitla(api, {
      "/stores/m1/goods-receipts/MK-001": KABUL(),
      "/stores/m1/goods-receipts/MK-002": KABUL({ reference: "MK-002", supplierName: "Başka Ltd." })
    });
    const { w, yonlendirici } = await ac(GoodsReceiptDetailView, { params: { ...PARAM, receiptRef: "MK-001" }, kullanici: KULLANICI });
    yonlendirici.currentRoute.value.params.receiptRef = "MK-002";
    await flushPromises();
    expect(w.text()).toContain("Başka Ltd.");
    expect(api.get).toHaveBeenCalledWith("/stores/m1/goods-receipts/MK-002");
  });
});
