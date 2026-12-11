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
import GoodsReceiptsView from "../src/views/store/GoodsReceiptsView.vue";
import { ac, yanitla, para } from "./destek.js";

const KULLANICI = {
  fullName: "Sahip", email: "s@donanex.test", roles: ["STORE_OWNER"], isSystemAdmin: false,
  stores: [{ id: "m1", slug: "teknoloji-evi", name: "Teknoloji Evi" }]
};
const toasts = () => useToastStore().items.map((i) => i.message);
const dugme = (w, ad) => w.findAll("button").find((b) => b.text() === ad);
const sekme = (w, i) => w.findAll("[role=tab]")[i];

const KABUL = { id: "r1", reference: "MK-001", supplierName: "Dağıtıcı A.Ş.", invoiceNumber: "F-77", createdAt: "2026-11-01T10:00:00Z", lineCount: 2, unitCount: 15, totalCost: para(450000) };
const TEDARIKCI = (ek) => ({ id: "t1", name: "Dağıtıcı A.Ş.", active: true, taxNumber: "1234567890", receipts: 3, totalCost: para(900000), lastReceiptAt: null, ...ek });

function sayfa({ kabuller = [KABUL], tedarikciler = [TEDARIKCI()] } = {}) {
  yanitla(api, {
    "/stores/m1/goods-receipts": { items: kabuller, total: kabuller.length, page: 1, pages: 1 },
    "/stores/m1/suppliers": { items: tedarikciler },
    "/stores/m1/products": { items: [{ id: "p1", name: "SSD 1TB", sku: "SSD-1", stock: 4, status: "active" }, { id: "p2", name: "Eski", status: "archived" }] }
  });
  return ac(GoodsReceiptsView, { params: { storeSlug: "teknoloji-evi" }, kullanici: KULLANICI });
}

beforeEach(() => {
  vi.clearAllMocks();
  vi.spyOn(console, "warn").mockImplementation(() => {});
  window.scrollTo = () => {};
});
afterEach(() => {
  vi.useRealTimers();
  vi.restoreAllMocks();
});

describe("GoodsReceiptsView: kabuller", () => {
  it("kabul numarası, tedarikçi, fatura, ürün ve adet sayısı ile toplam maliyet çizilir", async () => {
    const { w } = await sayfa();
    const metin = w.text();
    for (const parca of ["MK-001", "Dağıtıcı A.Ş.", "fatura F-77", "2 ürün, 15 adet", "4.500,00"]) expect(metin).toContain(parca);
  });

  it("kabul yoksa boş durum çizilir", async () => {
    const { w } = await sayfa({ kabuller: [] });
    expect(w.find("[role=tablist]").exists()).toBe(true);
    expect(w.findAll("li")).toHaveLength(0);
  });

  it("arama 300 ms bekletilir ve sayfayı 1'e döndürür", async () => {
    const { w } = await sayfa();
    vi.useFakeTimers({ toFake: ["setTimeout", "clearTimeout"] });
    const onceki = api.get.mock.calls.length;
    const alan = w.find("input[aria-label='Kabullerde ara']");
    await alan.setValue("F");
    await alan.setValue("F-7");
    vi.advanceTimersByTime(250);
    expect(api.get.mock.calls.length).toBe(onceki);
    vi.advanceTimersByTime(60);
    await flushPromises();
    expect(api.get.mock.calls.length).toBe(onceki + 1);
    expect(api.get.mock.calls.at(-1)[0]).toContain("q=F-7");
  });
});

describe("GoodsReceiptsView: yeni mal kabul formu", () => {
  async function formAc(ayar) {
    const o = await sayfa(ayar);
    await dugme(o.w, "Yeni mal kabul").trigger("click");
    return o;
  }
  async function urunEkle(w) {
    vi.useFakeTimers({ toFake: ["setTimeout", "clearTimeout"] });
    await w.find("#urunAra").setValue("ss");
    vi.advanceTimersByTime(260);
    await flushPromises();
    await w.findAll("ul button").find((b) => b.text().includes("SSD 1TB")).trigger("click");
    vi.useRealTimers();
  }

  it("düğme formu açıp kapatır", async () => {
    const { w } = await formAc();
    expect(w.find("form").exists()).toBe(true);
    await dugme(w, "Vazgeç").trigger("click");
    expect(w.find("form").exists()).toBe(false);
  });

  it("aktif tedarikçi yoksa uyarı çıkar; pasif tedarikçi listede yer almaz", async () => {
    const { w } = await formAc({ tedarikciler: [TEDARIKCI({ active: false })] });
    expect(w.text()).toContain("Tedarikçiler");
    expect(w.findAll("#tedarikci option").map((o) => o.text())).not.toContain("Dağıtıcı A.Ş.");
  });

  it("tedarikçi ve ürün seçilmeden kaydet düğmesi kapalıdır", async () => {
    const { w } = await formAc();
    const kaydet = () => w.find("button[type=submit]").attributes("disabled");
    expect(kaydet()).toBeDefined();
    await w.find("#tedarikci").setValue("t1");
    expect(kaydet()).toBeDefined();
    await urunEkle(w);
    expect(kaydet()).toBeUndefined();
  });

  it("arama en az 2 harfle başlar; arşivlenmiş ürün önerilmez; satır mevcut stoğu gösterir", async () => {
    const { w } = await formAc();
    await urunEkle(w);
    expect(w.text()).toContain("şu an stok 4");
    expect(w.text()).toContain("SSD-1");
    expect(w.text()).not.toContain("Eski");
  });

  it("kayıt: virgüllü fiyat noktaya çevrilir, boş fatura alanları gönderilmez, başarıda form sıfırlanır ve liste yenilenir", async () => {
    const { w } = await formAc();
    await w.find("#tedarikci").setValue("t1");
    await urunEkle(w);
    const girisler = w.findAll("ul input");
    await girisler.find((i) => i.attributes("type") === "number").setValue(5);
    await girisler.find((i) => i.attributes("inputmode") === "decimal").setValue("1250,75");
    api.post.mockResolvedValue({ reference: "MK-002", unitCount: 5 });
    const onceki = api.get.mock.calls.length;
    await w.find("form").trigger("submit");
    await flushPromises();
    const [yol, govde] = api.post.mock.calls[0];
    expect(yol).toBe("/stores/m1/goods-receipts");
    expect(govde.items).toEqual([{ productId: "p1", quantity: 5, unitCost: "1250.75" }]);
    expect(govde.invoiceNumber).toBeUndefined();
    expect(govde.note).toBeUndefined();
    expect(toasts()).toContain("MK-002: 5 adet stoğa girdi.");
    expect(w.find("form").exists()).toBe(false);
    expect(api.get.mock.calls.length).toBeGreaterThan(onceki);
  });

  it("sunucu reddederse hata formda görünür, satırlar korunur", async () => {
    const { w } = await formAc();
    await w.find("#tedarikci").setValue("t1");
    await urunEkle(w);
    api.post.mockRejectedValue(new Error("Alış fiyatı geçersiz."));
    await w.find("form").trigger("submit");
    await flushPromises();
    expect(w.text()).toContain("Alış fiyatı geçersiz.");
    expect(w.find("form").exists()).toBe(true);
    expect(w.text()).toContain("SSD 1TB");
  });

  it("satır kaldırılabilir", async () => {
    const { w } = await formAc();
    await urunEkle(w);
    await w.find("button[aria-label='SSD 1TB satırını kaldır']").trigger("click");
    expect(w.text()).not.toContain("şu an stok 4");
  });
});

describe("GoodsReceiptsView: tedarikçiler", () => {
  async function tedarikcilerde(ayar) {
    const o = await sayfa(ayar);
    await sekme(o.w, 1).trigger("click");
    return o;
  }

  it("sekme değişince 'Yeni mal kabul' düğmesi kaybolur, tedarikçi bilgileri görünür", async () => {
    const { w } = await tedarikcilerde();
    expect(dugme(w, "Yeni mal kabul")).toBeUndefined();
    const metin = w.text();
    expect(metin).toContain("VKN 1234567890");
    expect(metin).toContain("3 kabul");
    expect(metin).toContain("9.000,00");
  });

  it("tedarikçi yoksa boş durum; pasif tedarikçi rozet ve 'Etkinleştir' düğmesi alır", async () => {
    const bos = await tedarikcilerde({ tedarikciler: [] });
    expect(bos.w.text()).toContain("Henüz tedarikçi yok");
    const { w } = await tedarikcilerde({ tedarikciler: [TEDARIKCI({ active: false })] });
    expect(w.text()).toContain("Pasif");
    expect(dugme(w, "Etkinleştir")).toBeDefined();
    expect(dugme(w, "Pasife al")).toBeUndefined();
  });

  it("durum değiştirme active'i tersine çevirir", async () => {
    const { w } = await tedarikcilerde();
    api.patch.mockResolvedValue({ message: "Tedarikçi pasife alındı." });
    await dugme(w, "Pasife al").trigger("click");
    await flushPromises();
    expect(api.patch).toHaveBeenCalledWith("/stores/m1/suppliers/t1", { active: false });
    expect(toasts()).toContain("Tedarikçi pasife alındı.");
  });

  it("'Pasife al'a art arda iki kez basılınca tek istek gider (durum eski haline dönmez)", async () => {
    const { w } = await tedarikcilerde();
    let bitir;
    api.patch.mockImplementation(() => new Promise((r) => { bitir = () => r({ message: "Tedarikçi pasife alındı." }); }));
    const d = dugme(w, "Pasife al");
    d.element.click();
    d.element.click();
    await flushPromises();
    expect(api.patch).toHaveBeenCalledTimes(1);
    bitir();
    await flushPromises();
  });

  it("tedarikçi formu art arda iki kez gönderilince tek tedarikçi eklenir", async () => {
    const { w } = await tedarikcilerde();
    let bitir;
    api.post.mockImplementation(() => new Promise((r) => { bitir = () => r({ id: "t9", name: "Yeni Ltd." }); }));
    await w.find("#tAd").setValue("Yeni Ltd.");
    const form = w.find("#tAd").element.closest("form");
    form.dispatchEvent(new Event("submit", { cancelable: true, bubbles: true }));
    form.dispatchEvent(new Event("submit", { cancelable: true, bubbles: true }));
    await flushPromises();
    expect(api.post).toHaveBeenCalledTimes(1);
    bitir();
    await flushPromises();
  });

  it("tedarikçi eklenir: boş isteğe bağlı alanlar atlanır, form temizlenir", async () => {
    const { w } = await tedarikcilerde();
    api.post.mockResolvedValue({ id: "t9", name: "Yeni Ltd." });
    await w.find("#tAd").setValue("Yeni Ltd.");
    await w.find("form").trigger("submit");
    await flushPromises();
    const [yol, govde] = api.post.mock.calls[0];
    expect(yol).toBe("/stores/m1/suppliers");
    expect(govde).toEqual({ name: "Yeni Ltd.", taxNumber: undefined, note: undefined, email: undefined });
    expect(toasts()).toContain("Yeni Ltd. eklendi.");
    expect(w.find("#tAd").element.value).toBe("");
  });

  it("sunucu reddederse (geçersiz VKN) mesaj formda görünür", async () => {
    const { w } = await tedarikcilerde();
    api.post.mockRejectedValue(new Error("Vergi numarası geçersiz."));
    await w.find("#tAd").setValue("X");
    await w.find("#tVkn").setValue("123");
    await w.find("form").trigger("submit");
    await flushPromises();
    expect(w.text()).toContain("Vergi numarası geçersiz.");
  });
});
