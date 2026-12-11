// @vitest-environment jsdom
import { describe, it, expect, beforeEach, afterEach, vi } from "vitest";
import { flushPromises } from "@vue/test-utils";

vi.mock("../src/lib/api", async (orijinal) => {
  const gercek = await orijinal();
  const cagri = vi.fn();
  const api = Object.assign(cagri, { get: vi.fn(), post: vi.fn(), put: vi.fn(), patch: vi.fn(), delete: vi.fn() });
  return { ...gercek, api, refreshAccessToken: vi.fn(() => Promise.resolve(null)), oturumIziVar: () => false };
});
vi.mock("../src/components/TalepEkleri.vue", () => ({ default: { props: ["ekler"], template: "<div class='ekler'>{{ ekler.length }} ek</div>" } }));

import { api } from "../src/lib/api";
import { useToastStore } from "../src/stores/toast.js";
import TicketsView from "../src/views/admin/TicketsView.vue";
import { ac, yanitla, temizle } from "./destek.js";

const YONETICI = { fullName: "Y", email: "y@x.test", roles: ["SYSTEM_ADMIN"], isSystemAdmin: true, stores: [] };
const toasts = () => useToastStore().items.map((i) => i.message);
const dugme = (w, ad) => w.findAll("button").find((b) => b.text() === ad);
const listeIstegi = () => api.get.mock.calls.map((c) => c[0]).filter((y) => y.startsWith("/admin/tickets?") || y === "/admin/tickets").at(-1);

const TALEP = (ek) => ({ id: "t1", reference: "DT-1", subject: "Kargom gelmedi", fullName: "Ada", createdAt: "2026-11-01T10:00:00Z", priority: "normal", status: "open", ...ek });
const AYRINTI = (ek) => ({
  id: "t1", reference: "DT-1", subject: "Kargom gelmedi", email: "ada@x.test", message: "Üç gündür bekliyorum", status: "open", priority: "normal",
  messages: [{ id: "m1", isStaff: false, body: "Hâlâ gelmedi", createdAt: "2026-11-02T10:00:00Z" }, { id: "m2", isStaff: true, body: "Araştırıyoruz", createdAt: "2026-11-02T11:00:00Z" }],
  attachments: [], ...ek
});
function sayfa({ liste = [TALEP()], ayrinti = AYRINTI() } = {}) {
  yanitla(api, {
    "/admin/tickets/t1": ayrinti,
    "/admin/tickets": { items: liste, total: liste.length, page: 1, pages: 1 }
  });
  return ac(TicketsView, { kullanici: YONETICI });
}
async function ac_(w) {
  await w.find("tbody tr").trigger("click");
  await flushPromises();
}

beforeEach(() => {
  vi.clearAllMocks();
  vi.spyOn(console, "warn").mockImplementation(() => {});
  window.scrollTo = () => {};
  Element.prototype.scrollIntoView = vi.fn();
});
afterEach(() => {
  vi.useRealTimers();
  temizle();
  vi.restoreAllMocks();
});

describe("Yönetici: destek talepleri — liste", () => {
  it("referans, konu, müşteri ve durum gösterilir; 'Normal' öncelik işaretlenmez, sapan öncelik işaretlenir", async () => {
    const { w } = await sayfa({ liste: [TALEP(), TALEP({ id: "t2", reference: "DT-2", priority: "urgent", status: "answered" })] });
    const satirlar = w.findAll("tbody tr").map((t) => t.text());
    expect(satirlar[0]).toContain("DT-1");
    expect(satirlar[0]).toContain("Açık");
    expect(satirlar[0]).not.toContain("Normal");
    expect(satirlar[0]).toContain("—");
    expect(satirlar[1]).toContain("Acil");
    expect(satirlar[1]).toContain("Yanıtlandı");
  });

  it("talep yoksa boş durum çıkar", async () => {
    expect((await sayfa({ liste: [] })).w.text()).toContain("Destek talebi yok");
  });

  it("süzgeç seçilince sorguya yazılır; 'Temizle' hepsini sıfırlar", async () => {
    const { w } = await sayfa();
    expect(dugme(w, "Temizle")).toBeUndefined();
    await w.find("select[aria-label='Durum']").setValue("closed");
    await flushPromises();
    expect(listeIstegi()).toContain("status=closed");
    await w.find("select[aria-label='Öncelik']").setValue("high");
    await flushPromises();
    expect(listeIstegi()).toContain("priority=high");
    await dugme(w, "Temizle").trigger("click");
    await flushPromises();
    expect(listeIstegi()).not.toContain("status=");
    expect(listeIstegi()).not.toContain("priority=");
  });

  it("arama 350 ms bekletilir", async () => {
    const { w } = await sayfa();
    vi.useFakeTimers({ toFake: ["setTimeout", "clearTimeout"] });
    const once = api.get.mock.calls.length;
    await w.find("input[aria-label='Taleplerde ara']").setValue("kargo");
    vi.advanceTimersByTime(300);
    expect(api.get.mock.calls.length).toBe(once);
    vi.advanceTimersByTime(60);
    vi.useRealTimers();
    await flushPromises();
    expect(listeIstegi()).toContain("q=kargo");
  });
});

describe("Yönetici: destek talebi — yanıt", () => {
  it("talebe tıklayınca ayrıntı, mesajlar (Ekip/Müşteri) ve ek sayısı açılır", async () => {
    const { w } = await sayfa({ ayrinti: AYRINTI({ attachments: [{ id: "e1" }, { id: "e2" }] }) });
    await ac_(w);
    const m = w.text();
    for (const p of ["ada@x.test", "Üç gündür bekliyorum", "Müşteri ·", "Ekip ·", "Araştırıyoruz", "2 ek"]) expect(m).toContain(p);
  });

  it("açık talepte yanıt durumu 'Yanıtlandı' önerilir; kapalıda 'Kapatıldı' kalır", async () => {
    const acik = await sayfa();
    await ac_(acik.w);
    expect(acik.w.find("#status").element.value).toBe("answered");
    const kapali = await sayfa({ ayrinti: AYRINTI({ status: "closed", priority: "high" }) });
    await ac_(kapali.w);
    expect(kapali.w.find("#status").element.value).toBe("closed");
    expect(kapali.w.find("#priority").element.value).toBe("high");
  });

  it("yanıt, durum ve öncelik birlikte gider; e-posta kuyruğa alınmışsa bunu söyler; ayrıntı ve liste yenilenir", async () => {
    const { w } = await sayfa();
    await ac_(w);
    await w.find("#reply").setValue("Kargo yola çıktı.");
    await w.find("#priority").setValue("high");
    api.put.mockResolvedValue({ emailQueued: true });
    const once = api.get.mock.calls.length;
    await w.find("form").trigger("submit");
    await flushPromises();
    expect(api.put).toHaveBeenCalledWith("/admin/tickets/t1", { body: "Kargo yola çıktı.", status: "answered", priority: "high" });
    expect(toasts()).toContain("Yanıt kaydedildi, müşteriye e-posta gönderiliyor.");
    expect(api.get.mock.calls.length).toBe(once + 2);
    expect(w.find("#reply").element.value).toBe("");
  });

  it("e-posta kuyruğa alınmadıysa sunucu mesajı gösterilir", async () => {
    const { w } = await sayfa();
    await ac_(w);
    api.put.mockResolvedValue({ message: "Talep güncellendi." });
    await w.find("form").trigger("submit");
    await flushPromises();
    expect(toasts()).toContain("Talep güncellendi.");
  });

  it("sunucu reddederse hata bildirilir", async () => {
    const { w } = await sayfa();
    await ac_(w);
    api.put.mockRejectedValue(new Error("Kapalı talebe yanıt verilemez."));
    await w.find("form").trigger("submit");
    await flushPromises();
    expect(toasts()).toContain("Kapalı talebe yanıt verilemez.");
  });

  it("dar ekranda panel görünüme kaydırılır; geniş ekranda kaydırılmaz", async () => {
    const dar = await sayfa();
    window.innerWidth = 800;
    await ac_(dar.w);
    expect(Element.prototype.scrollIntoView).toHaveBeenCalled();
    Element.prototype.scrollIntoView.mockClear();
    const genis = await sayfa();
    window.innerWidth = 1600;
    await ac_(genis.w);
    expect(Element.prototype.scrollIntoView).not.toHaveBeenCalled();
  });
});

describe("Yönetici talepleri: klavye erişimi", () => {
  it("talep konusu gerçek bir düğmedir: tıklamak ayrıntıyı bir kez açar ve satırı işaretler", async () => {
    const { w } = await sayfa();
    const konu = w.find("tbody tr button");
    expect(konu.text()).toBe("Kargom gelmedi");
    expect(konu.attributes("aria-current")).toBeUndefined();
    await konu.trigger("click");
    await flushPromises();
    // .stop olmasaydı satırın tıklaması da çalışır, ayrıntı iki kez istenirdi.
    expect(api.get.mock.calls.filter(([y]) => y === "/admin/tickets/t1")).toHaveLength(1);
    expect(w.text()).toContain("Araştırıyoruz");
    expect(w.find("tbody tr button").attributes("aria-current")).toBe("true");
  });
});
