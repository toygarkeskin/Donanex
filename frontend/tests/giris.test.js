// @vitest-environment jsdom
import { describe, it, expect, beforeEach, afterEach, vi } from "vitest";
import { flushPromises } from "@vue/test-utils";

vi.mock("../src/lib/api", async (orijinal) => {
  const gercek = await orijinal();
  const cagri = vi.fn();
  const api = Object.assign(cagri, { get: vi.fn(), post: vi.fn(), put: vi.fn(), patch: vi.fn(), delete: vi.fn() });
  return { ...gercek, api, refreshAccessToken: vi.fn(() => Promise.resolve(null)), oturumIziVar: () => false };
});

// Yetkilendirme akışı tarayıcıyı yönlendirir; yalnızca o parçalar sahte, kural ifadeleri gerçek.
const oauth = vi.hoisted(() => ({
  bekleyen: "istek-1",
  yenile: vi.fn(),
  startLogin: vi.fn(() => Promise.resolve())
}));
vi.mock("../src/lib/oauth", async (orijinal) => {
  const gercek = await orijinal();
  return {
    ...gercek,
    pendingAuthRequestId: () => oauth.bekleyen,
    startLogin: oauth.startLogin,
    renewAuthRequest: oauth.yenile,
    reloadWhenRestoredFromCache: () => () => {}
  };
});

import { api } from "../src/lib/api";
import SignInView from "../src/views/auth/SignInView.vue";
import { ac, hata } from "./destek.js";

const gec = [];
function adrese() {
  return { assign: vi.fn((u) => gec.push(u)), replace: vi.fn((u) => gec.push(u)), href: "http://localhost/", origin: "http://localhost" };
}

beforeEach(() => {
  vi.clearAllMocks();
  gec.length = 0;
  oauth.bekleyen = "istek-1";
  vi.useFakeTimers({ toFake: ["setInterval", "clearInterval"] });
  vi.stubGlobal("location", adrese());
  vi.spyOn(console, "warn").mockImplementation(() => {});
});
afterEach(() => {
  vi.useRealTimers();
  vi.unstubAllGlobals();
  vi.restoreAllMocks();
});

async function parolaGonder(w, e = "ada@donanex.test", p = "Parola-123") {
  await w.find("#email").setValue(e);
  await w.find("#password").setValue(p);
  await w.find("form").trigger("submit");
  await flushPromises();
}

describe("SignInView: parola adımı", () => {
  it("bekleyen giriş isteği varken form çizilir, yoksa yeni istek başlatılır", async () => {
    const { w } = await ac(SignInView);
    expect(w.find("form").exists()).toBe(true);
    expect(oauth.startLogin).not.toHaveBeenCalled();

    oauth.bekleyen = null;
    const yeni = await ac(SignInView);
    expect(oauth.startLogin).toHaveBeenCalledWith(expect.objectContaining({ replace: true }));
    expect(yeni.w.find("form").exists()).toBe(false);
    expect(yeni.w.text()).toContain("Giriş ekranı hazırlanıyor");
  });

  it("oturum zaten açıksa form çizilmez, kullanıcı dönüş adresine gönderilir", async () => {
    await ac(SignInView, { kullanici: { fullName: "Ada", email: "a@b.c", roles: [], stores: [] }, query: { donus: "/hesabim/siparisler" } });
    expect(gec).toEqual(["/hesabim/siparisler"]);
  });

  it("doğru parola kod gerektirmiyorsa sunucunun verdiği adrese gider", async () => {
    api.post.mockResolvedValue({ redirectTo: "/callback?code=abc" });
    const { w } = await ac(SignInView);
    await parolaGonder(w);
    expect(api.post).toHaveBeenCalledWith("/auth/sign-in", { email: "ada@donanex.test", password: "Parola-123", authRequestId: "istek-1" });
    expect(gec).toEqual(["/callback?code=abc"]);
  });

  it("yanlış parolada sunucu mesajı gösterilir, form açık kalır, düğme tekrar açılır", async () => {
    api.post.mockRejectedValue(hata("E-posta ya da parola hatalı."));
    const { w } = await ac(SignInView);
    await parolaGonder(w);
    expect(w.text()).toContain("E-posta ya da parola hatalı.");
    expect(w.find("button[type=submit]").attributes("disabled")).toBeUndefined();
    expect(gec).toEqual([]);
  });

  it("bekleyen istek süresi dolmuşsa yenisi alınır ve kayıt BİR KEZ tekrarlanır", async () => {
    const sureDoldu = hata("süre doldu", { reason: "auth_request_expired" });
    api.post.mockRejectedValueOnce(sureDoldu).mockResolvedValueOnce({ redirectTo: "/ok" });
    oauth.yenile.mockResolvedValue("istek-2");
    const { w } = await ac(SignInView);
    await parolaGonder(w);
    expect(api.post).toHaveBeenCalledTimes(2);
    expect(api.post.mock.calls[1][1].authRequestId).toBe("istek-2");
    expect(gec).toEqual(["/ok"]);
  });
});

describe("SignInView: e-posta kodu adımı", () => {
  async function kodAdimina() {
    api.post.mockResolvedValueOnce({ verificationRequired: true, challengeId: "c1", maskedEmail: "a***@donanex.test" });
    const ortam = await ac(SignInView);
    await parolaGonder(ortam.w);
    return ortam;
  }

  it("kod gerektiğinde maskeli e-posta gösterilir ve parola formu kapanır", async () => {
    const { w } = await kodAdimina();
    expect(w.find("h1").text()).toBe("Doğrulama kodu");
    expect(w.text()).toContain("a***@donanex.test");
    expect(w.find("#password").exists()).toBe(false);
  });

  it("doğrulama uygulaması açıksa e-postadan söz edilmez ve yeniden gönderme yoktur", async () => {
    api.post.mockResolvedValueOnce({ verificationRequired: true, challengeId: "c1", maskedEmail: "a***@donanex.test", method: "totp" });
    const { w } = await ac(SignInView);
    await parolaGonder(w);
    expect(w.text()).toContain("Doğrulama uygulamanızda");
    expect(w.text()).not.toContain("a***@donanex.test");
    expect(w.text()).not.toMatch(/yeniden gönder|Yeni kod/);
    expect(w.text()).toContain("Kurtarma kodu kullanın");
  });

  it("kod yalnızca rakamdır ve 6 hane dolunca kendiliğinden gönderilir", async () => {
    const { w } = await kodAdimina();
    api.post.mockResolvedValueOnce({ redirectTo: "/giris-ok" });
    const alan = w.find("#giris-kodu");
    await alan.setValue("12ab34");
    expect(alan.element.value).toBe("1234");
    expect(api.post).toHaveBeenCalledTimes(1); // henüz 6 hane değil
    await alan.setValue("123456");
    await flushPromises();
    expect(api.post).toHaveBeenLastCalledWith("/auth/sign-in/verify", expect.objectContaining({ challengeId: "c1", code: "123456", rememberDevice: false }));
    expect(gec).toEqual(["/giris-ok"]);
  });

  it("'cihazı hatırla' işaretliyse sunucuya bildirilir", async () => {
    const { w } = await kodAdimina();
    api.post.mockResolvedValueOnce({ redirectTo: "/x" });
    await w.find("input[type=checkbox]").setValue(true);
    await w.find("#giris-kodu").setValue("123456");
    await flushPromises();
    expect(api.post.mock.calls.at(-1)[1].rememberDevice).toBe(true);
  });

  it("yanlış kod mesaj verir ve kutuyu temizler; kod ölürse ('yeniden giriş') parola adımına döner", async () => {
    const { w } = await kodAdimina();
    api.post.mockRejectedValueOnce(hata("Kod hatalı."));
    await w.find("#giris-kodu").setValue("111111");
    await flushPromises();
    expect(w.text()).toContain("Kod hatalı.");
    expect(w.find("#giris-kodu").element.value).toBe("");

    api.post.mockRejectedValueOnce(hata("Kodun süresi doldu, yeniden giriş yapın."));
    await w.find("#giris-kodu").setValue("222222");
    await flushPromises();
    expect(w.find("#password").exists()).toBe(true);
    expect(w.text()).toContain("yeniden giriş yapın");
  });

  it("'Farklı hesap' parola adımına döner ve parolayı temizler", async () => {
    const { w } = await kodAdimina();
    await w.findAll("button").find((b) => b.text().includes("Farklı hesap")).trigger("click");
    expect(w.find("#password").exists()).toBe(true);
    expect(w.find("#password").element.value).toBe("");
  });

  it("kod yeniden gönderilebilir; sunucunun verdiği bekleme sonrası mesaj çıkar", async () => {
    const { w } = await kodAdimina();
    api.post.mockResolvedValueOnce({ retryAfterSeconds: 45 });
    vi.advanceTimersByTime(31000); // ilk 30 sn bekleme bitsin, düğme açılsın
    await flushPromises();
    await w.findAll("button").find((b) => /tekrar|yeniden/i.test(b.text()) && !/giriş/i.test(b.text()))?.trigger("click");
    await flushPromises();
    expect(api.post).toHaveBeenLastCalledWith("/auth/sign-in/resend", { challengeId: "c1" });
    expect(w.text()).toContain("Yeni kod gönderildi");
  });

  it("kurtarma koduna geçilir; 8 karakterlik kod (tire ve harf boyutu fark etmez) gönderilir", async () => {
    const { w } = await kodAdimina();
    await w.findAll("button").find((b) => b.text().toLowerCase().includes("kurtarma")).trigger("click");
    expect(w.find("h1").text()).toBe("Kurtarma kodu");
    const dugme = w.find("button[type=submit]");
    await w.find("#kurtarma-kodu").setValue("abcd-ef");
    expect(dugme.attributes("disabled")).toBeDefined();
    api.post.mockResolvedValueOnce({ redirectTo: "/kurtarildi" });
    await w.find("#kurtarma-kodu").setValue("abcd-efg2");
    await w.find("form").trigger("submit");
    await flushPromises();
    expect(api.post).toHaveBeenLastCalledWith("/auth/sign-in/verify", expect.objectContaining({ challengeId: "c1", recoveryCode: "abcd-efg2" }));
    expect(gec).toEqual(["/kurtarildi"]);
  });

  it("kurtarma kodunda 0, 1, O, I gibi karışan karakterler geçersizdir", async () => {
    const { w } = await kodAdimina();
    await w.findAll("button").find((b) => b.text().toLowerCase().includes("kurtarma")).trigger("click");
    await w.find("#kurtarma-kodu").setValue("ABCD-EF01");
    expect(w.find("button[type=submit]").attributes("disabled")).toBeDefined();
  });
});
