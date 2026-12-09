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
import SystemView from "../src/views/admin/SystemView.vue";
import { ac, yanitla, hata, temizle } from "./destek.js";

const YONETICI = { fullName: "Y", email: "y@x.test", roles: ["SYSTEM_ADMIN"], isSystemAdmin: true, stores: [] };
const toasts = () => useToastStore().items.map((i) => i.message);
const hataIstegi = () => api.get.mock.calls.map((c) => c[0]).filter((y) => y.startsWith("/admin/system/errors")).at(-1);

const DURUM = (ek = {}) => ({
  checks: { database: true, cache: true, worker: true },
  worker: { lastHeartbeatSeconds: 12 },
  outbox: { pending: 0, oldestSeconds: 0, lastError: null },
  metrics: { windowMinutes: 15, instance: "api-1", totalRequests: 1200, serverErrors: 3, memoryMb: 210, uptimeSeconds: 7300, routes: [] },
  errors: { open: 4, last24h: 9 },
  ...ek
});
const HATA = (ek) => ({ fingerprint: "fp1", source: "api", status: 500, count: 7, message: "Null reference", path: "/api/siparis", firstSeen: "2026-11-01T10:00:00Z", lastSeen: "2026-11-02T10:00:00Z", lastRequestId: "req-9", resolvedAt: null, ...ek });
function sayfa({ durum = DURUM(), hatalar = [HATA()] } = {}) {
  yanitla(api, {
    "/admin/system/errors": { items: hatalar, total: hatalar.length, page: 1, pages: 1 },
    "/admin/system": durum
  });
  return ac(SystemView, { kullanici: YONETICI });
}

beforeEach(() => {
  vi.clearAllMocks();
  vi.spyOn(console, "warn").mockImplementation(() => {});
  window.scrollTo = () => {};
});
afterEach(() => {
  vi.useRealTimers();
  temizle();
  vi.restoreAllMocks();
});

describe("Yönetici: sistem sağlığı", () => {
  it("sağlıklı servisler 'Çalışıyor' yazar; hata özeti gösterilir", async () => {
    const { w } = await sayfa();
    expect(w.text().match(/Çalışıyor/g)).toHaveLength(3);
    expect(w.text()).toContain("(4 açık, son 24 saatte 9)");
    expect(w.text()).toContain("e-posta ve bildirimler gidiyor");
  });

  it("çöken servisler açıkça belirtilir", async () => {
    const { w } = await sayfa({ durum: DURUM({ checks: { database: false, cache: false, worker: false } }) });
    expect(w.text()).toContain("Yanıt yok");
    expect(w.text()).toContain("Yanıt vermiyor");
    expect(w.text()).not.toContain("Çalışıyor");
  });

  it.each([
    [null, "—"], [45, "45 sn"], [59, "59 sn"], [60, "1 dk"], [150, "3 dk"], [3600, "1 sa"], [7300, "2 sa"]
  ])("süre %s → '%s'", async (sn, beklenen) => {
    const { w } = await sayfa({ durum: DURUM({ worker: { lastHeartbeatSeconds: sn } }) });
    expect(w.text()).toContain(`son nabız ${beklenen} önce`);
  });

  it("bekleyen olay varsa en eskisinin yaşı ve son hata gösterilir", async () => {
    const { w } = await sayfa({ durum: DURUM({ outbox: { pending: 12, oldestSeconds: 600, lastError: "SMTP zaman aşımı" } }) });
    expect(w.text()).toContain("en eskisi 10 dk");
    expect(w.text()).toContain("Olay gönderiminde son hata");
    expect(w.text()).toContain("SMTP zaman aşımı");
  });

  it("kuyruk bilgisi yoksa tire gösterilir", async () => {
    const { w } = await sayfa({ durum: DURUM({ outbox: null }) });
    expect(w.text()).toContain("Bekleyen olay");
    expect(w.text()).toContain("—");
  });

  it("istek ölçümü: uç, sunucu/istemci hata ve yavaş p95 işaretlenir; ölçüm yoksa bunu söyler", async () => {
    const yok = await sayfa();
    expect(yok.w.text()).toContain("Henüz ölçüm yok.");
    const routes = [
      { route: "GET /urunler", count: 100, serverErrors: 2, clientErrors: 5, p50: 40, p95: 1500 },
      { route: "GET /sepet", count: 50, serverErrors: 0, clientErrors: 1, p50: 20, p95: 300 }
    ];
    const { w } = await sayfa({ durum: DURUM({ metrics: { ...DURUM().metrics, routes } }) });
    const satirlar = w.findAll("tbody tr");
    expect(satirlar[0].text().replace(/\s+/g, " ")).toContain("2 / 5");
    expect(satirlar[0].findAll("td")[4].classes()).toContain("text-amber-700");
    expect(satirlar[1].findAll("td")[4].classes()).not.toContain("text-amber-700");
    expect(w.text()).toContain("15 dk");
    expect(w.text()).toContain("api-1");
  });

  it("durum alınamazsa hata görünür", async () => {
    yanitla(api, { "/admin/system/errors": { items: [], total: 0, page: 1, pages: 1 }, "/admin/system": hata("Sistem bilgisi alınamadı") });
    const { w } = await ac(SystemView, { kullanici: YONETICI });
    expect(w.text()).toContain("Sistem bilgisi alınamadı");
  });

  it("30 saniyede bir yenilenir; sayfa kapanınca durur", async () => {
    vi.useFakeTimers({ toFake: ["setInterval", "clearInterval"] });
    const { w } = await sayfa();
    const say = () => api.get.mock.calls.filter((c) => c[0] === "/admin/system").length;
    const once = say();
    vi.advanceTimersByTime(30000);
    expect(say()).toBe(once + 1);
    vi.advanceTimersByTime(30000);
    expect(say()).toBe(once + 2);
    w.unmount();
    vi.advanceTimersByTime(90000);
    expect(say()).toBe(once + 2);
  });
});

describe("Yönetici: hata kayıtları", () => {
  it("varsayılan süzgeç 'açık'; hata ayrıntıları ve kaynağı Türkçe yazılır", async () => {
    const { w } = await sayfa();
    expect(hataIstegi()).toContain("status=open");
    const m = w.text();
    for (const p of ["Sunucu", "500", "7 kez", "Null reference", "/api/siparis", "istek req-9"]) expect(m).toContain(p);
  });

  it("yolu olmayan hata 'yol yok' yazar; çözülmüş hatanın düğmesi çıkmaz", async () => {
    const { w } = await sayfa({ hatalar: [HATA({ path: null, resolvedAt: "2026-11-03T10:00:00Z" })] });
    expect(w.text()).toContain("yol yok");
    expect(w.text()).toContain("çözüldü");
    expect(w.findAll("button").some((b) => b.text() === "Çözüldü")).toBe(false);
  });

  it("süzgeç değişince sayfa 1'e döner ve sunucuya yazılır", async () => {
    const { w } = await sayfa();
    await w.find("select[aria-label='Kaynak']").setValue("worker");
    await flushPromises();
    expect(hataIstegi()).toContain("source=worker");
    await w.find("select[aria-label='Durum']").setValue("resolved");
    await flushPromises();
    expect(hataIstegi()).toContain("status=resolved");
  });

  it("hata yoksa boş durum çıkar", async () => {
    expect((await sayfa({ hatalar: [] })).w.text()).toContain("Hata yok");
  });

  it("'Çözüldü' parmak iziyle POST eder; hata listesi ve durum yenilenir", async () => {
    const { w } = await sayfa();
    api.post.mockResolvedValue({ message: "Hata çözüldü olarak işaretlendi." });
    const once = api.get.mock.calls.length;
    await w.findAll("button").find((b) => b.text() === "Çözüldü").trigger("click");
    await flushPromises();
    expect(api.post).toHaveBeenCalledWith("/admin/system/errors/fp1/resolve", {});
    expect(toasts()).toContain("Hata çözüldü olarak işaretlendi.");
    expect(api.get.mock.calls.length).toBe(once + 2);
  });

  it("çözme reddedilirse hata bildirilir", async () => {
    const { w } = await sayfa();
    api.post.mockRejectedValue(new Error("Kayıt bulunamadı."));
    await w.findAll("button").find((b) => b.text() === "Çözüldü").trigger("click");
    await flushPromises();
    expect(toasts()).toContain("Kayıt bulunamadı.");
  });
});
