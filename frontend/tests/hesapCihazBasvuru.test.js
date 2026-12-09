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
import { useAuthStore } from "../src/stores/auth.js";
import PairDeviceView from "../src/views/account/PairDeviceView.vue";
import StoreApplicationView from "../src/views/account/StoreApplicationView.vue";
import { ac, temizle } from "./destek.js";

const BEN = (ek) => ({ id: "u1", fullName: "Ada", email: "ada@x.test", roles: ["CUSTOMER"], isSystemAdmin: false, stores: [], ...ek });
const dugme = (w, ad) => w.findAll("button").find((b) => b.text() === ad);

beforeEach(() => {
  vi.clearAllMocks();
  vi.spyOn(console, "warn").mockImplementation(() => {});
  window.scrollTo = () => {};
  window.history.replaceState(null, "", "/");
});
afterEach(() => {
  temizle();
  vi.restoreAllMocks();
});

/* ------------------------------------------------------- QR cihaz eşleştirme */

const ISTEK = { device: "Windows · Chrome", ip: "1.2.3.4", createdAt: "2026-11-01T10:00:00Z" };
async function eslestir({ belirtec = "abc123", inspect = () => Promise.resolve(ISTEK) } = {}) {
  window.history.replaceState(null, "", belirtec ? `/hesabim/cihaz#t=${belirtec}` : "/hesabim/cihaz");
  api.post.mockImplementation((yol) => (yol === "/me/qr/inspect" ? inspect() : Promise.reject(new Error("beklenmeyen"))));
  return ac(PairDeviceView, { kullanici: BEN() });
}

describe("Hesabım: QR ile cihaz onayı", () => {
  it("belirteç adresten okunur, adres çubuğundan silinir ve sunucuda incelenir", async () => {
    await eslestir();
    expect(api.post).toHaveBeenCalledWith("/me/qr/inspect", { scanToken: "abc123" });
    expect(window.location.hash).toBe("");
  });

  it("belirteç yoksa sunucuya sormadan geçersiz sayılır", async () => {
    const { w } = await eslestir({ belirtec: "" });
    expect(api.post).not.toHaveBeenCalled();
    expect(w.text()).toContain("QR bağlantısı eksik");
  });

  it("süresi dolmuş istek hata olarak gösterilir", async () => {
    const { w } = await eslestir({ inspect: () => Promise.reject(new Error("İstek süresi doldu.")) });
    expect(w.text()).toContain("İstek süresi doldu.");
    expect(w.find("form").exists()).toBe(false);
  });

  it("cihaz, IP ve uyarı gösterilir; IP yoksa tire çıkar", async () => {
    const { w } = await eslestir({ inspect: () => Promise.resolve({ ...ISTEK, ip: null }) });
    expect(w.text()).toContain("Windows · Chrome");
    expect(w.text()).toContain("—");
    expect(w.text()).toContain("kendi önünüzdeki");
  });

  it("onay düğmesi yalnızca tam iki haneli sayıyla açılır", async () => {
    const { w } = await eslestir();
    const onay = () => w.find("button[type=submit]").attributes("disabled");
    expect(onay()).toBeDefined();
    for (const [girdi, kapali] of [["1", true], ["12", false], ["ab", true], ["1a", true]]) {
      await w.find("#eslesme-sayisi").setValue(girdi);
      expect(onay() !== undefined, `girdi ${girdi}`).toBe(kapali);
    }
  });

  it("onaylayınca sayıyla birlikte approve:true gider ve başarı gösterilir", async () => {
    const { w } = await eslestir();
    await w.find("#eslesme-sayisi").setValue("42");
    api.post.mockResolvedValueOnce({ approved: true });
    await w.find("form").trigger("submit");
    await flushPromises();
    expect(api.post).toHaveBeenLastCalledWith("/me/qr/approve", { scanToken: "abc123", code: "42", approve: true });
    expect(w.text()).toContain("Onaylandı. Yeni cihazda oturum açılıyor");
  });

  it("'Bu ben değilim' sayı girilmeden de reddeder", async () => {
    const { w } = await eslestir();
    api.post.mockResolvedValueOnce({ approved: false });
    await dugme(w, "Bu ben değilim, reddet").trigger("click");
    await flushPromises();
    expect(api.post).toHaveBeenLastCalledWith("/me/qr/approve", { scanToken: "abc123", code: "", approve: false });
    expect(w.text()).toContain("İstek reddedildi");
  });

  it("yanlış sayıda hata gösterilir, sayı temizlenir, form açık kalır (tekrar denenebilir)", async () => {
    const { w } = await eslestir();
    await w.find("#eslesme-sayisi").setValue("11");
    api.post.mockRejectedValueOnce(new Error("Sayı yanlış."));
    await w.find("form").trigger("submit");
    await flushPromises();
    expect(w.text()).toContain("Sayı yanlış.");
    expect(w.find("#eslesme-sayisi").element.value).toBe("");
    expect(w.find("form").exists()).toBe(true);
  });

  it.each(["İstek iptal edildi.", "İstek süresi doldu.", "Bu istek zaten kullanıldı."])("'%s' hatasında form kapanır (geçersiz istek)", async (mesaj) => {
    const { w } = await eslestir();
    await w.find("#eslesme-sayisi").setValue("11");
    api.post.mockRejectedValueOnce(new Error(mesaj));
    await w.find("form").trigger("submit");
    await flushPromises();
    expect(w.find("form").exists()).toBe(false);
    expect(w.text()).toContain(mesaj);
  });
});

/* ---------------------------------------------------------- mağaza başvurusu */

async function basvuru(kullanici = BEN()) {
  const o = await ac(StoreApplicationView, { kullanici, once: (p) => { useAuthStore(p).loadUser = vi.fn(() => Promise.resolve()); } });
  o.auth = useAuthStore(o.pinia);
  return o;
}
async function doldur(w) {
  await w.find("#name").setValue("Yeni Mağaza");
  await w.find("#description").setValue("Bilgisayar parçaları");
  await w.find("#contactEmail").setValue("magaza@x.test");
  await w.find("#phone").setValue("5550001122");
}

describe("Hesabım: mağaza başvurusu", () => {
  it("mağazası olana 'Mağazanız var' uyarısı çıkar; olmayana çıkmaz", async () => {
    const var_ = await basvuru(BEN({ stores: [{ id: "m1", slug: "t", name: "T" }] }));
    expect(var_.w.text()).toContain("Mağazanız var");
    expect((await basvuru()).w.text()).not.toContain("Mağazanız var");
  });

  it("başvuru gövdesi formu olduğu gibi yollar; başarıda form gizlenir ve kullanıcı yenilenir", async () => {
    const { w, auth } = await basvuru();
    await doldur(w);
    api.post.mockResolvedValue({ message: "ok" });
    await w.find("form").trigger("submit");
    await flushPromises();
    expect(api.post).toHaveBeenCalledWith("/me/store-application", {
      name: "Yeni Mağaza", description: "Bilgisayar parçaları", contactEmail: "magaza@x.test", phone: "5550001122", taxNumber: ""
    });
    expect(w.text()).toContain("Başvurunuz alındı");
    expect(w.find("form").exists()).toBe(false);
    expect(auth.loadUser).toHaveBeenCalled();
  });

  it("sunucu reddederse hata görünür ve form açık kalır", async () => {
    const { w, auth } = await basvuru();
    await doldur(w);
    api.post.mockRejectedValue(new Error("Zaten bekleyen bir başvurunuz var."));
    await w.find("form").trigger("submit");
    await flushPromises();
    expect(w.text()).toContain("Zaten bekleyen bir başvurunuz var.");
    expect(w.find("form").exists()).toBe(true);
    expect(auth.loadUser).not.toHaveBeenCalled();
  });
});
