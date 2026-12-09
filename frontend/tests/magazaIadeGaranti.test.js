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
import ReturnDetailView from "../src/views/store/ReturnDetailView.vue";
import WarrantyDetailView from "../src/views/store/WarrantyDetailView.vue";
import { ac, yanitla, para, hata, temizle } from "./destek.js";

const KULLANICI = {
  fullName: "Sahip", email: "s@donanex.test", roles: ["STORE_OWNER"], isSystemAdmin: false,
  stores: [{ id: "m1", slug: "teknoloji-evi", name: "Teknoloji Evi" }]
};
const toasts = () => useToastStore().items.map((i) => i.message);
const dugme = (w, ad) => w.findAll("button").find((b) => b.text() === ad);
const radio = (w, deger) => w.findAll("input[type=radio]").find((r) => r.element.value === deger);

beforeEach(() => {
  vi.clearAllMocks();
  vi.spyOn(console, "warn").mockImplementation(() => {});
  window.scrollTo = () => {};
});
afterEach(() => {
  temizle();
  vi.restoreAllMocks();
});

/* ------------------------------------------------------------------ iade */

const IADE = (ek = {}) => ({
  reference: "IA-001", orderNumber: "DX-1", status: "requested", note: "Çalışmıyor", storeNote: null,
  total: para(300000), refund: null, completedAt: null,
  items: [
    { productId: "p1", name: "SSD", quantity: 1, unitPrice: para(100000), lineTotal: para(100000), condition: null },
    { productId: "p2", name: "RAM", quantity: 2, unitPrice: para(100000), lineTotal: para(200000), condition: null }
  ],
  ...ek
});
function iade(talep = IADE()) {
  yanitla(api, { "/stores/m1/returns/IA-001": talep });
  return ac(ReturnDetailView, { params: { storeSlug: "teknoloji-evi", returnRef: "IA-001" }, kullanici: KULLANICI });
}

describe("İade ayrıntısı: karar", () => {
  it("talep açıkken Onayla ve Reddet görünür; tamamlama bölümü görünmez", async () => {
    const { w } = await iade();
    expect(dugme(w, "Onayla")).toBeDefined();
    expect(dugme(w, "Reddet")).toBeDefined();
    expect(dugme(w, "İadeyi tamamla")).toBeUndefined();
  });

  it("gerekçesiz reddetme sunucuya gitmez, uyarı çıkar", async () => {
    const { w } = await iade();
    await dugme(w, "Reddet").trigger("click");
    await flushPromises();
    expect(api.post).not.toHaveBeenCalled();
    expect(toasts()).toContain("Reddetme gerekçesini yazın; müşteriye iletilecek.");
  });

  it("boşluktan ibaret gerekçe de gerekçe sayılmaz", async () => {
    const { w } = await iade();
    await w.find("#iade-not").setValue("   ");
    await dugme(w, "Reddet").trigger("click");
    expect(api.post).not.toHaveBeenCalled();
  });

  it("gerekçeli reddetme kırpılmış notla gider ve ayrıntı yenilenir", async () => {
    const { w } = await iade();
    api.post.mockResolvedValue({ message: "İade reddedildi." });
    const onceki = api.get.mock.calls.length;
    await w.find("#iade-not").setValue("  Ürün kullanılmış  ");
    await dugme(w, "Reddet").trigger("click");
    await flushPromises();
    expect(api.post).toHaveBeenCalledWith("/stores/m1/returns/IA-001/decision", { decision: "reject", note: "Ürün kullanılmış" });
    expect(toasts()).toContain("İade reddedildi.");
    expect(api.get.mock.calls.length).toBe(onceki + 1);
  });

  it("notsuz onay serbesttir: note null gider", async () => {
    const { w } = await iade();
    api.post.mockResolvedValue({ message: "Onaylandı." });
    await dugme(w, "Onayla").trigger("click");
    await flushPromises();
    expect(api.post).toHaveBeenCalledWith("/stores/m1/returns/IA-001/decision", { decision: "approve", note: null });
  });
});

describe("İade ayrıntısı: tamamlama (para iadesi)", () => {
  const onayli = () => iade(IADE({ status: "approved" }));

  it("her kalem için durum seçilene kadar 'İadeyi tamamla' kapalıdır", async () => {
    const { w } = await onayli();
    const tamam = () => dugme(w, "İadeyi tamamla").attributes("disabled");
    expect(tamam()).toBeDefined();
    await w.find("input[name='durum-p1'][value='resaleable']").setValue(true);
    expect(tamam()).toBeDefined();
    await w.find("input[name='durum-p2'][value='damaged']").setValue(true);
    expect(tamam()).toBeUndefined();
  });

  it("iade tutarı onay metninde görünür", async () => {
    const { w } = await onayli();
    expect(w.text()).toContain("3.000,00");
    expect(w.text()).toContain("geri alınamaz");
  });

  it("kalem durumları sunucuya gider; stoğa dönen ürün sayısı bildirilir", async () => {
    const { w } = await onayli();
    api.post.mockResolvedValue({ message: "İade tamamlandı.", restocked: 1 });
    await w.find("input[name='durum-p1'][value='resaleable']").setValue(true);
    await w.find("input[name='durum-p2'][value='damaged']").setValue(true);
    await dugme(w, "İadeyi tamamla").trigger("click");
    await flushPromises();
    expect(api.post).toHaveBeenCalledWith("/stores/m1/returns/IA-001/complete", {
      items: [{ productId: "p1", condition: "resaleable" }, { productId: "p2", condition: "damaged" }]
    });
    expect(toasts()).toContain("İade tamamlandı. 1 ürün stoğa döndü.");
  });

  it("hepsi hasarlıysa 'stoğa döndü' eklenmez", async () => {
    const { w } = await onayli();
    api.post.mockResolvedValue({ message: "İade tamamlandı.", restocked: 0 });
    await w.find("input[name='durum-p1'][value='damaged']").setValue(true);
    await w.find("input[name='durum-p2'][value='damaged']").setValue(true);
    await dugme(w, "İadeyi tamamla").trigger("click");
    await flushPromises();
    expect(toasts()).toContain("İade tamamlandı.");
  });

  it("tamamlanmış iade özet çizer, tamamlama bölümü çıkmaz", async () => {
    const { w } = await iade(IADE({ status: "completed", completedAt: "2026-11-10T10:00:00Z", refund: para(300000) }));
    expect(w.text()).toContain("para iadesi kaydedildi");
    expect(dugme(w, "İadeyi tamamla")).toBeUndefined();
    expect(dugme(w, "Onayla")).toBeUndefined();
  });

  it("yükleme hatası uyarı olarak gösterilir", async () => {
    yanitla(api, { "/stores/m1/returns/IA-001": hata("İade bulunamadı") });
    const { w } = await ac(ReturnDetailView, { params: { storeSlug: "teknoloji-evi", returnRef: "IA-001" }, kullanici: KULLANICI });
    expect(w.text()).toContain("İade bulunamadı");
  });
});

/* --------------------------------------------------------------- garanti */

const GARANTI = (ek = {}) => ({
  reference: "GA-001", orderNumber: "DX-1", status: "requested", note: "Açılmıyor", storeNote: null,
  productName: "Monitör", quantity: 2, stock: 5, unitPrice: para(500000), resolution: null, refund: null, resolvedAt: null,
  ...ek
});
function garanti(talep = GARANTI()) {
  yanitla(api, { "/stores/m1/warranty-claims/GA-001": talep });
  return ac(WarrantyDetailView, { params: { storeSlug: "teknoloji-evi", claimRef: "GA-001" }, kullanici: KULLANICI });
}

describe("Garanti ayrıntısı: karar", () => {
  it("gerekçesiz reddetme gitmez; gerekçeliyle gider; kabul notsuz serbesttir", async () => {
    const { w } = await garanti();
    await dugme(w, "Reddet").trigger("click");
    expect(api.post).not.toHaveBeenCalled();
    expect(toasts()).toContain("Reddetme gerekçesini yazın; müşteriye iletilecek.");

    api.post.mockResolvedValue({ message: "Garanti reddedildi." });
    await w.find("#garanti-not").setValue("Fiziksel hasar var");
    await dugme(w, "Reddet").trigger("click");
    await flushPromises();
    expect(api.post).toHaveBeenLastCalledWith("/stores/m1/warranty-claims/GA-001/decision", { decision: "reject", note: "Fiziksel hasar var" });

    await dugme(w, "Kabul et").trigger("click");
    await flushPromises();
    expect(api.post).toHaveBeenLastCalledWith("/stores/m1/warranty-claims/GA-001/decision", { decision: "approve", note: null });
  });
});

describe("Garanti ayrıntısı: sonuçlandırma", () => {
  const kabullu = (ek) => garanti(GARANTI({ status: "approved", ...ek }));

  it("sonuç seçilmeden 'Sonuçlandır' kapalıdır", async () => {
    const { w } = await kabullu();
    expect(dugme(w, "Sonuçlandır").attributes("disabled")).toBeDefined();
    await radio(w, "refunded").setValue(true);
    expect(dugme(w, "Sonuçlandır").attributes("disabled")).toBeUndefined();
  });

  it("onarımda not zorunludur: notsuz gitmez, notlu gider", async () => {
    const { w } = await kabullu();
    await radio(w, "repaired").setValue(true);
    await dugme(w, "Sonuçlandır").trigger("click");
    expect(api.post).not.toHaveBeenCalled();
    expect(toasts()).toContain("Onarımda ne yapıldığını yazın.");

    api.post.mockResolvedValue({ message: "Sonuçlandı." });
    await w.find("#garanti-sonuc-not").setValue("Anakart değişti");
    await dugme(w, "Sonuçlandır").trigger("click");
    await flushPromises();
    expect(api.post).toHaveBeenCalledWith("/stores/m1/warranty-claims/GA-001/resolve", { resolution: "repaired", note: "Anakart değişti" });
  });

  it("değiştirmede stok yetmiyorsa uyarı çıkar ve düğme kapanır", async () => {
    const { w } = await kabullu({ stock: 1, quantity: 2 });
    await radio(w, "replaced").setValue(true);
    expect(w.text()).toContain("stok yetmiyor");
    expect(dugme(w, "Sonuçlandır").attributes("disabled")).toBeDefined();
  });

  it("stok yetiyorsa değiştirme serbesttir (stok tam eşitken de)", async () => {
    const { w } = await kabullu({ stock: 2, quantity: 2 });
    await radio(w, "replaced").setValue(true);
    expect(w.text()).not.toContain("stok yetmiyor");
    expect(dugme(w, "Sonuçlandır").attributes("disabled")).toBeUndefined();
  });

  it("ücret iadesinde tutar birim fiyat × adettir", async () => {
    const { w } = await kabullu({ quantity: 2, unitPrice: para(500000) });
    expect(w.text()).toContain("10.000,00");
  });

  it("sonuçlanmış talep özet çizer, sonuç bölümü çıkmaz", async () => {
    const { w } = await garanti(GARANTI({ status: "resolved", resolution: "refunded", resolvedAt: "2026-11-10T10:00:00Z", refund: para(1000000) }));
    expect(w.text()).toContain("Ücreti iade edildi");
    expect(dugme(w, "Sonuçlandır")).toBeUndefined();
  });
});
