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
import AccountTickets from "../src/views/account/TicketsView.vue";
import AdminTickets from "../src/views/admin/TicketsView.vue";
import StoreTickets from "../src/views/store/TicketsView.vue";
import AdminPages from "../src/views/admin/PagesView.vue";
import { ac, yanitla, hata, temizle } from "./destek.js";

/*
 * Satıra tıklayınca açılan ayrıntı isteği düşerse tıklama sessiz kalmaz:
 * bildirim çıkar, açık/yarım panel kalmaz, işlenmemiş söz reddi oluşmaz.
 */

const YONETICI = { id: "y1", fullName: "Yönetici", email: "y@donanex.test", roles: ["ADMIN"], isSystemAdmin: true, stores: [] };
const SAHIP = { id: "s1", fullName: "Sahip", email: "s@donanex.test", roles: ["STORE_OWNER"], isSystemAdmin: false, stores: [{ id: "m1", slug: "teknoloji-evi", name: "Teknoloji Evi" }] };
const toasts = () => useToastStore().items.map((i) => i.message);
const TALEP = { id: "t1", reference: "DT-1", subject: "Kargom gelmedi", fullName: "Ada", email: "ada@x.test", status: "open", priority: "normal", createdAt: "2026-11-01T10:00:00Z" };
const AYRINTI = { ...TALEP, message: "Üç gündür bekliyorum", messages: [], attachments: [] };
const LISTE = { items: [TALEP], total: 1, page: 1, pages: 1 };
const reddedilenler = [];
const dinle = (e) => reddedilenler.push(e);

beforeEach(() => {
  vi.clearAllMocks();
  reddedilenler.length = 0;
  process.on("unhandledRejection", dinle);
  vi.spyOn(console, "warn").mockImplementation(() => {});
  window.scrollTo = () => {};
  Element.prototype.scrollIntoView = vi.fn();
});
afterEach(() => {
  process.off("unhandledRejection", dinle);
  temizle();
  vi.restoreAllMocks();
});

describe("Talep ayrıntısı açılamazsa", () => {
  it("hesabım: bildirim çıkar, satır açık kalmaz; sunucu düzelince aynı satır açılır", async () => {
    yanitla(api, { "/me/tickets/t1": hata("Sunucu yanıt vermedi"), "/me/tickets": LISTE });
    const { w } = await ac(AccountTickets, { kullanici: SAHIP });
    await w.find("article button").trigger("click");
    await flushPromises();
    expect(toasts()).toContain("Sunucu yanıt vermedi");
    expect(w.text()).not.toContain("Üç gündür bekliyorum");

    yanitla(api, { "/me/tickets/t1": AYRINTI, "/me/tickets": LISTE });
    await w.find("article button").trigger("click");
    await flushPromises();
    expect(w.text()).toContain("Üç gündür bekliyorum");
    expect(reddedilenler).toEqual([]);
  });

  it("yönetim: bildirim çıkar, yan panel boş açılmaz; yeniden tıklayınca açılır", async () => {
    yanitla(api, { "/admin/tickets/t1": hata("Talep okunamadı"), "/admin/tickets": LISTE });
    const { w } = await ac(AdminTickets, { kullanici: YONETICI });
    await w.find("tbody tr").trigger("click");
    await flushPromises();
    expect(toasts()).toContain("Talep okunamadı");
    expect(w.text()).not.toContain("Üç gündür bekliyorum");

    yanitla(api, { "/admin/tickets/t1": AYRINTI, "/admin/tickets": LISTE });
    await w.find("tbody tr").trigger("click");
    await flushPromises();
    expect(w.text()).toContain("Üç gündür bekliyorum");
    expect(reddedilenler).toEqual([]);
  });

  it("mağaza: bildirim çıkar, yan panel boş açılmaz; yeniden tıklayınca açılır", async () => {
    const P = { storeSlug: "teknoloji-evi" };
    yanitla(api, { "/stores/m1/tickets/t1": hata("Talep okunamadı"), "/stores/m1/tickets": LISTE });
    const { w } = await ac(StoreTickets, { params: P, kullanici: SAHIP });
    await w.find("tbody tr").trigger("click");
    await flushPromises();
    expect(toasts()).toContain("Talep okunamadı");
    expect(w.find("aside").exists() && w.find("aside").text().includes("Üç gündür bekliyorum")).toBe(false);

    yanitla(api, { "/stores/m1/tickets/t1": AYRINTI, "/stores/m1/tickets": LISTE });
    await w.find("tbody tr").trigger("click");
    await flushPromises();
    expect(w.find("aside").text()).toContain("Üç gündür bekliyorum");
    expect(reddedilenler).toEqual([]);
  });
});

describe("Yönetim: sayfa düzenleme açılamazsa", () => {
  const SAYFA = { slug: "kvkk", title: "KVKK", status: "published", version: 1, updatedAt: "2026-11-01T10:00:00Z" };
  const liste = { items: [SAYFA], total: 1, page: 1, pages: 1 };
  const dugme = (w, ad) => w.findAll("button").find((b) => b.text() === ad);

  it("Düzenle düşerse bildirim çıkar ve düzenleme formu açılmaz", async () => {
    yanitla(api, { "/admin/pages/kvkk": hata("Sayfa okunamadı"), "/admin/pages": liste });
    const { w } = await ac(AdminPages, { kullanici: YONETICI });
    await dugme(w, "Düzenle").trigger("click");
    await flushPromises();
    expect(toasts()).toContain("Sayfa okunamadı");
    expect(w.find("form").exists()).toBe(false);
    expect(reddedilenler).toEqual([]);
  });

  it("yeni sayfa açılamazsa 'Yeni sayfa' formu ve yazılan adres korunur", async () => {
    yanitla(api, { "/admin/pages/kargo-bilgisi": hata("Sayfa okunamadı"), "/admin/pages": liste });
    const { w } = await ac(AdminPages, { kullanici: YONETICI });
    await dugme(w, "Yeni sayfa").trigger("click");
    const alan = w.find("form input");
    await alan.setValue("kargo-bilgisi");
    await w.find("form").trigger("submit");
    await flushPromises();
    expect(toasts()).toContain("Sayfa okunamadı");
    expect(w.find("form input").element.value).toBe("kargo-bilgisi");
    expect(reddedilenler).toEqual([]);
  });
});
