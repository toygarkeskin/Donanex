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
import SecurityView from "../src/views/account/SecurityView.vue";
import { ac, yanitla, hata, temizle } from "./destek.js";

const BEN = { id: "u1", fullName: "Ada", email: "ada@x.test", roles: ["CUSTOMER"], isSystemAdmin: false, stores: [] };
const toasts = () => useToastStore().items.map((i) => i.message);
const onayDugmesi = (ad) => [...document.body.querySelectorAll("button")].filter((b) => b.textContent.trim() === ad).at(-1);

const CHROME_WIN = "Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 Chrome/120.0 Safari/537.36";
const OTURUM = (ek) => ({ id: "s1", current: false, userAgent: CHROME_WIN, clients: [], ip: "1.2.3.4", createdAt: "2026-11-01T10:00:00Z", lastActiveAt: "2026-11-02T10:00:00Z", ...ek });
const VERI = (ek) => ({
  score: 70, level: "orta", passkeyCount: 1, trustedDeviceCount: 2,
  checks: [{ key: "a", passed: true, label: "E-posta doğrulandı", advice: "" }, { key: "b", passed: false, label: "İki adım", advice: "İki adımlı doğrulamayı açın" }],
  sessions: [OTURUM({ id: "s0", current: true }), OTURUM({ id: "s1" })],
  events: [], ...ek
});
function sayfa(v = VERI()) {
  yanitla(api, { "/me/security": v });
  return ac(SecurityView, { kullanici: BEN });
}

beforeEach(() => {
  vi.clearAllMocks();
  vi.spyOn(console, "warn").mockImplementation(() => {});
  window.scrollTo = () => {};
});
afterEach(() => {
  temizle();
  vi.restoreAllMocks();
});

describe("Hesabım: güvenlik", () => {
  it.each([["iyi", "İyi"], ["orta", "Orta"], ["zayif", "Zayıf"], [undefined, "Zayıf"]])("seviye %s → '%s' ve puan erişilebilir etikette", async (seviye, yazi) => {
    const { w } = await sayfa(VERI({ level: seviye, score: 42 }));
    expect(w.find("[role=img]").attributes("aria-label")).toBe(`Güvenlik puanı 42 / 100, ${yazi}`);
  });

  it("geçen kontrol etiketini, geçmeyen öneriyi gösterir", async () => {
    const { w } = await sayfa();
    expect(w.text()).toContain("E-posta doğrulandı");
    expect(w.text()).toContain("İki adımlı doğrulamayı açın");
    expect(w.text()).not.toContain("İki adım (");
  });

  it.each([
    ["Mozilla/5.0 (iPhone; CPU iPhone OS 17) Safari/604.1", "iPhone/iPad · Safari"],
    ["Mozilla/5.0 (Linux; Android 14) Chrome/120 Mobile Safari/537", "Android · Chrome"],
    ["Mozilla/5.0 (Macintosh; Intel Mac OS X 10_15) Gecko Firefox/121", "Mac · Firefox"],
    ["Mozilla/5.0 (Windows NT 10.0) Chrome/120 Edg/120", "Windows · Edge"],
    [CHROME_WIN, "Windows · Chrome"],
    ["", "Bilinmeyen cihaz"]
  ])("cihaz adı: %s", async (ua, beklenen) => {
    const { w } = await sayfa(VERI({ sessions: [OTURUM({ id: "s0", current: true, userAgent: ua })] }));
    expect(w.text()).toContain(beklenen);
  });

  it("tarayıcısız mobil istemci 'Donanex Mobil uygulaması' olur", async () => {
    const { w } = await sayfa(VERI({ sessions: [OTURUM({ id: "s0", current: true, userAgent: "okhttp/4", clients: ["donanex-mobil"] })] }));
    expect(w.text()).toContain("Donanex Mobil uygulaması");
  });

  it("bu cihazın oturumu kapatılamaz; tek oturum varken 'diğerlerini kapat' çıkmaz", async () => {
    const { w } = await sayfa(VERI({ sessions: [OTURUM({ id: "s0", current: true })] }));
    expect(w.text()).toContain("Bu cihaz");
    expect(w.findAll("button").some((b) => b.text() === "Kapat")).toBe(false);
    expect(w.findAll("button").some((b) => b.text().includes("Diğerlerinin hepsini kapat"))).toBe(false);
  });

  it("başka oturumu kapatmak onay ister; onayda DELETE gider ve liste yenilenir", async () => {
    const { w } = await sayfa();
    await w.findAll("button").find((b) => b.text() === "Kapat").trigger("click");
    expect(api.delete).not.toHaveBeenCalled();
    api.delete.mockResolvedValue({});
    const onceki = api.get.mock.calls.length;
    await flushPromises();
    onayDugmesi("Kapat").click();
    await flushPromises();
    expect(api.delete).toHaveBeenCalledWith("/me/sessions/s1");
    expect(toasts().join(" ")).toContain("Oturum kapatıldı.");
    expect(api.get.mock.calls.length).toBe(onceki + 1);
  });

  it("diğer oturumları kapatma: kapatılan sayı bildirilir; hiç yoksa bunu söyler", async () => {
    const { w } = await sayfa();
    await w.findAll("button").find((b) => b.text().includes("Diğerlerinin hepsini kapat")).trigger("click");
    await flushPromises();
    api.post.mockResolvedValueOnce({ revoked: 3 });
    onayDugmesi("Hepsini kapat").click();
    await flushPromises();
    expect(api.post).toHaveBeenCalledWith("/me/sessions/revoke-others", {});
    expect(toasts()).toContain("3 oturum kapatıldı.");

    await w.findAll("button").find((b) => b.text().includes("Diğerlerinin hepsini kapat")).trigger("click");
    await flushPromises();
    api.post.mockResolvedValueOnce({ revoked: 0 });
    onayDugmesi("Hepsini kapat").click();
    await flushPromises();
    expect(toasts()).toContain("Kapatılacak başka oturum yok.");
  });

  it("sunucu hatası bildirim olur", async () => {
    const { w } = await sayfa();
    await w.findAll("button").find((b) => b.text() === "Kapat").trigger("click");
    api.delete.mockRejectedValue(new Error("Oturum bulunamadı."));
    await flushPromises();
    onayDugmesi("Kapat").click();
    await flushPromises();
    expect(toasts()).toContain("Oturum bulunamadı.");
  });

  it("olaylar Türkçe adlarla ve yöntemle yazılır; bilinmeyen olay ham adıyla görünür; yoksa 'Henüz kayıt yok'", async () => {
    const { w } = await sayfa(VERI({ events: [
      { id: 1, action: "user.signed_in", method: "passkey", passkeyName: "Telefon", createdAt: "2026-11-01T10:00:00Z", userAgent: CHROME_WIN, ip: null },
      { id: 2, action: "user.yeni_olay", createdAt: "2026-11-01T10:00:00Z", userAgent: "", ip: "9.9.9.9" }
    ] }));
    const m = w.text().replace(/\s+/g, " ");
    expect(m).toContain("Giriş yapıldı (passkey): Telefon");
    expect(m).toContain("IP yok");
    expect(m).toContain("user.yeni_olay");
    expect((await sayfa()).w.text()).toContain("Henüz kayıt yok.");
  });

  it("şüpheli olaylar uyarı renginde işaretlenir", async () => {
    const { w } = await sayfa(VERI({ events: [
      { id: 1, action: "user.signin_failed", createdAt: "2026-11-01T10:00:00Z", userAgent: "", ip: "1.1.1.1" },
      { id: 2, action: "user.signed_in", createdAt: "2026-11-01T10:00:00Z", userAgent: "", ip: "1.1.1.1" }
    ] }));
    const noktalar = w.findAll("ol li span.rounded-full");
    expect(noktalar[0].classes()).toContain("bg-amber-500");
    expect(noktalar[1].classes()).toContain("bg-brand-500");
  });

  it("yükleme hatası uyarı olarak çıkar", async () => {
    yanitla(api, { "/me/security": hata("Güvenlik verisi alınamadı") });
    const { w } = await ac(SecurityView, { kullanici: BEN });
    expect(w.text()).toContain("Güvenlik verisi alınamadı");
  });
});
