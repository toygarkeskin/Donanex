// @vitest-environment jsdom
import { describe, it, expect, beforeEach, afterEach, vi } from "vitest";
import { flushPromises } from "@vue/test-utils";

vi.mock("../src/lib/api", async (orijinal) => {
  const gercek = await orijinal();
  const cagri = vi.fn();
  const api = Object.assign(cagri, { get: vi.fn(), post: vi.fn(), put: vi.fn(), patch: vi.fn(), delete: vi.fn(), upload: vi.fn() });
  return { ...gercek, api, refreshAccessToken: vi.fn(() => Promise.resolve(null)), oturumIziVar: () => false };
});

import { api } from "../src/lib/api";
import { useToastStore } from "../src/stores/toast.js";
import PagesView from "../src/views/admin/PagesView.vue";
import BrandsView from "../src/views/admin/BrandsView.vue";
import { ac, yanitla, temizle } from "./destek.js";

const YONETICI = { fullName: "Y", email: "y@x.test", roles: ["SYSTEM_ADMIN"], isSystemAdmin: true, stores: [] };
const toasts = () => useToastStore().items.map((i) => i.message);
const dugme = (w, ad) => w.findAll("button").find((b) => b.text() === ad);
const dosyaSec = async (girdi, dosya) => {
  Object.defineProperty(girdi.element, "files", { value: [dosya], configurable: true });
  await girdi.trigger("change");
  await flushPromises();
};

beforeEach(() => {
  vi.clearAllMocks();
  vi.spyOn(console, "warn").mockImplementation(() => {});
  window.scrollTo = () => {};
});
afterEach(() => {
  temizle();
  vi.restoreAllMocks();
});

/* ------------------------------------------------------------------ sayfalar */

const SAYFA = (ek) => ({ slug: "hakkimizda", status: "default", updatedAt: null, path: "/hakkimizda", ...ek });
const DETAY = (page, revisions = []) => ({ page: { version: 0, title: "", description: "", body: "", status: "draft", ...page }, revisions });
function sayfalar(items = [SAYFA()], detaylar = {}) {
  yanitla(api, {
    "/admin/pages/": (yol) => detaylar[yol.split("/").pop()] ?? DETAY({}),
    "/admin/pages": { items }
  });
  return ac(PagesView, { kullanici: YONETICI });
}
const duzenleDugmesi = (w, i = 0) => w.findAll("tbody tr")[i].find("button");

describe("İçerik editörü: sayfalar", () => {
  const EDITOR = { ...YONETICI, roles: ["CONTENT_EDITOR"], isSystemAdmin: false };
  it.each([["draft", false], ["published", true]])("%s kayıtta durum değişmez; kaydetme kilitli = %s", async (status, kilitli) => {
    yanitla(api, {
      "/admin/pages/": DETAY({ version: 2, title: "Hakkımızda", body: "Metin.", status }),
      "/admin/pages": { items: [SAYFA({ status })] }
    });
    const { w } = await ac(PagesView, { kullanici: EDITOR });
    await duzenleDugmesi(w).trigger("click");
    await flushPromises();
    expect(w.find("#sy-durum").element.disabled).toBe(true);
    expect(w.find("form button[type=submit]").element.disabled).toBe(kilitli);
    expect(w.text()).toContain(kilitli ? "yalnızca sistem yöneticisi değiştirebilir" : "yayına sistem yöneticisi alır");
  });
});

describe("Yönetici: sayfalar", () => {
  it("durumlar Türkçe yazılır; ek sayfa işaretlenir", async () => {
    const { w } = await sayfalar([SAYFA(), SAYFA({ slug: "kvkk", status: "published" }), SAYFA({ slug: "kargo-bilgisi", status: "draft", custom: true })]);
    const satirlar = w.findAll("tbody tr").map((t) => t.text());
    expect(satirlar[0]).toContain("Varsayılan metin");
    expect(satirlar[1]).toContain("Yayında");
    expect(satirlar[2]).toContain("Taslak");
    expect(satirlar[2]).toContain("ek sayfa");
  });

  it("hiç özelleştirilmemiş sayfa düzenlenirken varsayılan metin taslak olarak forma gelir; sürüm gönderilmez", async () => {
    const { w } = await sayfalar();
    await duzenleDugmesi(w).trigger("click");
    await flushPromises();
    expect(w.find("#sy-baslik").element.value.length).toBeGreaterThan(0);
    expect(w.find("#sy-metin").element.value.length).toBeGreaterThan(20);
    expect(w.find("#sy-durum").element.value).toBe("draft");
    api.put.mockResolvedValue({});
    await w.find("form").trigger("submit");
    await flushPromises();
    expect(api.put.mock.calls[0][0]).toBe("/admin/pages/hakkimizda");
    expect(api.put.mock.calls[0][1].version).toBeUndefined();
    expect(toasts()).toContain("Taslak kaydedildi.");
  });

  it("kayıtlı sayfa mevcut değerlerle açılır, sürümle kaydedilir; yayın durumu doğru bildirilir", async () => {
    const { w } = await sayfalar([SAYFA({ status: "draft" })], { hakkimizda: DETAY({ version: 4, title: "Biz kimiz", description: "kısa", body: "Metin", status: "draft" }) });
    await duzenleDugmesi(w).trigger("click");
    await flushPromises();
    expect(w.find("#sy-baslik").element.value).toBe("Biz kimiz");
    await w.find("#sy-durum").setValue("published");
    api.put.mockResolvedValue({});
    await w.find("form").trigger("submit");
    await flushPromises();
    expect(api.put.mock.calls[0][1]).toEqual({ version: 4, title: "Biz kimiz", description: "kısa", body: "Metin", status: "published" });
    expect(toasts()).toContain("Sayfa yayında.");
    expect(w.find("#sy-baslik").exists()).toBe(false);
  });

  it("başkası değiştirdiyse ya da sayfa silindiyse form kapanır ve liste yenilenir", async () => {
    const { w } = await sayfalar([SAYFA()], { hakkimizda: DETAY({ version: 2, title: "t", body: "b" }) });
    await duzenleDugmesi(w).trigger("click");
    await flushPromises();
    api.put.mockRejectedValue(Object.assign(new Error("Sayfa siz düzenlerken değiştirildi."), { status: 409 }));
    const onceki = api.get.mock.calls.length;
    await w.find("form").trigger("submit");
    await flushPromises();
    expect(w.find("form").exists()).toBe(false);
    expect(api.get.mock.calls.length).toBeGreaterThan(onceki);
  });

  it("geçmiş sürüm forma yüklenir (kaydedene kadar geçerli olmaz)", async () => {
    const rev = [{ version: 1, title: "Eski", description: "e", body: "Eski metin", createdAt: "2026-10-01T10:00:00Z", status: "published" }];
    const { w } = await sayfalar([SAYFA()], { hakkimizda: DETAY({ version: 2, title: "Yeni", body: "Yeni metin" }, rev) });
    await duzenleDugmesi(w).trigger("click");
    await flushPromises();
    await dugme(w, "Forma yükle").trigger("click");
    expect(w.find("#sy-baslik").element.value).toBe("Eski");
    expect(api.put).not.toHaveBeenCalled();
    expect(toasts()).toContain("Sürüm 1 forma yüklendi; kaydedince yeni sürüm olur.");
  });
});

describe("Yönetici: yeni sayfa adresi", () => {
  async function yeniAdresle(w, adres) {
    if (!w.find("#sy-yeni").exists()) await dugme(w, "Yeni sayfa").trigger("click");
    await w.find("#sy-yeni").setValue(adres);
    await w.find("form").trigger("submit");
    await flushPromises();
  }

  it.each([
    ["ab", "3–40"],
    ["Kargo-Bilgisi", "küçük harf"],
    ["kargo bilgisi", "küçük harf"],
    ["kargo-bilgisi-", "küçük harf"],
    ["-kargo", "küçük harf"],
    ["kargo--bilgi", "küçük harf"],
    ["kargöbilgi", "Türkçe karakter yok"],
    ["a".repeat(41), "3–40"]
  ])("'%s' adresi reddedilir", async (adres, parca) => {
    const { w } = await sayfalar();
    await yeniAdresle(w, adres);
    expect(w.text()).toContain(parca);
    expect(api.get.mock.calls.some((c) => c[0].startsWith("/admin/pages/"))).toBe(false);
  });

  it("var olan bir adres reddedilir", async () => {
    const { w } = await sayfalar();
    await yeniAdresle(w, "hakkimizda");
    expect(w.text()).toContain("zaten bir sayfa var");
  });

  it("geçerli yeni adres düzenleme formunu açar (ek sayfa, örnek metin uyarısı yok)", async () => {
    const { w } = await sayfalar();
    await yeniAdresle(w, "kargo-bilgisi");
    expect(api.get).toHaveBeenCalledWith("/admin/pages/kargo-bilgisi");
    expect(w.find("#sy-baslik").exists()).toBe(true);
    expect(w.find("#sy-baslik").element.value).toBe("");
  });
});

describe("Yönetici: SSS sayfası soru-cevap listesi", () => {
  const SSS = DETAY({ version: 3, title: "SSS", body: "## Kargo ne zaman gelir?\nİki günde.\n\n## İade var mı?\nEvet.", status: "published" });
  async function sssAc() {
    const o = await sayfalar([SAYFA({ slug: "sss", status: "published", path: "/sss" })], { sss: SSS });
    await duzenleDugmesi(o.w).trigger("click");
    await flushPromises();
    return o;
  }

  it("metin soru-cevap alanlarına ayrılır", async () => {
    const { w } = await sssAc();
    expect(w.find("input[aria-label='Soru 1']").element.value).toBe("Kargo ne zaman gelir?");
    expect(w.find("textarea[aria-label='Cevap 2']").element.value).toBe("Evet.");
    expect(w.find("#sy-metin").exists()).toBe(false);
  });

  it("yukarı/aşağı taşıma sırayı değiştirir; sınırlarda işlem yapmaz", async () => {
    const { w } = await sssAc();
    await w.find("button[aria-label='Aşağı']").trigger("click");
    expect(w.find("input[aria-label='Soru 1']").element.value).toBe("İade var mı?");
    await w.find("button[aria-label='Yukarı']").trigger("click"); // ilk satırın yukarısı: sınır
    expect(w.find("input[aria-label='Soru 1']").element.value).toBe("İade var mı?");
  });

  it("boş soru ya da cevap kaydı engeller; soru kalmaması da engeller", async () => {
    const { w } = await sssAc();
    await dugme(w, "Soru ekle").trigger("click");
    await w.find("form").trigger("submit");
    await flushPromises();
    await vi.waitFor(() => expect(toasts()).toContain("Her sorunun metni ve cevabı dolu olmalı; en az bir soru gerekir."));
    expect(api.put).not.toHaveBeenCalled();
    for (let i = 0; i < 3; i++) await w.findAll("fieldset button").find((b) => b.text() === "Sil").trigger("click");
    await w.find("form").trigger("submit");
    await flushPromises();
    expect(api.put).not.toHaveBeenCalled();
  });

  it("kayıtta liste yeniden metne çevrilip gönderilir", async () => {
    const { w } = await sssAc();
    await w.find("input[aria-label='Soru 2']").setValue("İade süresi?");
    api.put.mockResolvedValue({});
    await w.find("form").trigger("submit");
    await flushPromises();
    const govde = api.put.mock.calls[0][1].body;
    expect(govde).toContain("## Kargo ne zaman gelir?");
    expect(govde).toContain("## İade süresi?");
    expect(govde).toContain("Evet.");
  });
});

/* ------------------------------------------------------------------ markalar */

const MARKA = (ek) => ({ id: "m1", name: "Kingston", slug: "kingston", description: null, logoUrl: null, verified: true, status: "active", version: 5, productCount: 12, ...ek });
function markalar(items = [MARKA()]) {
  yanitla(api, { "/admin/brands": { items } });
  return ac(BrandsView, { kullanici: YONETICI });
}

describe("Yönetici: markalar", () => {
  it("adres, onaylı rozeti, görünürlük ve ürün sayısı gösterilir; yoksa boş durum çıkar", async () => {
    const { w } = await markalar([MARKA(), MARKA({ id: "m2", name: "Gizli Marka", slug: "gizli", verified: false, status: "hidden" })]);
    expect(w.text()).toContain("/markalar/kingston · onaylı");
    expect(w.text()).not.toContain("/markalar/gizli · onaylı");
    expect(w.text()).toContain("Gizli");
    expect(w.text()).toContain("12");
    expect((await markalar([])).w.text()).toContain("Henüz marka yok");
  });

  it("yeni marka: logosuz null gider", async () => {
    const { w } = await markalar([]);
    await dugme(w, "Yeni marka").trigger("click");
    await w.find("#marka-ad").setValue("Logitech");
    api.post.mockResolvedValue({});
    await w.find("form").trigger("submit");
    await flushPromises();
    expect(api.post).toHaveBeenCalledWith("/admin/brands", { name: "Logitech", description: "", logoUrl: null, verified: false, status: "active" });
    await vi.waitFor(() => expect(toasts()).toContain("Marka kaydedildi."));
  });

  it("düzenleme mevcut değerleri doldurur; PUT sürümü ekler", async () => {
    const { w } = await markalar();
    await dugme(w, "Düzenle").trigger("click");
    expect(w.find("#marka-ad").element.value).toBe("Kingston");
    await w.find("#marka-durum").setValue("hidden");
    api.put.mockResolvedValue({});
    await w.find("form").trigger("submit");
    await flushPromises();
    expect(api.put.mock.calls[0][0]).toBe("/admin/brands/m1");
    expect(api.put.mock.calls[0][1]).toMatchObject({ status: "hidden", verified: true, version: 5 });
  });

  it("eşzamanlı değişiklik hatasında form kapanır ve liste yenilenir; diğer hatada açık kalır", async () => {
    const { w } = await markalar();
    await dugme(w, "Düzenle").trigger("click");
    api.put.mockRejectedValueOnce(new Error("Ad zaten kullanılıyor."));
    await w.find("form").trigger("submit");
    await flushPromises();
    expect(w.find("form").exists()).toBe(true);
    api.put.mockRejectedValueOnce(Object.assign(new Error("Marka değiştirildi."), { status: 409 }));
    const onceki = api.get.mock.calls.length;
    await w.find("form").trigger("submit");
    await flushPromises();
    expect(w.find("form").exists()).toBe(false);
    expect(api.get.mock.calls.length).toBeGreaterThan(onceki);
  });

  it("logo yüklenir, hata bildirilir, 'Logoyu kaldır' temizler", async () => {
    const { w } = await markalar([]);
    await dugme(w, "Yeni marka").trigger("click");
    api.upload.mockRejectedValueOnce(new Error("Dosya türü desteklenmiyor."));
    await dosyaSec(w.find("input[type=file]"), new File(["x"], "l.png", { type: "image/png" }));
    await vi.waitFor(() => expect(toasts()).toContain("Dosya türü desteklenmiyor."));
    api.upload.mockResolvedValueOnce({ imageUrl: "/img/l.png" });
    await dosyaSec(w.find("input[type=file]"), new File(["x"], "l.png", { type: "image/png" }));
    await vi.waitFor(() => expect(toasts()).toContain("Logo yüklendi; kaydedince yayına girer."));
    await dugme(w, "Logoyu kaldır").trigger("click");
    expect(dugme(w, "Logoyu kaldır")).toBeUndefined();
  });
});
