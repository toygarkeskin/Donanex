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
import AnalyticsView from "../src/views/admin/AnalyticsView.vue";
import DashboardView from "../src/views/admin/DashboardView.vue";
import { ac, yanitla, para, hata, temizle } from "./destek.js";

const YONETICI = { fullName: "Y", email: "y@x.test", roles: ["SYSTEM_ADMIN"], isSystemAdmin: true, stores: [] };

beforeEach(() => {
  vi.clearAllMocks();
  vi.spyOn(console, "warn").mockImplementation(() => {});
  window.scrollTo = () => {};
});
afterEach(() => {
  temizle();
  vi.restoreAllMocks();
});

/* ------------------------------------------------------------------ analitik */

const ANALITIK = {
  summary: { collected: para(1250000), orders: 42, averageOrder: para(29762), newUsers: 7 },
  topStores: [{ name: "Teknoloji Evi", units: 30, total: para(900000) }],
  categories: [{ category: "Bilgisayar", units: 12, total: para(500000) }]
};

describe("Yönetici: analitik", () => {
  it("varsayılan dönem 30 gündür; özet kutuları ve listeler gösterilir", async () => {
    yanitla(api, { "/admin/analytics": ANALITIK });
    const { w } = await ac(AnalyticsView, { kullanici: YONETICI });
    expect(api.get.mock.calls[0][0]).toBe("/admin/analytics?days=30");
    const ozet = w.find("section[aria-label='Özet']").text();
    for (const p of ["12.500,00", "42", "297,62", "7"]) expect(ozet).toContain(p);
    expect(w.text()).toContain("Teknoloji Evi");
    expect(w.text()).toContain("30 adet");
    expect(w.text()).toContain("Bilgisayar");
    expect(w.find("[role=tab][aria-selected=true]").text()).toBe("Son 30 gün");
  });

  it("dönem değişince yeni gün sayısıyla istenir ve sekme seçili olur", async () => {
    yanitla(api, { "/admin/analytics": ANALITIK });
    const { w } = await ac(AnalyticsView, { kullanici: YONETICI });
    await w.findAll("[role=tab]").find((t) => t.text() === "Son 7 gün").trigger("click");
    await flushPromises();
    expect(api.get.mock.calls.at(-1)[0]).toBe("/admin/analytics?days=7");
    expect(w.find("[role=tab][aria-selected=true]").text()).toBe("Son 7 gün");
    await w.findAll("[role=tab]").find((t) => t.text() === "Son 90 gün").trigger("click");
    await flushPromises();
    expect(api.get.mock.calls.at(-1)[0]).toBe("/admin/analytics?days=90");
  });

  it("yükleme hatası uyarı olarak gösterilir, özet çizilmez; sonraki başarılı istek hatayı temizler", async () => {
    yanitla(api, { "/admin/analytics": hata("Analitik şu an hesaplanamıyor") });
    const { w } = await ac(AnalyticsView, { kullanici: YONETICI });
    expect(w.text()).toContain("Analitik şu an hesaplanamıyor");
    expect(w.find("section[aria-label='Özet']").exists()).toBe(false);
    yanitla(api, { "/admin/analytics": ANALITIK });
    await w.findAll("[role=tab]").find((t) => t.text() === "Son 7 gün").trigger("click");
    await flushPromises();
    expect(w.text()).not.toContain("Analitik şu an hesaplanamıyor");
    expect(w.find("section[aria-label='Özet']").exists()).toBe(true);
  });
});

/* ---------------------------------------------------------------------- panel */

const GUN = (i, siparis, ciro) => ({ date: `2026-11-${String(i + 1).padStart(2, "0")}`, orders: siparis, revenueCents: ciro });
// önceki 7 gün: 1 sipariş, 1000 TL; son 7 gün: 2 sipariş, 3000 TL
const ON_DORT = [
  ...Array.from({ length: 7 }, (_, i) => GUN(i, i === 0 ? 1 : 0, i === 0 ? 100000 : 0)),
  ...Array.from({ length: 7 }, (_, i) => GUN(i + 7, i < 2 ? 1 : 0, i < 2 ? 150000 : 0))
];
const OZET = (ek) => ({
  paidVolume: para(9900000), totalOrders: 120, pendingPayment: 4, openTickets: 3, activeUsers: 55,
  activeStores: 8, pendingStores: 2, activeProducts: 300, last14Days: ON_DORT, ...ek
});
const SON = (ek) => ({ id: "o1", orderNumber: "DX-9", customerName: "Ada", placedAt: "2026-11-10T10:00:00Z", status: "paid", total: para(50000), ...ek });
async function panel({ ozet = OZET(), siparisler = [SON()] } = {}) {
  yanitla(api, { "/admin/dashboard": ozet, "/admin/orders": { items: siparisler } });
  return ac(DashboardView, { kullanici: YONETICI });
}

describe("Yönetici: panel", () => {
  it("özet kutuları gösterilir; son siparişler 6 kayıtla istenir", async () => {
    const { w } = await panel();
    const m = w.text();
    for (const p of ["99.000,00", "120", "55", "300"]) expect(m).toContain(p);
    expect(api.get.mock.calls.map((c) => c[0])).toContain("/admin/orders?pageSize=6");
  });

  it("onay bekleyen mağaza varsa uyarı çıkar, yoksa çıkmaz", async () => {
    expect((await panel()).w.text()).toContain("2 mağaza başvurusu onayınızı bekliyor.");
    expect((await panel({ ozet: OZET({ pendingStores: 0 }) })).w.text()).not.toContain("Onay bekleyen mağaza var");
  });

  it("son siparişler listelenir; yoksa 'Henüz sipariş yok.' çıkar", async () => {
    const { w } = await panel();
    expect(w.text()).toContain("DX-9");
    expect(w.text()).toContain("Ada");
    expect((await panel({ siparisler: [] })).w.text()).toContain("Henüz sipariş yok.");
  });

  it("grafik özeti: varsayılan ölçüt sipariş; son 7 günün toplamı ve artış yüzdesi gösterilir", async () => {
    const { w } = await panel();
    expect(w.text()).toContain("2 sipariş");
    expect(w.text()).toContain("+%100");
  });

  it("'Ciro' ölçütüne geçince sunucuya yeni istek gitmez; toplam ciro olarak değişir", async () => {
    const { w } = await panel();
    const once = api.get.mock.calls.length;
    await w.findAll("[role=group][aria-label='Ölçüt'] button").find((b) => b.text() === "Ciro").trigger("click");
    expect(api.get.mock.calls.length).toBe(once);
    expect(w.text()).toContain("3.000,00");
    expect(w.text()).toContain("+%200");
    expect(w.find("[aria-pressed=true]").text()).toBe("Ciro");
  });

  it("düşüş kırmızı ve eksi işaretli gösterilir; önceki hafta sıfırsa yüzde hiç çıkmaz", async () => {
    const dusus = [...ON_DORT.slice(0, 7).map((g) => ({ ...g, orders: 4 })), ...ON_DORT.slice(7).map((g, i) => ({ ...g, orders: i === 0 ? 2 : 0 }))];
    const { w } = await panel({ ozet: OZET({ last14Days: dusus }) });
    expect(w.text()).toContain("−%93");
    const sifir = await panel({ ozet: OZET({ last14Days: ON_DORT.map((g, i) => ({ ...g, orders: i < 7 ? 0 : 1, revenueCents: i < 7 ? 0 : 100000 })) }) });
    expect(sifir.w.text()).not.toMatch(/[+−]%\d/);
  });

  it("14 günden kısa veride eğilim çıkmaz", async () => {
    const { w } = await panel({ ozet: OZET({ last14Days: ON_DORT.slice(0, 5) }) });
    expect(w.text()).not.toMatch(/[+−]%\d/);
  });
});
