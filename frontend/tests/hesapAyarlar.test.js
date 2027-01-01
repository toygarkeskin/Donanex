// @vitest-environment jsdom
import { describe, it, expect, beforeEach, afterEach, vi } from "vitest";
import { flushPromises } from "@vue/test-utils";

vi.mock("../src/lib/api", async (orijinal) => {
  const gercek = await orijinal();
  const cagri = vi.fn();
  const api = Object.assign(cagri, { get: vi.fn(), post: vi.fn(), put: vi.fn(), patch: vi.fn(), delete: vi.fn(), download: vi.fn() });
  return { ...gercek, api, refreshAccessToken: vi.fn(() => Promise.resolve(null)), oturumIziVar: () => false };
});
vi.mock("../src/lib/oauth", () => ({ startLogin: vi.fn(() => Promise.resolve()) }));
vi.mock("../src/components/PasskeyYonetimi.vue", () => ({ default: { template: "<div />" } }));
vi.mock("../src/components/BildirimTercihleri.vue", () => ({ default: { template: "<div />" } }));

import { api } from "../src/lib/api";
import { startLogin } from "../src/lib/oauth";
import { useToastStore } from "../src/stores/toast.js";
import { useAuthStore } from "../src/stores/auth.js";
import SettingsView from "../src/views/account/SettingsView.vue";
import { ac, yanitla, temizle } from "./destek.js";

const BEN = (ek) => ({ id: "u1", fullName: "Ada Lovelace", phone: "5551112233", email: "ada@x.test", emailVerified: true, roles: ["CUSTOMER"], isSystemAdmin: false, stores: [], ...ek });
const toasts = () => useToastStore().items.map((i) => i.message);
const dugme = (w, ad) => w.findAll("button").find((b) => b.text() === ad);

async function sayfa({ kullanici = BEN(), ozet = { trustedDeviceCount: 0, recoveryCodesRemaining: 0 }, query = {} } = {}) {
  yanitla(api, { "/me/security": ozet });
  const o = await ac(SettingsView, { kullanici, query, once: (pinia) => { useAuthStore(pinia).loadUser = vi.fn(() => Promise.resolve()); } });
  o.auth = useAuthStore(o.pinia);
  return o;
}

beforeEach(() => {
  vi.clearAllMocks();
  vi.spyOn(console, "warn").mockImplementation(() => {});
  window.scrollTo = () => {};
});
afterEach(() => {
  temizle();
  vi.unstubAllGlobals();
  vi.restoreAllMocks();
});

describe("Hesabım: ayarlar — profil ve e-posta", () => {
  it("profil mevcut değerlerle dolar; kaydedince PUT gider, kullanıcı yenilenir", async () => {
    const { w, auth } = await sayfa();
    expect(w.find("#fullName").element.value).toBe("Ada Lovelace");
    expect(w.find("#phone").element.value).toBe("5551112233");
    await w.find("#fullName").setValue("Ada King");
    api.put.mockResolvedValue({ message: "Profil güncellendi." });
    await w.find("form").trigger("submit");
    await flushPromises();
    expect(api.put).toHaveBeenCalledWith("/me/profile", { fullName: "Ada King", phone: "5551112233" });
    expect(auth.loadUser).toHaveBeenCalled();
    expect(toasts()).toContain("Profil güncellendi.");
  });

  it("profil kaydı reddedilirse hata bildirimi çıkar", async () => {
    const { w } = await sayfa();
    api.put.mockRejectedValue(new Error("Telefon geçersiz."));
    await w.find("form").trigger("submit");
    await flushPromises();
    expect(toasts()).toContain("Telefon geçersiz.");
  });

  it("doğrulanmamış e-postada doğrulama gönderilir ve bilgi kutusu çıkar", async () => {
    const { w } = await sayfa({ kullanici: BEN({ emailVerified: false }) });
    expect(w.text()).toContain("Doğrulanmadı");
    api.post.mockResolvedValue({ message: "Doğrulama e-postası gönderildi." });
    await w.findAll("button").find((b) => b.classes().includes("mt-4") && b.classes().includes("btn-secondary")).trigger("click");
    await flushPromises();
    expect(api.post).toHaveBeenCalledWith("/me/email/verification", {});
    expect(toasts()).toContain("Doğrulama e-postası gönderildi.");
  });

  it("e-posta zaten doğrulanmışsa kullanıcı yenilenir (bilgi kutusu çıkmaz)", async () => {
    const { w, auth } = await sayfa({ kullanici: BEN({ emailVerified: false }) });
    api.post.mockResolvedValue({ alreadyVerified: true, message: "Zaten doğrulanmış." });
    await w.findAll("button").find((b) => b.classes().includes("mt-4") && b.classes().includes("btn-secondary")).trigger("click");
    await flushPromises();
    expect(auth.loadUser).toHaveBeenCalled();
  });
});

describe("Hesabım: ayarlar — parola", () => {
  const parolaFormu = (w) => w.findAll("form")[1];
  async function doldur(w, mevcut, yeni, tekrar) {
    await w.find("#currentPassword").setValue(mevcut);
    await w.find("#newPassword").setValue(yeni);
    await w.find("#confirm").setValue(tekrar);
  }

  it("yeni parolalar eşleşmezse sunucuya gitmez", async () => {
    const { w } = await sayfa();
    await doldur(w, "Eski123!", "Yeni123!", "Baska123!");
    await parolaFormu(w).trigger("submit");
    await flushPromises();
    expect(api.put).not.toHaveBeenCalled();
    expect(w.text()).toContain("Yeni parolalar birbiriyle aynı değil.");
  });

  it("başarıda alanlar temizlenir; tekrar alanı sunucuya gönderilmez", async () => {
    const { w } = await sayfa();
    await doldur(w, "Eski123!", "Yeni123!", "Yeni123!");
    api.put.mockResolvedValue({ message: "Parola değişti." });
    await parolaFormu(w).trigger("submit");
    await flushPromises();
    expect(api.put).toHaveBeenCalledWith("/me/password", { currentPassword: "Eski123!", newPassword: "Yeni123!" });
    expect(w.find("#currentPassword").element.value).toBe("");
    expect(toasts()).toContain("Parola değişti.");
  });

  it("sunucu yeniden giriş isterse giriş akışı ?parola=degisti dönüşüyle başlar", async () => {
    const { w } = await sayfa();
    await doldur(w, "Eski123!", "Yeni123!", "Yeni123!");
    api.put.mockResolvedValue({ reauthenticate: true });
    await parolaFormu(w).trigger("submit");
    await flushPromises();
    expect(startLogin).toHaveBeenCalledWith({ returnTo: "/?parola=degisti", replace: true });
  });

  it("yanlış mevcut parola hatası formda görünür", async () => {
    const { w } = await sayfa();
    await doldur(w, "yanlis", "Yeni123!", "Yeni123!");
    api.put.mockRejectedValue(new Error("Mevcut parola yanlış."));
    await parolaFormu(w).trigger("submit");
    await flushPromises();
    expect(w.text()).toContain("Mevcut parola yanlış.");
  });

  it("?parola=degisti ile gelince bilgi verilir ve adres temizlenir", async () => {
    const { yonlendirici } = await sayfa({ query: { parola: "degisti" } });
    expect(toasts().join(" ")).toContain("Parolanız değiştirildi");
    expect(yonlendirici.replace).toHaveBeenCalledWith({ query: {} });
  });
});

describe("Hesabım: ayarlar — iki adım, kurtarma kodları", () => {
  it.each([
    [0, "Hatırlanan cihaz yok"],
    [3, "3 cihazda 30 gün"]
  ])("hatırlanan cihaz %s iken metin", async (sayi, metin) => {
    const { w } = await sayfa({ ozet: { trustedDeviceCount: sayi, recoveryCodesRemaining: 0 } });
    expect(w.text()).toContain(metin);
    expect(!!dugme(w, "Hepsini unut")).toBe(sayi > 0);
  });

  it("özet alınamazsa varsayılan açıklama çıkar", async () => {
    yanitla(api, {});
    const { w } = await ac(SettingsView, { kullanici: BEN(), once: (p) => { useAuthStore(p).loadUser = vi.fn(() => Promise.resolve()); } });
    expect(w.text()).toContain("Bu cihazı 30 gün hatırla");
  });

  it("'Hepsini unut' DELETE gönderir ve sayıyı yeniler", async () => {
    const { w } = await sayfa({ ozet: { trustedDeviceCount: 2, recoveryCodesRemaining: 0 } });
    api.delete.mockResolvedValue({ message: "Cihazlar unutturuldu." });
    const onceki = api.get.mock.calls.length;
    await dugme(w, "Hepsini unut").trigger("click");
    await flushPromises();
    expect(api.delete).toHaveBeenCalledWith("/me/trusted-devices");
    expect(api.get.mock.calls.length).toBe(onceki + 1);
  });

  it.each([
    [0, "Oluşturulmadı"], [2, "2 kod kaldı"], [8, "8 kod kaldı"]
  ])("kalan kurtarma kodu %s → '%s'", async (kalan, metin) => {
    const { w } = await sayfa({ ozet: { trustedDeviceCount: 0, recoveryCodesRemaining: kalan } });
    expect(w.text()).toContain(metin);
  });

  it("parola girilmeden kod üretilemez; üretilince kodlar gösterilir ve parola temizlenir", async () => {
    const { w } = await sayfa();
    const form = w.findAll("form")[2];
    expect(form.find("button[type=submit]").attributes("disabled")).toBeDefined();
    await w.find("#kurtarma-parola").setValue("Parola123!");
    expect(form.find("button[type=submit]").attributes("disabled")).toBeUndefined();
    api.post.mockResolvedValue({ codes: ["AAAA-1111", "BBBB-2222"], remaining: 2, message: "Kodlar yenilendi." });
    await form.trigger("submit");
    await flushPromises();
    expect(api.post).toHaveBeenCalledWith("/me/recovery-codes", { currentPassword: "Parola123!" });
    expect(w.text()).toContain("AAAA-1111");
    expect(w.find("#kurtarma-parola").element.value).toBe("");
    await dugme(w, "Kaydettim, gizle").trigger("click");
    expect(w.text()).not.toContain("AAAA-1111");
  });

  it("yanlış parolada kod üretilmez, hata görünür", async () => {
    const { w } = await sayfa();
    await w.find("#kurtarma-parola").setValue("yanlis");
    api.post.mockRejectedValue(new Error("Parola hatalı."));
    await w.findAll("form")[2].trigger("submit");
    await flushPromises();
    expect(w.text()).toContain("Parola hatalı.");
    expect(w.find("ul[aria-label='Kurtarma kodları']").exists()).toBe(false);
  });

  it("kodlar kopyalanır: metin e-postayı ve kodları içerir; pano reddederse uyarı çıkar", async () => {
    const { w } = await sayfa();
    await w.find("#kurtarma-parola").setValue("Parola123!");
    api.post.mockResolvedValue({ codes: ["AAAA-1111"], remaining: 1, message: "ok" });
    await w.findAll("form")[2].trigger("submit");
    await flushPromises();
    const yaz = vi.fn(() => Promise.resolve());
    vi.stubGlobal("navigator", { clipboard: { writeText: yaz } });
    await dugme(w, "Kopyala").trigger("click");
    await flushPromises();
    expect(yaz.mock.calls[0][0]).toContain("ada@x.test");
    expect(yaz.mock.calls[0][0]).toContain("AAAA-1111");
    expect(toasts()).toContain("Kodlar panoya kopyalandı.");
    vi.stubGlobal("navigator", { clipboard: { writeText: vi.fn(() => Promise.reject(new Error("izin yok"))) } });
    await dugme(w, "Kopyala").trigger("click");
    await flushPromises();
    expect(toasts()).toContain("Kopyalanamadı; kodları elle not alın.");
  });
});

describe("Hesabım: ayarlar — doğrulama uygulaması", () => {
  it("parola → QR → kod ile açılır; üretilen kurtarma kodları bir kez gösterilir", async () => {
    const { w } = await sayfa();
    await dugme(w, "Uygulama ekle").trigger("click");
    await w.find("#totp-parola").setValue("Parola123!");
    api.post.mockResolvedValueOnce({ secret: "ABCDEFGHJKLMNPQR", uri: "otpauth://totp/Donanex:ada?secret=ABCDEFGHJKLMNPQR" });
    await w.find("#totp-parola").element.form.dispatchEvent(new Event("submit"));
    await vi.waitFor(() => expect(w.find("#totp-kod").exists()).toBe(true));
    expect(api.post).toHaveBeenCalledWith("/me/totp/setup", { currentPassword: "Parola123!" });
    expect(w.find("img[alt^='Doğrulama uygulaması']").attributes("src")).toMatch(/^data:image\/png/);
    expect(w.text()).toContain("ABCD EFGH JKLM NPQR");

    yanitla(api, { "/me/security": { trustedDeviceCount: 0, recoveryCodesRemaining: 10, totpEnabled: true } });
    api.post.mockResolvedValueOnce({ enabled: true, recoveryCodes: ["AAAA-1111"], message: "Doğrulama uygulaması açıldı." });
    await w.find("#totp-kod").setValue("123456");
    await w.find("#totp-kod").element.form.dispatchEvent(new Event("submit"));
    await flushPromises();
    expect(api.post).toHaveBeenLastCalledWith("/me/totp/confirm", { code: "123456" });
    expect(w.text()).toContain("AAAA-1111");
    expect(w.text()).not.toContain("ABCD EFGH");
    expect(dugme(w, "Uygulamayı kapat")).toBeTruthy();
  });

  it.each([
    ["123 456", { code: "123456" }],
    ["abcd-efgh", { recoveryCode: "abcd-efgh" }]
  ])("kapatırken '%s' doğru alanla gider; ret mesajı görünür", async (yazilan, alan) => {
    const { w } = await sayfa({ ozet: { trustedDeviceCount: 0, recoveryCodesRemaining: 5, totpEnabled: true } });
    await dugme(w, "Uygulamayı kapat").trigger("click");
    await w.find("#totp-kapat-parola").setValue("Parola123!");
    await w.find("#totp-kapat-kod").setValue(yazilan);
    api.post.mockRejectedValueOnce(new Error("Kod hatalı."));
    await w.find("#totp-kapat-kod").element.form.dispatchEvent(new Event("submit"));
    await flushPromises();
    expect(api.post).toHaveBeenCalledWith("/me/totp/disable", { currentPassword: "Parola123!", ...alan });
    expect(w.text()).toContain("Kod hatalı.");
  });
});

describe("Hesabım: ayarlar — veriler ve hesap silme", () => {
  it("veri indirme tarihli dosya adıyla istenir; hata bildirim olur", async () => {
    const { w } = await sayfa();
    api.download.mockResolvedValue();
    await dugme(w, "Verilerimi indir (.json)").trigger("click");
    await flushPromises();
    const [yol, ad] = api.download.mock.calls[0];
    expect(yol).toBe("/me/data-export");
    expect(ad).toMatch(/^donanex-verilerim-\d{4}-\d{2}-\d{2}\.json$/);
    api.download.mockRejectedValue(new Error("Çok sık istendi."));
    await dugme(w, "Verilerimi indir (.json)").trigger("click");
    await flushPromises();
    expect(toasts()).toContain("Çok sık istendi.");
  });

  async function silmeAc(w) {
    await w.findAll("button").find((b) => b.classes().includes("text-red-700") && b.classes().includes("mt-4")).trigger("click");
  }

  it("silme formu ilk başta kapalıdır; onay metni (Türkçe büyük harf kuralıyla) tam yazılınca açılır", async () => {
    const { w } = await sayfa();
    expect(w.find("#silme-parola").exists()).toBe(false);
    await silmeAc(w);
    const gonder = () => w.findAll("form").at(-1).find("button[type=submit]").attributes("disabled");
    await w.find("#silme-parola").setValue("Parola123!");
    await w.find("#silme-onay").setValue("hesabimi sil");
    expect(gonder()).toBeDefined();
    await w.find("#silme-onay").setValue("HESABIMI SIL");
    expect(gonder()).toBeDefined();
    await w.find("#silme-onay").setValue("hesabımı sil");
    expect(gonder()).toBeUndefined();
    await w.find("#silme-onay").setValue("  HESABIMI SİL ");
    expect(gonder()).toBeUndefined();
  });

  it("doğru onayla silinir, oturum temizlenir, ana sayfaya gidilir", async () => {
    const { w, auth } = await sayfa();
    const assign = vi.fn();
    vi.stubGlobal("location", { assign, href: "/", pathname: "/" });
    await silmeAc(w);
    await w.find("#silme-parola").setValue("Parola123!");
    await w.find("#silme-onay").setValue("HESABIMI SİL");
    api.post.mockResolvedValue({});
    await w.findAll("form").at(-1).trigger("submit");
    await flushPromises();
    expect(api.post).toHaveBeenCalledWith("/me/delete-account", { currentPassword: "Parola123!", confirm: "HESABIMI SİL" });
    expect(auth.user).toBeNull();
    expect(assign).toHaveBeenCalledWith("/");
  });

  it("silme reddedilirse hata formda görünür, oturum korunur", async () => {
    const { w, auth } = await sayfa();
    await silmeAc(w);
    await w.find("#silme-parola").setValue("yanlis");
    await w.find("#silme-onay").setValue("HESABIMI SİL");
    api.post.mockRejectedValue(new Error("Parola hatalı."));
    await w.findAll("form").at(-1).trigger("submit");
    await flushPromises();
    expect(w.text()).toContain("Parola hatalı.");
    expect(auth.user).not.toBeNull();
  });

  it("vazgeçilince form kapanır ve alanlar sıfırlanır", async () => {
    const { w } = await sayfa();
    await silmeAc(w);
    await w.find("#silme-parola").setValue("x");
    await dugme(w, "Vazgeç").trigger("click");
    expect(w.find("#silme-parola").exists()).toBe(false);
    await silmeAc(w);
    expect(w.find("#silme-parola").element.value).toBe("");
  });
});
