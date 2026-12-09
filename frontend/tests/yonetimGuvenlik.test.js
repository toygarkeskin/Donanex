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
import SecurityView from "../src/views/admin/SecurityView.vue";
import { ac, yanitla, hata, temizle } from "./destek.js";

const YONETICI = { fullName: "Y", email: "y@x.test", roles: ["SYSTEM_ADMIN"], isSystemAdmin: true, stores: [] };
const toasts = () => useToastStore().items.map((i) => i.message);
const onayDugmesi = (ad) => [...document.body.querySelectorAll("button")].filter((b) => b.textContent.trim() === ad).at(-1);
const olayIstegi = () => api.get.mock.calls.map((c) => c[0]).filter((y) => y.startsWith("/admin/security/events")).at(-1);
const parametreler = () => Object.fromEntries(new URLSearchParams(olayIstegi().split("?")[1] ?? ""));

const PANO = (ek) => ({
  failedSignIns24h: 5, failedSignIns7d: 31, lockedCodes7d: 2, passkeyFailures7d: 1, signIns24h: 140, activeSessions: 88,
  suspendedUsers: 3, blockedSignIns7d: 9, totalUsers: 500, usersWithPasskey: 120, unverifiedUsers: 40,
  targetedAccounts: [{ id: "u7", email: "kurban@x.test", failures: 12, lastAt: "2026-11-01T10:00:00Z", status: "active" }],
  sourceIps: [{ ip: "6.6.6.6", accounts: 5, failures: 40, lastAt: "2026-11-01T10:00:00Z" }, { ip: "7.7.7.7", accounts: 3, failures: 4, lastAt: "2026-11-01T10:00:00Z" }],
  ...ek
});
const OLAY = (ek) => ({ id: 1, action: "user.signin_failed", email: "a@x.test", ip: "1.2.3.4", createdAt: "2026-11-01T10:00:00Z", userAgent: "Mozilla/5.0 (Windows NT 10.0) Chrome/120", metadata: null, byOther: false, ...ek });
function sayfa({ pano = PANO(), olaylar = [OLAY()] } = {}) {
  yanitla(api, {
    "/admin/security/events": { items: olaylar, total: olaylar.length, page: 1, pages: 1 },
    "/admin/security": pano
  });
  return ac(SecurityView, { kullanici: YONETICI });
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

describe("Yönetici: güvenlik panosu", () => {
  it("sayaçlar ve ipuçları gösterilir", async () => {
    const { w } = await sayfa();
    const m = w.text().replace(/\s+/g, " ");
    for (const p of ["7 günde 31", "2 / 1", "88 açık oturum", "9 engellenen deneme", "500 kullanıcıdan 120 kişi passkey", "40 kişinin e-postası doğrulanmamış"]) expect(m).toContain(p);
  });

  it("pano alınamazsa hata görünür", async () => {
    yanitla(api, { "/admin/security/events": { items: [], total: 0, page: 1, pages: 1 }, "/admin/security": hata("Pano yüklenemedi") });
    const { w } = await ac(SecurityView, { kullanici: YONETICI });
    expect(w.text()).toContain("Pano yüklenemedi");
  });

  it("hedef hesap ve IP yoksa 'Yok.' yazar", async () => {
    const { w } = await sayfa({ pano: PANO({ targetedAccounts: [], sourceIps: [] }) });
    expect(w.text().match(/Yok\./g)).toHaveLength(2);
  });

  it("birden çok hesabı deneyen IP'de (3'ten fazla) uyarı rozeti çıkar; tam 3'te çıkmaz", async () => {
    const { w } = await sayfa();
    const ipler = w.findAll("section[aria-labelledby='ip-baslik'] li");
    expect(ipler[0].text()).toContain("5 hesap");
    expect(ipler[1].text()).not.toContain("hesap");
  });

  it("askıdaki hedef hesap işaretlenir", async () => {
    const { w } = await sayfa({ pano: PANO({ targetedAccounts: [{ id: "u7", email: "k@x.test", failures: 2, lastAt: "2026-11-01T10:00:00Z", status: "suspended" }] }) });
    expect(w.text()).toContain("askıda");
  });
});

describe("Yönetici: güvenlik olayları ve süzgeçler", () => {
  it("olay adı, e-posta, IP ve cihaz yazılır; bilinmeyen olay ham adıyla görünür", async () => {
    const { w } = await sayfa({ olaylar: [OLAY(), OLAY({ id: 2, action: "user.yeni", email: null, ip: null, userAgent: "" })] });
    const m = w.text();
    expect(m).toContain("Hatalı parola · a@x.test");
    expect(m).toContain("Windows · Chrome");
    expect(m).toContain("user.yeni");
    expect(m).toContain("IP yok");
  });

  it("kayıtsız e-posta ve yönetici işlemi belirtilir; uyarı olayları sarı noktalıdır", async () => {
    const { w } = await sayfa({ olaylar: [OLAY({ email: null, metadata: { email: "yok@x.test" }, byOther: true }), OLAY({ id: 2, action: "user.signed_in" })] });
    expect(w.text()).toContain("yok@x.test (kayıtsız)");
    expect(w.text()).toContain("yönetici işlemi");
    const noktalar = w.findAll("ul.card li span.size-2");
    expect(noktalar[0].classes()).toContain("bg-amber-500");
    expect(noktalar[1].classes()).toContain("bg-brand-500");
  });

  it("olay yoksa boş durum çıkar", async () => {
    expect((await sayfa({ olaylar: [] })).w.text()).toContain("Olay bulunamadı");
  });

  it("hedef hesaba tıklamak yalnız o hesabın olaylarını süzer ve diğer süzgeçleri sıfırlar", async () => {
    const { w } = await sayfa();
    await w.find("select[aria-label='Olay türü']").setValue("user.signed_in");
    await flushPromises();
    await w.find("section[aria-labelledby='hedef-baslik'] button.text-left").trigger("click");
    await flushPromises();
    expect(parametreler()).toMatchObject({ userId: "u7" });
    expect(parametreler().action).toBeUndefined();
    expect(w.text()).toContain("Seçili hesap ✕");
    expect(Element.prototype.scrollIntoView).toHaveBeenCalled();
  });

  it("IP'ye tıklamak IP ile süzer; rozet kaldırınca süzgeç temizlenir", async () => {
    const { w } = await sayfa();
    await w.find("section[aria-labelledby='ip-baslik'] button").trigger("click");
    await flushPromises();
    expect(parametreler().ip).toBe("6.6.6.6");
    expect(w.text()).toContain("IP: 6.6.6.6 ✕");
    await w.findAll("button").find((b) => b.text().includes("IP: 6.6.6.6")).trigger("click");
    await flushPromises();
    expect(parametreler().ip).toBeUndefined();
  });

  it("olay satırındaki IP de süzgeç olur", async () => {
    const { w } = await sayfa();
    await w.find("button.font-mono").trigger("click");
    await flushPromises();
    expect(parametreler().ip).toBe("1.2.3.4");
  });

  it("'Yalnızca başarısız' işareti failures=1 yollar", async () => {
    const { w } = await sayfa();
    await w.find("input[type=checkbox]").setValue(true);
    await flushPromises();
    expect(parametreler().failures).toBe("1");
  });

  it("arama 350 ms bekletilir", async () => {
    const { w } = await sayfa();
    vi.useFakeTimers({ toFake: ["setTimeout", "clearTimeout"] });
    const sayac = () => api.get.mock.calls.length;
    const once = sayac();
    await w.find("input[aria-label='Ara']").setValue("ali");
    vi.advanceTimersByTime(300);
    expect(sayac()).toBe(once);
    vi.advanceTimersByTime(60);
    vi.useRealTimers();
    await flushPromises();
    expect(parametreler().q).toBe("ali");
  });
});

describe("Yönetici: hedef hesabın oturumlarını kapatma", () => {
  async function kapatmaAc(w) {
    await w.findAll("button").find((b) => b.text() === "Oturumlarını kapat").trigger("click");
    await flushPromises();
  }

  it("önce onay ister; açıklama hesabın askıya alınmadığını söyler", async () => {
    const { w } = await sayfa();
    await kapatmaAc(w);
    expect(api.post).not.toHaveBeenCalled();
    expect(document.body.textContent).toContain("kurban@x.test her cihazda hemen çıkış yapmış olacak");
    expect(document.body.textContent).toContain("Hesap askıya alınmaz");
  });

  it("onayda POST gider; pano ve olaylar yenilenir", async () => {
    const { w } = await sayfa();
    await kapatmaAc(w);
    api.post.mockResolvedValue({ message: "Oturumlar kapatıldı." });
    const once = api.get.mock.calls.length;
    onayDugmesi("Oturumları kapat").click();
    await flushPromises();
    expect(api.post).toHaveBeenCalledWith("/admin/users/u7/sessions/revoke", {});
    expect(toasts()).toContain("Oturumlar kapatıldı.");
    expect(api.get.mock.calls.length).toBe(once + 2);
  });

  it("sunucu reddederse hata bildirilir", async () => {
    const { w } = await sayfa();
    await kapatmaAc(w);
    api.post.mockRejectedValue(new Error("Yetkiniz yok."));
    onayDugmesi("Oturumları kapat").click();
    await flushPromises();
    expect(toasts()).toContain("Yetkiniz yok.");
  });
});
