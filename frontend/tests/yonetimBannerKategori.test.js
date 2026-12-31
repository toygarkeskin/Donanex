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
import BannersView from "../src/views/admin/BannersView.vue";
import CategoriesView from "../src/views/admin/CategoriesView.vue";
import { ac, yanitla, temizle } from "./destek.js";

const YONETICI = { fullName: "Y", email: "y@x.test", roles: ["SYSTEM_ADMIN"], isSystemAdmin: true, stores: [] };
const EDITOR = { fullName: "E", email: "e@x.test", roles: ["CONTENT_EDITOR"], isSystemAdmin: false, stores: [] };
const toasts = () => useToastStore().items.map((i) => i.message);
const dugme = (w, ad) => w.findAll("button").find((b) => b.text() === ad);
const onayDugmesi = (ad) => [...document.body.querySelectorAll("button")].filter((b) => b.textContent.trim() === ad).at(-1);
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

/* ---------------------------------------------------------------- bannerlar */

const BANNER = (ek) => ({
  id: "b1", title: "Yaz kampanyası", status: "draft", version: 3, live: false, placement: "home_hero", priority: 5, sortOrder: 2,
  targetPath: "/urunler", imageUrl: "/img/a.png", imageAlt: "Kampanya", imageRights: "Kendi tasarımımız",
  eyebrow: null, subtitle: null, ctaLabel: null, imageMobileUrl: null, startsAt: null, endsAt: null, ...ek
});
function bannerlar(items = [BANNER()], kullanici = YONETICI, revizyon = []) {
  yanitla(api, { "/admin/banners/b1/revisions": { items: revizyon }, "/admin/banners": { items } });
  return ac(BannersView, { kullanici });
}

describe("Yönetici: bannerlar — durum ve yetki", () => {
  it.each([
    ["draft", ["Yayınla", "Arşivle", "Düzenle"]],
    ["published", ["Duraklat", "Arşivle", "Düzenle"]],
    ["paused", ["Yayına al", "Arşivle", "Düzenle"]],
    ["archived", ["Taslağa al"]]
  ])("%s durumunda sistem yöneticisine doğru adımlar sunulur", async (durum, beklenen) => {
    const { w } = await bannerlar([BANNER({ status: durum })]);
    expect(w.findAll("li button").map((b) => b.text())).toEqual(beklenen);
  });

  it("sistem yöneticisi olmayan yayına alamaz (Yayınla/Yayına al çıkmaz)", async () => {
    const taslak = await bannerlar([BANNER({ status: "draft" })], EDITOR);
    expect(taslak.w.findAll("li button").map((b) => b.text())).toEqual(["Arşivle", "Düzenle"]);
    const durdu = await bannerlar([BANNER({ status: "paused" })], EDITOR);
    expect(durdu.w.findAll("li button").map((b) => b.text())).toEqual(["Arşivle", "Düzenle"]);
  });

  it("içerik editörü yayındaki bannerı duraklatır ama düzenleyemez", async () => {
    const { w } = await bannerlar([BANNER({ status: "published" })], EDITOR);
    expect(w.findAll("li button").map((b) => b.text())).toEqual(["Duraklat", "Arşivle"]);
  });

  it("yayındaki banner zaman penceresi dışındaysa bunu söyler", async () => {
    const dis = await bannerlar([BANNER({ status: "published", live: false })]);
    expect(dis.w.text()).toContain("vitrinde değil");
    const ic = await bannerlar([BANNER({ status: "published", live: true })]);
    expect(ic.w.text()).toContain("şu an vitrinde");
  });

  it("durum değişikliği sürüm numarasıyla gider (eşzamanlı düzenleme koruması); liste yenilenir", async () => {
    const { w } = await bannerlar();
    api.post.mockResolvedValue({});
    const onceki = api.get.mock.calls.length;
    await dugme(w, "Yayınla").trigger("click");
    await flushPromises();
    expect(api.post).toHaveBeenCalledWith("/admin/banners/b1/status", { version: 3, status: "published" });
    expect(toasts()).toContain("Yayınlandı; vitrinde görünür.");
    expect(api.get.mock.calls.length).toBeGreaterThan(onceki);
  });

  it("sunucu reddederse hata bildirilir ve liste yine de yenilenir", async () => {
    const { w } = await bannerlar();
    api.post.mockRejectedValue(new Error("Banner değiştirildi."));
    const onceki = api.get.mock.calls.length;
    await dugme(w, "Arşivle").trigger("click");
    await flushPromises();
    expect(toasts()).toContain("Banner değiştirildi.");
    expect(api.get.mock.calls.length).toBeGreaterThan(onceki);
  });

  it("banner yoksa boş durum çıkar", async () => {
    expect((await bannerlar([])).w.text()).toContain("Henüz banner yok");
  });
});

describe("Yönetici: bannerlar — form", () => {
  it("görsel yüklenmeden kaydedilemez; yükleme görseli forma yazar", async () => {
    const { w } = await bannerlar([]);
    await dugme(w, "Yeni banner").trigger("click");
    const kaydet = () => w.find("button[type=submit]").attributes("disabled");
    expect(kaydet()).toBeDefined();
    api.upload.mockResolvedValue({ imageUrl: "/img/yeni.png" });
    await dosyaSec(w.find("input[type=file]"), new File(["x"], "a.png", { type: "image/png" }));
    expect(api.upload.mock.calls[0][0]).toBe("/admin/gorseller");
    expect(kaydet()).toBeUndefined();
    expect(toasts()).toContain("Görsel yüklendi; kaydedince yayındaki banner'a yansır.");
  });

  it("görsel yükleme hatası bildirilir ve kayıt kapalı kalır", async () => {
    const { w } = await bannerlar([]);
    await dugme(w, "Yeni banner").trigger("click");
    api.upload.mockRejectedValue(new Error("Dosya çok büyük."));
    await dosyaSec(w.find("input[type=file]"), new File(["x"], "a.png", { type: "image/png" }));
    expect(toasts()).toContain("Dosya çok büyük.");
    expect(w.find("button[type=submit]").attributes("disabled")).toBeDefined();
  });

  it("yeni banner: sayılar sayıya, boş mobil görsel ve boş tarihler null'a çevrilir", async () => {
    const { w } = await bannerlar([]);
    await dugme(w, "Yeni banner").trigger("click");
    api.upload.mockResolvedValue({ imageUrl: "/img/yeni.png" });
    await dosyaSec(w.find("input[type=file]"), new File(["x"], "a.png", { type: "image/png" }));
    await w.find("#b-baslik").setValue("Kış indirimi");
    await w.find("#b-gorsel-alt").setValue("İndirim görseli");
    await w.find("#b-hak").setValue("Kendi tasarımımız");
    await w.find("#b-oncelik").setValue("40");
    await w.find("#b-sira").setValue("");
    await w.find("#b-bit").setValue("2026-12-31T23:30");
    api.post.mockResolvedValue({});
    await w.find("form").trigger("submit");
    await flushPromises();
    const [yol, govde] = api.post.mock.calls[0];
    expect(yol).toBe("/admin/banners");
    expect(govde).toMatchObject({ placement: "home_hero", title: "Kış indirimi", priority: 40, sortOrder: 0, imageMobileUrl: null, startsAt: null, imageUrl: "/img/yeni.png" });
    expect(govde.endsAt).toBe(new Date("2026-12-31T23:30").toISOString());
    expect(toasts()).toContain("Banner kaydedildi.");
    expect(w.find("form").exists()).toBe(false);
  });

  it("düzenleme: formu doldurur, PUT'a sürüm numarasını ekler; geçmiş sürüm forma yüklenebilir", async () => {
    const revizyon = [{ version: 2, createdAt: "2026-10-01T10:00:00Z", status: "draft", actorName: "Ayşe", data: { title: "Eski başlık", targetPath: "/eski", imageUrl: "/img/e.png", imageAlt: "e", imageRights: "k", priority: 1, sortOrder: 1 } }];
    const { w } = await bannerlar([BANNER()], YONETICI, revizyon);
    await dugme(w, "Düzenle").trigger("click");
    await flushPromises();
    expect(w.find("#b-baslik").element.value).toBe("Yaz kampanyası");
    expect(w.text()).toContain("Sürüm 2");
    await dugme(w, "Forma yükle").trigger("click");
    expect(w.find("#b-baslik").element.value).toBe("Eski başlık");
    expect(toasts()).toContain("Sürüm 2 forma yüklendi; kaydedince geçerli olur.");
    api.put.mockResolvedValue({});
    await w.find("form").trigger("submit");
    await flushPromises();
    expect(api.put.mock.calls[0][0]).toBe("/admin/banners/b1");
    expect(api.put.mock.calls[0][1]).toMatchObject({ title: "Eski başlık", version: 3 });
  });

  it("başkası aynı anda değiştirdiyse ('değiştirildi') form kapanır ve güncel liste yüklenir", async () => {
    const { w } = await bannerlar();
    await dugme(w, "Düzenle").trigger("click");
    await flushPromises();
    api.put.mockRejectedValue(Object.assign(new Error("Banner siz düzenlerken değiştirildi."), { status: 409 }));
    const onceki = api.get.mock.calls.length;
    await w.find("form").trigger("submit");
    await flushPromises();
    expect(w.find("form").exists()).toBe(false);
    expect(api.get.mock.calls.length).toBeGreaterThan(onceki);
  });

  it("çakışma durum koduyla (409) anlaşılır: mesaj metni değişse de form kapanır, metin 409 değilse kapanmaz", async () => {
    const { w } = await bannerlar();
    await dugme(w, "Düzenle").trigger("click");
    await flushPromises();
    // Metinde "değiştirildi" geçse bile 409 değilse çakışma sayılmaz.
    api.put.mockRejectedValueOnce(new Error("Banner değiştirildi."));
    await w.find("form").trigger("submit");
    await flushPromises();
    expect(w.find("form").exists()).toBe(true);
    // Sunucu mesajı başka yazılsa da 409 çakışmadır.
    api.put.mockRejectedValueOnce(Object.assign(new Error("Kayıt güncel değil."), { status: 409 }));
    await w.find("form").trigger("submit");
    await flushPromises();
    expect(w.find("form").exists()).toBe(false);
  });

  it("başka bir kayıt hatasında form açık kalır", async () => {
    const { w } = await bannerlar();
    await dugme(w, "Düzenle").trigger("click");
    await flushPromises();
    api.put.mockRejectedValue(new Error("Bağlantı yalnızca site içi olabilir."));
    await w.find("form").trigger("submit");
    await flushPromises();
    expect(w.find("form").exists()).toBe(true);
    expect(toasts()).toContain("Bağlantı yalnızca site içi olabilir.");
  });
});

/* -------------------------------------------------------------- kategoriler */

const KAT = (ek) => ({ id: "k1", name: "Bilgisayar", slug: "bilgisayar", parentId: null, description: null, imageUrl: null, position: 0, status: "active", seoTitle: null, seoDescription: null, version: 7, productCount: 0, childCount: 0, ...ek });
function kategoriler(items) {
  yanitla(api, { "/admin/categories": { items } });
  return ac(CategoriesView, { kullanici: YONETICI });
}
const AGAC = [
  KAT({ id: "alt", name: "Dizüstü", parentId: "k1", slug: "dizustu", position: 0, childCount: 1 }),
  KAT({ id: "k1", name: "Bilgisayar", childCount: 1 }),
  KAT({ id: "k2", name: "Aksesuar", slug: "aksesuar", productCount: 4 }),
  KAT({ id: "alt2", name: "Oyun dizüstü", parentId: "alt", slug: "oyun", position: 0 })
];

describe("Yönetici: kategoriler", () => {
  it("ağaç sırası: ebeveynin hemen altında çocukları, derinliğe göre girintili", async () => {
    const { w } = await kategoriler(AGAC);
    const adlar = w.findAll("tbody tr p.font-medium").map((p) => p.text());
    expect(adlar).toEqual(["Bilgisayar", "Dizüstü", "Oyun dizüstü", "Aksesuar"]);
    const girinti = w.findAll("tbody tr td:first-child > div").map((d) => d.attributes("style"));
    expect(girinti[0]).toContain("padding-left: 0px");
    expect(girinti[1]).toContain("padding-left: 20px");
    expect(girinti[2]).toContain("padding-left: 40px");
  });

  it("gizli kategori 'Gizli', diğeri 'Vitrinde' yazar", async () => {
    const { w } = await kategoriler([KAT({ status: "hidden" }), KAT({ id: "k2", name: "B", slug: "b" })]);
    const m = w.findAll("tbody tr").map((t) => t.text());
    expect(m[0]).toContain("Gizli");
    expect(m[1]).toContain("Vitrinde");
  });

  it("ürünü ya da alt kategorisi olan kategori silinemez", async () => {
    const { w } = await kategoriler(AGAC);
    const sil = (i) => w.findAll("tbody tr")[i].findAll("button").find((b) => b.text() === "Sil");
    expect(sil(0).attributes("disabled")).toBeDefined(); // altı var
    expect(sil(1).attributes("disabled")).toBeDefined(); // altı var
    expect(sil(2).attributes("disabled")).toBeUndefined(); // en alt, boş
    expect(sil(3).attributes("disabled")).toBeDefined(); // ürünü var
  });

  it("silme onay ister; onayda DELETE gider, hata bildirim olur", async () => {
    const { w } = await kategoriler([KAT()]);
    await dugme(w, "Sil").trigger("click");
    expect(api.delete).not.toHaveBeenCalled();
    expect(document.body.textContent).toContain("Bilgisayar silinsin mi?");
    api.delete.mockResolvedValue({});
    await flushPromises();
    onayDugmesi("Sil").click();
    await flushPromises();
    expect(api.delete).toHaveBeenCalledWith("/admin/categories/k1");
    expect(toasts()).toContain("Kategori silindi.");
  });

  it("üst kategori seçeneklerinde düzenlenen kategorinin kendisi yer almaz; yenide hepsi vardır", async () => {
    const { w } = await kategoriler(AGAC);
    await dugme(w, "Yeni kategori").trigger("click");
    expect(w.findAll("#kat-ust option").length).toBe(1 + 4);
    await dugme(w, "Vazgeç").trigger("click");
    await w.findAll("tbody tr")[0].findAll("button").find((b) => b.text() === "Düzenle").trigger("click");
    const secenekler = w.findAll("#kat-ust option").map((o) => o.text());
    expect(secenekler).not.toContain("Bilgisayar");
    expect(secenekler.length).toBe(1 + 3);
  });

  it("yeni kategori: ebeveynsiz ve görselsiz null gider, sıra sayıya çevrilir", async () => {
    const { w } = await kategoriler([]);
    await dugme(w, "Yeni kategori").trigger("click");
    await w.find("#kat-ad").setValue("Monitör");
    await w.find("#kat-sira").setValue("12");
    api.post.mockResolvedValue({});
    await w.find("form").trigger("submit");
    await flushPromises();
    expect(api.post).toHaveBeenCalledWith("/admin/categories", {
      name: "Monitör", parentId: null, description: "", imageUrl: null, position: 12, status: "active", seoTitle: "", seoDescription: ""
    });
    expect(toasts()).toContain("Kategori kaydedildi.");
  });

  it("düzenleme PUT'a sürümü ekler; eşzamanlı değişiklik hatasında form kapanır", async () => {
    const { w } = await kategoriler([KAT()]);
    await dugme(w, "Düzenle").trigger("click");
    expect(w.text()).toContain("?kategori=bilgisayar");
    api.put.mockRejectedValueOnce(Object.assign(new Error("Kategori değiştirildi."), { status: 409 }));
    await w.find("form").trigger("submit");
    await flushPromises();
    expect(api.put.mock.calls[0][0]).toBe("/admin/categories/k1");
    expect(api.put.mock.calls[0][1].version).toBe(7);
    expect(w.find("form").exists()).toBe(false);
  });

  it("görsel yüklenir; 'Kaldır' görseli temizler", async () => {
    const { w } = await kategoriler([]);
    await dugme(w, "Yeni kategori").trigger("click");
    api.upload.mockResolvedValue({ imageUrl: "/img/k.png" });
    await dosyaSec(w.find("input[type=file]"), new File(["x"], "k.png", { type: "image/png" }));
    expect(w.find("img").attributes("src")).toBe("/img/k.png");
    await dugme(w, "Kaldır").trigger("click");
    expect(w.find("form img").exists()).toBe(false);
  });

  it("kategori yoksa boş durum çıkar", async () => {
    expect((await kategoriler([])).w.text()).toContain("Henüz kategori yok");
  });
});
