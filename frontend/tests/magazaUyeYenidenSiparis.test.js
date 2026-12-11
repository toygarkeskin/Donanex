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
import MembersView from "../src/views/store/MembersView.vue";
import ReorderView from "../src/views/store/ReorderView.vue";
import { ac, yanitla, para, temizle } from "./destek.js";

const SAHIP = {
  fullName: "Sahip", email: "s@donanex.test", roles: ["STORE_OWNER"], isSystemAdmin: false,
  stores: [{ id: "m1", slug: "teknoloji-evi", name: "Teknoloji Evi" }]
};
const toasts = () => useToastStore().items.map((i) => i.message);
const onayDugmesi = (ad) => [...document.body.querySelectorAll("button")].filter((b) => b.textContent.trim() === ad).at(-1);

beforeEach(() => {
  vi.clearAllMocks();
  vi.spyOn(console, "warn").mockImplementation(() => {});
  window.scrollTo = () => {};
});
afterEach(() => {
  temizle();
  vi.restoreAllMocks();
});

/* -------------------------------------------------------------------- üyeler */

const UYE = (ek) => ({ id: "u2", fullName: "Ali Çalışan", email: "ali@x.test", roleCode: "STORE_STAFF", isOwner: false, grantedAt: "2026-10-01T10:00:00Z", ...ek });
function uyeler(items = [UYE()]) {
  yanitla(api, { "/stores/m1/members": { items } });
  return ac(MembersView, { params: { storeSlug: "teknoloji-evi" }, kullanici: SAHIP });
}

describe("Mağaza: çalışanlar", () => {
  it("kurucu çıkarılamaz; diğer çalışan çıkarılabilir", async () => {
    const { w } = await uyeler([UYE({ id: "u1", fullName: "Sahip", roleCode: "STORE_OWNER", isOwner: true }), UYE()]);
    const satirlar = w.findAll("tbody tr");
    expect(satirlar[0].text()).toContain("(kurucu)");
    expect(satirlar[0].text()).toContain("Çıkarılamaz");
    expect(satirlar[0].findAll("button")).toHaveLength(0);
    expect(satirlar[1].findAll("button").map((b) => b.text())).toEqual(["Çıkar"]);
  });

  it("ekleme: e-posta ve rol gider, başarıda e-posta temizlenir ve liste yenilenir", async () => {
    const { w } = await uyeler();
    await w.find("#email").setValue("yeni@x.test");
    await w.find("#roleCode").setValue("STORE_OWNER");
    api.post.mockResolvedValue({ message: "Çalışan eklendi." });
    const once = api.get.mock.calls.length;
    await w.find("form").trigger("submit");
    await flushPromises();
    expect(api.post).toHaveBeenCalledWith("/stores/m1/members", { email: "yeni@x.test", roleCode: "STORE_OWNER" });
    expect(toasts()).toContain("Çalışan eklendi.");
    expect(w.find("#email").element.value).toBe("");
    expect(api.get.mock.calls.length).toBe(once + 1);
  });

  it("varsayılan rol 'Mağaza Çalışanı'dır (yetki yükseltme yanlışlıkla olmaz)", async () => {
    const { w } = await uyeler();
    expect(w.find("#roleCode").element.value).toBe("STORE_STAFF");
  });

  it("ekleme reddedilirse (kullanıcı yok) hata bildirilir ve e-posta korunur", async () => {
    const { w } = await uyeler();
    await w.find("#email").setValue("yok@x.test");
    api.post.mockRejectedValue(new Error("Bu e-postayla kayıtlı kullanıcı yok."));
    await w.find("form").trigger("submit");
    await flushPromises();
    expect(toasts()).toContain("Bu e-postayla kayıtlı kullanıcı yok.");
    expect(w.find("#email").element.value).toBe("yok@x.test");
  });

  it("çıkarma önce onay ister; onayda kullanıcı ve rolle remove:true gider", async () => {
    const { w } = await uyeler();
    await w.find("tbody button").trigger("click");
    expect(api.post).not.toHaveBeenCalled();
    expect(document.body.textContent).toContain("Çalışan çıkarılsın mı?");
    expect(document.body.textContent).toContain("Ali Çalışan bu mağazadaki yetkisini kaybedecek.");
    api.post.mockResolvedValue({ message: "Çalışan çıkarıldı." });
    await flushPromises();
    onayDugmesi("Çıkar").click();
    await flushPromises();
    expect(api.post).toHaveBeenCalledWith("/stores/m1/members", { userId: "u2", roleCode: "STORE_STAFF", remove: true });
    expect(toasts()).toContain("Çalışan çıkarıldı.");
  });

  it("çıkarma reddedilirse (son sahip) hata bildirilir", async () => {
    const { w } = await uyeler();
    await w.find("tbody button").trigger("click");
    api.post.mockRejectedValue(new Error("Mağazanın en az bir sahibi olmalı."));
    await flushPromises();
    onayDugmesi("Çıkar").click();
    await flushPromises();
    expect(toasts()).toContain("Mağazanın en az bir sahibi olmalı.");
  });
});

/* ------------------------------------------------------------ yeniden sipariş */

const ONERI = (ek) => ({ id: "p1", name: "SSD", sku: "SSD-1", stock: 2, sold30: 14, suggestedQuantity: 20, lastSupplier: "Dağıtıcı", lastUnitCost: para(150000), lastReceiptAt: "2026-10-15T10:00:00Z", ...ek });
const TEDARIKCI = (ek) => ({ id: "t1", name: "Dağıtıcı A.Ş.", active: true, receipts: 4, totalQuantity: 80, products: 6, totalCost: para(900000), avgDaysBetweenReceipts: 12, ordersReceived: 3, ordersPlaced: 4, avgLeadDays: 5, onTimePercent: 75, lastReceiptAt: "2026-10-15T10:00:00Z", ...ek });
function oneri({ oneriler = [ONERI()], tedarikciler = [TEDARIKCI()] } = {}) {
  yanitla(api, { "/stores/m1/reorder-suggestions": { items: oneriler }, "/stores/m1/supplier-performance": { items: tedarikciler } });
  return ac(ReorderView, { params: { storeSlug: "teknoloji-evi" }, kullanici: SAHIP });
}

describe("Mağaza: satın alma önerisi", () => {
  it("varsayılan eşik 5 ile istenir; öneri ve son alış bilgileri gösterilir", async () => {
    const { w } = await oneri();
    expect(api.get.mock.calls.map((c) => c[0])).toContain("/stores/m1/reorder-suggestions?esik=5");
    const m = w.text();
    for (const p of ["SSD", "SSD-1", "14", "20", "Dağıtıcı", "1.500,00"]) expect(m).toContain(p);
  });

  it("stoğu tükenen ürün kırmızı işaretlenir; son tedarikçi/alış yoksa tire çıkar", async () => {
    const { w } = await oneri({ oneriler: [ONERI({ stock: 0, lastSupplier: null, lastUnitCost: null, lastReceiptAt: null })] });
    const hucreler = w.findAll("tbody tr")[0].findAll("td");
    expect(hucreler[1].classes()).toContain("text-red-700");
    expect(hucreler[4].text()).toBe("—");
    expect(hucreler[5].text()).toBe("—");
  });

  it("öneri yoksa 'Kritik stokta ürün yok' çıkar", async () => {
    expect((await oneri({ oneriler: [] })).w.text()).toContain("Kritik stokta ürün yok");
  });

  it("eşik değişip 'Yenile' denince yeni eşikle istenir", async () => {
    const { w } = await oneri();
    await w.find("#ro-esik").setValue(20);
    await w.find("form").trigger("submit");
    await flushPromises();
    expect(api.get.mock.calls.map((c) => c[0])).toContain("/stores/m1/reorder-suggestions?esik=20");
  });

  it("tedarikçi performansı: zamanında oranı, teslim süresi, pasif işareti; eksik veri tire olur", async () => {
    const { w } = await oneri({ tedarikciler: [TEDARIKCI(), TEDARIKCI({ id: "t2", name: "Eski", active: false, onTimePercent: null, avgLeadDays: null, avgDaysBetweenReceipts: null, lastReceiptAt: null })] });
    const tablo = w.findAll("table")[1].findAll("tbody tr");
    expect(tablo[0].text()).toContain("%75");
    expect(tablo[0].text()).toContain("3/4");
    expect(tablo[1].text()).toContain("(pasif)");
    expect(tablo[1].findAll("td")[8].text()).toBe("—");
    expect(tablo[1].findAll("td")[7].text()).toBe("—");
  });

  it("tedarikçi yoksa boş durum çıkar; yükleme hatası bildirilir", async () => {
    expect((await oneri({ tedarikciler: [] })).w.text()).toContain("Henüz tedarikçi yok");
    yanitla(api, { "/stores/m1/reorder-suggestions": new Error("Öneri hesaplanamadı"), "/stores/m1/supplier-performance": { items: [] } });
    await ac(ReorderView, { params: { storeSlug: "teknoloji-evi" }, kullanici: SAHIP });
    expect(toasts()).toContain("Öneri hesaplanamadı");
  });
});

describe("Mağaza çalışanları: çift tıklama", () => {
  it("onay penceresinde 'Çıkar'a art arda iki kez basılınca tek istek gider (ikinci çağrı patlamaz)", async () => {
    const { w } = await uyeler();
    await w.find("tbody button").trigger("click");
    let bitir;
    api.post.mockImplementation(() => new Promise((r) => { bitir = () => r({ message: "Çalışan çıkarıldı." }); }));
    await flushPromises();
    const d = onayDugmesi("Çıkar");
    d.click();
    d.click();
    await flushPromises();
    expect(api.post).toHaveBeenCalledTimes(1);
    bitir();
    await flushPromises();
    expect(toasts()).toContain("Çalışan çıkarıldı.");
  });
});
