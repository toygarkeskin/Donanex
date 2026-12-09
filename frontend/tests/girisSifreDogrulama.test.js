// @vitest-environment jsdom
import { describe, it, expect, beforeEach, afterEach, vi } from "vitest";
import { flushPromises } from "@vue/test-utils";

vi.mock("../src/lib/api", async (orijinal) => {
  const gercek = await orijinal();
  const cagri = vi.fn();
  const api = Object.assign(cagri, { get: vi.fn(), post: vi.fn(), put: vi.fn(), patch: vi.fn(), delete: vi.fn() });
  return { ...gercek, api, refreshAccessToken: vi.fn(() => Promise.resolve(null)), oturumIziVar: () => false };
});
vi.mock("../src/lib/oauth", async (orijinal) => ({ ...(await orijinal()), exchangeCode: vi.fn() }));

import { api } from "../src/lib/api";
import { exchangeCode } from "../src/lib/oauth";
import { useAuthStore } from "../src/stores/auth.js";
import { useCartStore } from "../src/stores/cart.js";
import ForgotPasswordView from "../src/views/auth/ForgotPasswordView.vue";
import ResetPasswordView from "../src/views/auth/ResetPasswordView.vue";
import VerifyEmailView from "../src/views/auth/VerifyEmailView.vue";
import CallbackView from "../src/views/auth/CallbackView.vue";
import { ac, temizle } from "./destek.js";

beforeEach(() => {
  vi.clearAllMocks();
  vi.spyOn(console, "warn").mockImplementation(() => {});
  window.history.replaceState(null, "", "/");
});
afterEach(() => {
  vi.useRealTimers();
  temizle();
  vi.restoreAllMocks();
});

const jetonluAdres = (yol, jeton) => window.history.replaceState(null, "", `${yol}${jeton ? `#token=${jeton}` : ""}`);

/* ------------------------------------------------------------ parolamı unuttum */

describe("Parolamı unuttum", () => {
  it("e-posta gönderilir; yanıt gelince form yerine sunucunun (her zaman aynı) mesajı gösterilir", async () => {
    const { w } = await ac(ForgotPasswordView);
    await w.find("#email").setValue("ada@x.test");
    api.post.mockResolvedValue({ message: "Kayıtlıysa bağlantı gönderildi." });
    await w.find("form").trigger("submit");
    await flushPromises();
    expect(api.post).toHaveBeenCalledWith("/auth/password/forgot", { email: "ada@x.test" });
    expect(w.text()).toContain("Kayıtlıysa bağlantı gönderildi.");
    expect(w.find("form").exists()).toBe(false);
  });

  it("gönderim sürerken düğme kapanır ve 'Gönderiliyor…' yazar", async () => {
    const { w } = await ac(ForgotPasswordView);
    await w.find("#email").setValue("ada@x.test");
    let bitir;
    api.post.mockReturnValue(new Promise((r) => { bitir = r; }));
    await w.find("form").trigger("submit");
    expect(w.find("button[type=submit]").text()).toBe("Gönderiliyor…");
    expect(w.find("button[type=submit]").attributes("disabled")).toBeDefined();
    bitir({ message: "ok" });
    await flushPromises();
  });
});

/* ---------------------------------------------------------------- parola sıfırla */

describe("Parola sıfırlama", () => {
  it("jeton adres çubuğundaki '#' kısmından okunur ve adresten silinir", async () => {
    jetonluAdres("/parola-sifirla", "gizli123");
    const { w } = await ac(ResetPasswordView);
    expect(w.find("form").exists()).toBe(true);
    expect(window.location.hash).toBe("");
    expect(window.location.pathname).toBe("/parola-sifirla");
  });

  it("jeton yoksa form çıkmaz, 'geçersiz bağlantı' uyarısı ve yeni bağlantı isteme yolu gösterilir", async () => {
    jetonluAdres("/parola-sifirla", "");
    const { w } = await ac(ResetPasswordView);
    expect(w.find("form").exists()).toBe(false);
    expect(w.text()).toContain("Sıfırlama bağlantısı geçersiz.");
    expect(w.text()).toContain("Yeni bağlantı iste");
  });

  it("parolalar eşleşmiyorsa sunucuya gidilmez", async () => {
    jetonluAdres("/parola-sifirla", "gizli123");
    const { w } = await ac(ResetPasswordView);
    await w.find("#password").setValue("Parola12345");
    await w.find("#confirm").setValue("Baska123456");
    await w.find("form").trigger("submit");
    await flushPromises();
    expect(w.text()).toContain("Parolalar birbiriyle aynı değil.");
    expect(api.post).not.toHaveBeenCalled();
  });

  it("başarıda jeton ve parola gider; mesaj çıkar; 2 sn sonra girişe REPLACE ile yönlendirilir (geri tuşu formu açmaz)", async () => {
    jetonluAdres("/parola-sifirla", "gizli123");
    const { w, yonlendirici } = await ac(ResetPasswordView);
    await w.find("#password").setValue("Parola12345");
    await w.find("#confirm").setValue("Parola12345");
    api.post.mockResolvedValue({});
    vi.useFakeTimers({ toFake: ["setTimeout"] });
    await w.find("form").trigger("submit");
    await flushPromises();
    expect(api.post).toHaveBeenCalledWith("/auth/password/reset", { token: "gizli123", password: "Parola12345" });
    expect(w.text()).toContain("Parolanız güncellendi.");
    expect(w.find("form").exists()).toBe(false);
    vi.advanceTimersByTime(1900);
    expect(yonlendirici.replace).not.toHaveBeenCalled();
    vi.advanceTimersByTime(200);
    expect(yonlendirici.replace).toHaveBeenCalledWith({ name: "sign-in" });
    expect(yonlendirici.push).not.toHaveBeenCalled();
  });

  it("sunucu reddederse (süresi dolmuş jeton, zayıf parola) hata gösterilir ve form açık kalır", async () => {
    jetonluAdres("/parola-sifirla", "gizli123");
    const { w } = await ac(ResetPasswordView);
    await w.find("#password").setValue("Parola12345");
    await w.find("#confirm").setValue("Parola12345");
    api.post.mockRejectedValue(new Error("Bağlantının süresi dolmuş."));
    await w.find("form").trigger("submit");
    await flushPromises();
    expect(w.text()).toContain("Bağlantının süresi dolmuş.");
    expect(w.find("form").exists()).toBe(true);
  });
});

/* ------------------------------------------------------------- e-posta doğrulama */

describe("E-posta doğrulama", () => {
  it("jeton adresten okunup silinir ve doğrulanır; başarı mesajı gösterilir", async () => {
    jetonluAdres("/eposta-dogrula", "dogrula1");
    api.post.mockResolvedValue({ message: "E-postanız doğrulandı." });
    const { w } = await ac(VerifyEmailView);
    expect(api.post).toHaveBeenCalledWith("/auth/email/verify", { token: "dogrula1" });
    expect(window.location.hash).toBe("");
    expect(w.text()).toContain("E-postanız doğrulandı.");
    expect(w.text()).not.toContain("Doğrulanıyor…");
  });

  it("jeton yoksa sunucuya gidilmez ve 'geçersiz' denir", async () => {
    jetonluAdres("/eposta-dogrula", "");
    const { w } = await ac(VerifyEmailView);
    expect(api.post).not.toHaveBeenCalled();
    expect(w.text()).toContain("Doğrulama bağlantısı geçersiz.");
  });

  it("sunucu reddederse hata mesajı gösterilir", async () => {
    jetonluAdres("/eposta-dogrula", "eski");
    api.post.mockRejectedValue(new Error("Bağlantı kullanılmış."));
    const { w } = await ac(VerifyEmailView);
    expect(w.text()).toContain("Bağlantı kullanılmış.");
  });

  it("istek sürerken 'Doğrulanıyor…' görünür", async () => {
    jetonluAdres("/eposta-dogrula", "bekle");
    api.post.mockReturnValue(new Promise(() => {}));
    const { w } = await ac(VerifyEmailView);
    expect(w.text()).toContain("Doğrulanıyor…");
  });
});

/* ------------------------------------------------------------------ geri çağrı */

describe("Giriş geri çağrısı", () => {
  async function geriCagri(query, hazirla) {
    return ac(CallbackView, { query, once: (pinia) => hazirla?.(pinia) });
  }

  it("kod jetona çevrilir, oturum kurulur, sepet yüklenir ve kullanıcı geldiği yere döner (replace)", async () => {
    exchangeCode.mockResolvedValue({ accessToken: "jeton", returnTo: "/sepet" });
    let auth, cart;
    const { yonlendirici } = await geriCagri({ code: "k1", state: "s1" }, (pinia) => {
      auth = useAuthStore(pinia);
      cart = useCartStore(pinia);
      vi.spyOn(auth, "completeSignIn").mockResolvedValue();
      vi.spyOn(cart, "load").mockResolvedValue();
    });
    expect(exchangeCode).toHaveBeenCalledWith({ code: "k1", state: "s1" });
    expect(auth.completeSignIn).toHaveBeenCalledWith("jeton");
    expect(cart.load).toHaveBeenCalled();
    expect(yonlendirici.replace).toHaveBeenCalledWith("/sepet");
  });

  it("sepet yüklenemese bile giriş tamamlanır", async () => {
    exchangeCode.mockResolvedValue({ accessToken: "jeton", returnTo: "/" });
    const { yonlendirici } = await geriCagri({ code: "k1", state: "s1" }, (pinia) => {
      vi.spyOn(useAuthStore(pinia), "completeSignIn").mockResolvedValue();
      vi.spyOn(useCartStore(pinia), "load").mockRejectedValue(new Error("sepet yok"));
    });
    expect(yonlendirici.replace).toHaveBeenCalledWith("/");
  });

  it("sağlayıcı hata döndürürse kod değişimi denenmez; açıklama gösterilir, yoksa 'Giriş iptal edildi.'", async () => {
    const a = await geriCagri({ error: "access_denied", error_description: "Kullanıcı reddetti." });
    expect(exchangeCode).not.toHaveBeenCalled();
    expect(a.w.text()).toContain("Kullanıcı reddetti.");
    expect(a.w.text()).toContain("Tekrar deneyin");
    const b = await geriCagri({ error: "access_denied" });
    expect(b.w.text()).toContain("Giriş iptal edildi.");
  });

  it("kod değişimi başarısızsa hata gösterilir ve yönlendirme yapılmaz", async () => {
    exchangeCode.mockRejectedValue(new Error("Durum eşleşmedi."));
    const { w, yonlendirici } = await geriCagri({ code: "k1", state: "yanlis" });
    expect(w.text()).toContain("Durum eşleşmedi.");
    expect(yonlendirici.replace).not.toHaveBeenCalled();
  });

  it("işlem sürerken 'Giriş tamamlanıyor…' görünür", async () => {
    exchangeCode.mockReturnValue(new Promise(() => {}));
    const { w } = await geriCagri({ code: "k1", state: "s1" });
    expect(w.text()).toContain("Giriş tamamlanıyor…");
  });
});
