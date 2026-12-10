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
import PaymentView from "../src/views/shop/PaymentView.vue";
import OrdersView from "../src/views/account/OrdersView.vue";
import OrderDetailView from "../src/views/account/OrderDetailView.vue";
import TrackOrderView from "../src/views/shop/TrackOrderView.vue";
import { ac, yanitla, temizle, para } from "./destek.js";

const KOD = "ab12".repeat(16);
const UYE = { id: "u1", fullName: "Ada", email: "ada@x.test", roles: ["CUSTOMER"], isSystemAdmin: false, stores: [] };
const siparis = (ek = {}) => ({
  id: "o1", orderNumber: "PZ-2026-000007", status: "paid", placedAt: "2026-01-01T10:00:00Z", total: para(1000),
  trackingCode: KOD, packages: [], shippingAddress: { fullName: "Ada", line: "x", district: "y", city: "z" }, ...ek
});

beforeEach(() => {
  vi.clearAllMocks();
  vi.spyOn(console, "warn").mockImplementation(() => {});
  sessionStorage.clear();
});
afterEach(() => {
  vi.unstubAllGlobals();
  temizle();
  vi.restoreAllMocks();
});

describe("Takip kodu görünürlüğü", () => {
  it("onay ekranı sipariş numarasını ve takip kodunu ayrı ayrı gösterir, ikisi de ayrı kopyalanır", async () => {
    const yaz = vi.fn().mockResolvedValue();
    vi.stubGlobal("navigator", { ...navigator, clipboard: { writeText: yaz } });
    sessionStorage.setItem("donanex.order.o1", JSON.stringify({ orderNumber: "PZ-2026-000007", trackingCode: KOD }));
    yanitla(api, { "/payments/methods": { mode: "simulated" }, "/cart": new Error("yok") });
    const { w } = await ac(PaymentView, { params: { orderId: "o1" } });
    const kodlar = w.findAll("code").map((c) => c.text());
    expect(kodlar).toEqual(["PZ-2026-000007", KOD]);
    const [numaraDugmesi, kodDugmesi] = w.findAll("button");
    await numaraDugmesi.trigger("click");
    await kodDugmesi.trigger("click");
    await flushPromises();
    expect(yaz.mock.calls.map((c) => c[0])).toEqual(["PZ-2026-000007", KOD]);
  });

  it("sekme yenilenip sessionStorage boşalsa da üye kodu sunucudan görür", async () => {
    yanitla(api, { "/payments/methods": { mode: "simulated" }, "/cart": new Error("yok"), "/me/orders/o1": siparis() });
    const { w } = await ac(PaymentView, { params: { orderId: "o1" }, kullanici: UYE });
    expect(w.findAll("code").map((c) => c.text())).toEqual(["PZ-2026-000007", KOD]);
  });

  it("sipariş geçmişi ve sipariş detayı takip kodunu gösterir; eski siparişte (kod yok) bölüm çıkmaz", async () => {
    yanitla(api, { "/me/orders?": { items: [siparis(), siparis({ id: "o2", orderNumber: "PZ-2025-000001", trackingCode: null })], total: 2, page: 1, pages: 1 } });
    const liste = await ac(OrdersView, { kullanici: UYE });
    expect(liste.w.findAll("code").map((c) => c.text())).toEqual([KOD]);

    yanitla(api, { "/me/orders/PZ-2026-000007": siparis() });
    const detay = await ac(OrderDetailView, { params: { orderNo: "PZ-2026-000007" }, kullanici: UYE });
    expect(detay.w.text()).toContain("Sipariş takip kodu");
    expect(detay.w.find("code").text()).toBe(KOD);

    yanitla(api, { "/me/orders/PZ-2025-000001": siparis({ trackingCode: null }) });
    const eski = await ac(OrderDetailView, { params: { orderNo: "PZ-2025-000001" }, kullanici: UYE });
    expect(eski.w.text()).not.toContain("Sipariş takip kodu");
  });

  it("takip sayfası kopyalanan kodun boşluk ve büyük harfini düzeltip aynen gönderir", async () => {
    api.post.mockResolvedValue({ orderNumber: "PZ-2026-000007", status: "paid", placedAt: "2026-01-01T10:00:00Z", total: para(1000), packages: [] });
    const { w } = await ac(TrackOrderView, { query: { no: "pz-2026-000007" } });
    await w.find("#trackingCode").setValue(` ${KOD.toUpperCase().slice(0, 30)}\n${KOD.toUpperCase().slice(30)} `);
    await w.find("form").trigger("submit");
    await flushPromises();
    expect(api.post).toHaveBeenCalledWith("/orders/track", { orderNumber: "PZ-2026-000007", trackingCode: KOD });
  });

  it("sekmede bozuk bir sipariş kaydı varsa sayfa çökmez; geçerli kayıt yine forma yazılır", async () => {
    sessionStorage.setItem("donanex.order.bozuk", "{bu json degil");
    sessionStorage.setItem("donanex.order.o1", JSON.stringify({ orderNumber: "PZ-2026-000007", trackingCode: KOD }));
    const { w } = await ac(TrackOrderView);
    expect(w.find("#trackingCode").element.value).toBe(KOD);
  });
});
