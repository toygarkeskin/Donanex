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
import ReviewsView from "../src/views/admin/ReviewsView.vue";
import MaintenanceView from "../src/views/admin/MaintenanceView.vue";
import { ac, yanitla, hata, temizle } from "./destek.js";

const YONETICI = { fullName: "Y", email: "y@x.test", roles: ["SYSTEM_ADMIN"], isSystemAdmin: true, stores: [] };
const toasts = () => useToastStore().items.map((i) => i.message);
const dugme = (w, ad) => w.findAll("button").find((b) => b.text() === ad);

beforeEach(() => {
  vi.clearAllMocks();
  vi.spyOn(console, "warn").mockImplementation(() => {});
  window.scrollTo = () => {};
});
afterEach(() => {
  temizle();
  vi.restoreAllMocks();
});

/* ------------------------------------------------------------------ yorumlar */

const YORUM = (ek) => ({
  id: "y1", rating: 1, authorName: "Ali", status: "reported", reportCount: 3, lastReportReason: "spam", createdAt: "2026-11-01T10:00:00Z",
  productName: "SSD", storeName: "Teknoloji Evi", body: "Berbat ürün", moderationReason: null, ...ek
});
function yorumlar(items = [YORUM()]) {
  yanitla(api, { "/admin/reviews": { items, total: items.length, page: 1, pages: 1 } });
  return ac(ReviewsView, { kullanici: YONETICI });
}
const secYorum = async (w) => { await w.find("ul li").trigger("click"); };

describe("Yönetici: yorum moderasyonu", () => {
  it("varsayılan süzgeç 'raporlanan'; rapor sayısı ve gerekçesi gösterilir", async () => {
    const { w } = await yorumlar();
    expect(api.get.mock.calls[0][0]).toContain("status=reported");
    expect(w.text()).toContain("3 rapor · Spam");
    expect(w.text()).toContain("Berbat ürün");
  });

  it("raporu olmayan yorumda rapor rozeti çıkmaz; önceki karar gerekçesi yazılır", async () => {
    const { w } = await yorumlar([YORUM({ reportCount: 0, status: "hidden", moderationReason: "abuse" })]);
    expect(w.text()).not.toContain("rapor ·");
    expect(w.text()).toContain("Son karar gerekçesi: Hakaret");
    expect(w.text()).toContain("Gizli");
  });

  it("yorum yoksa boş durum; yükleme hatasında 'Yeniden dene' çıkar ve tekrar yükler", async () => {
    expect((await yorumlar([])).w.text()).toContain("Bu süzgeçte yorum yok");
    yanitla(api, { "/admin/reviews": hata("Sunucu yanıt vermedi") });
    const { w } = await ac(ReviewsView, { kullanici: YONETICI });
    expect(w.text()).toContain("Sunucu yanıt vermedi");
    yanitla(api, { "/admin/reviews": { items: [YORUM()], total: 1, page: 1, pages: 1 } });
    await dugme(w, "Yeniden dene").trigger("click");
    await flushPromises();
    expect(w.text()).toContain("Berbat ürün");
  });

  it("süzgeç değişince seçili yorum kapanır ve sayfa 1'e döner", async () => {
    const { w } = await yorumlar();
    await secYorum(w);
    expect(w.text()).toContain("Karar ver");
    await w.find("select[aria-label='Durum']").setValue("hidden");
    await flushPromises();
    expect(w.text()).not.toContain("Karar ver");
    expect(api.get.mock.calls.at(-1)[0]).toContain("status=hidden");
  });

  it("raporlanan yorumda yayın düğmesi 'Raporu reddet, yayında kalsın' yazar; diğerinde 'Yayına al'", async () => {
    const rapor = await yorumlar();
    await secYorum(rapor.w);
    expect(dugme(rapor.w, "Raporu reddet, yayında kalsın")).toBeDefined();
    const gizli = await yorumlar([YORUM({ status: "hidden" })]);
    await secYorum(gizli.w);
    expect(dugme(gizli.w, "Yayına al")).toBeDefined();
  });

  it.each(["Gizle", "Reddet"])("'%s' gerekçesiz sunucuya gitmez", async (ad) => {
    const { w } = await yorumlar();
    await secYorum(w);
    await dugme(w, ad).trigger("click");
    await flushPromises();
    expect(api.post).not.toHaveBeenCalled();
    expect(toasts()).toContain("Reddetmek ya da gizlemek için bir gerekçe seçin.");
  });

  it("gerekçeyle reddetme gider; panel kapanır, liste yenilenir", async () => {
    const { w } = await yorumlar();
    await secYorum(w);
    await w.find("#reason").setValue("abuse");
    api.post.mockResolvedValue({ message: "Yorum reddedildi." });
    const once = api.get.mock.calls.length;
    await dugme(w, "Reddet").trigger("click");
    await flushPromises();
    // Geri alınamaz: onay penceresi çıkar, onaylanana kadar sunucuya gitmez.
    expect(api.post).not.toHaveBeenCalled();
    expect(document.body.textContent).toContain("Yorum reddedilsin mi?");
    [...document.body.querySelectorAll("button")].filter((b) => b.textContent.trim() === "Reddet").at(-1).click();
    await flushPromises();
    expect(api.post).toHaveBeenCalledWith("/admin/reviews/y1/moderate", { action: "reject", reason: "abuse" });
    expect(toasts()).toContain("Yorum reddedildi.");
    expect(w.text()).not.toContain("Karar ver");
    expect(api.get.mock.calls.length).toBe(once + 1);
  });

  it("yayına alma gerekçe istemez ve gerekçe göndermez (seçili olsa bile)", async () => {
    const { w } = await yorumlar();
    await secYorum(w);
    await w.find("#reason").setValue("spam");
    api.post.mockResolvedValue({});
    await dugme(w, "Raporu reddet, yayında kalsın").trigger("click");
    await flushPromises();
    expect(api.post).toHaveBeenCalledWith("/admin/reviews/y1/moderate", { action: "publish", reason: undefined });
    expect(toasts()).toContain("Yorum durumu güncellendi.");
  });

  it("başka yorum seçilince önceki gerekçe sıfırlanır", async () => {
    const { w } = await yorumlar([YORUM(), YORUM({ id: "y2" })]);
    await w.findAll("ul li")[0].trigger("click");
    await w.find("#reason").setValue("spam");
    await w.findAll("ul li")[1].trigger("click");
    expect(w.find("#reason").element.value).toBe("");
  });

  it("sunucu reddederse hata bildirilir, panel açık kalır", async () => {
    const { w } = await yorumlar();
    await secYorum(w);
    await w.find("#reason").setValue("spam");
    api.post.mockRejectedValue(new Error("Yorum zaten reddedilmiş."));
    await dugme(w, "Gizle").trigger("click");
    await flushPromises();
    expect(toasts()).toContain("Yorum zaten reddedilmiş.");
    expect(w.text()).toContain("Karar ver");
  });
});

/* --------------------------------------------------------------------- bakım */

const VARSAYILAN_MESAJ = "Kısa bir bakım çalışması yapıyoruz. Sepet ve sipariş işlemleri geçici olarak kapalı; birazdan tekrar deneyin.";
function bakim({ version = 0, status = "draft", message = "Özel mesaj", revisions = [] } = {}) {
  yanitla(api, {
    "/admin/site-settings/maintenance": { setting: { version, status, data: { message } }, revisions },
    "/site-settings/maintenance": { status: "draft" }
  });
  return ac(MaintenanceView, { kullanici: YONETICI });
}
const acik = (w) => w.find("input[type=checkbox]");

describe("Yönetici: bakım modu", () => {
  it("kayıt yokken varsayılan mesajla ve KAPALI başlar", async () => {
    const { w } = await bakim();
    expect(w.find("#bk-mesaj").element.value).toBe(VARSAYILAN_MESAJ);
    expect(acik(w).element.checked).toBe(false);
    expect(w.text()).not.toContain("Bakım açık:");
  });

  it("yayındaki kayıt AÇIK gelir ve uyarı gösterir; taslak kayıt KAPALI gelir", async () => {
    const a = await bakim({ version: 4, status: "published" });
    expect(acik(a.w).element.checked).toBe(true);
    expect(a.w.text()).toContain("Bakım açık: müşteriler şu anda sipariş veremiyor.");
    expect(a.w.text()).toContain("· sürüm 4");
    const k = await bakim({ version: 4, status: "draft" });
    expect(acik(k.w).element.checked).toBe(false);
    expect(k.w.find("#bk-mesaj").element.value).toBe("Özel mesaj");
  });

  it("ilk kayıtta sürüm gönderilmez; açıkken 'published', kapalıyken 'draft' gider", async () => {
    const { w } = await bakim();
    api.put.mockResolvedValue({});
    await acik(w).setValue(true);
    await w.find("form").trigger("submit");
    await flushPromises();
    // Açmak müşterileri sipariş veremez hale getirir: onaylanana kadar kaydedilmez.
    expect(api.put).not.toHaveBeenCalled();
    expect(document.body.textContent).toContain("Bakım modu açılsın mı?");
    [...document.body.querySelectorAll("button")].filter((b) => b.textContent.trim() === "Bakımı aç").at(-1).click();
    await flushPromises();
    expect(api.put.mock.calls[0][0]).toBe("/admin/site-settings/maintenance");
    expect(api.put.mock.calls[0][1]).toEqual({ version: undefined, status: "published", data: { message: VARSAYILAN_MESAJ } });
    expect(toasts()).toContain("Bakım modu AÇIK.");
  });

  it("onay penceresinde vazgeçilirse bakım açılmaz; zaten açık bakımı güncellemek onay istemez", async () => {
    const { w } = await bakim();
    api.put.mockResolvedValue({});
    await acik(w).setValue(true);
    await w.find("form").trigger("submit");
    await flushPromises();
    [...document.body.querySelectorAll("button")].filter((b) => b.textContent.trim() === "Vazgeç").at(-1).click();
    await flushPromises();
    expect(api.put).not.toHaveBeenCalled();
    const acikZaten = await bakim({ version: 4, status: "published" });
    await acikZaten.w.find("form").trigger("submit");
    await flushPromises();
    expect(api.put).toHaveBeenCalledTimes(1);
  });

  it("kayıtlı sürümde sürüm numarası gider; kapatınca 'kapalı' bildirilir ve vitrin durumu yenilenir", async () => {
    const { w } = await bakim({ version: 4, status: "published" });
    await acik(w).setValue(false);
    api.put.mockResolvedValue({});
    await w.find("form").trigger("submit");
    await flushPromises();
    expect(api.put.mock.calls[0][1]).toMatchObject({ version: 4, status: "draft" });
    expect(toasts()).toContain("Bakım modu kapalı.");
    expect(api.get.mock.calls.map((c) => c[0])).toContain("/site-settings/maintenance");
  });

  it("eşzamanlı değişiklikte güncel durum yeniden yüklenir; başka hatada yüklenmez", async () => {
    const { w } = await bakim({ version: 4 });
    const say = () => api.get.mock.calls.filter((c) => c[0] === "/admin/site-settings/maintenance").length;
    const once = say();
    api.put.mockRejectedValueOnce(new Error("Mesaj çok uzun."));
    await w.find("form").trigger("submit");
    await flushPromises();
    expect(say()).toBe(once);
    api.put.mockRejectedValueOnce(Object.assign(new Error("Ayar siz düzenlerken değiştirildi."), { status: 409 }));
    await w.find("form").trigger("submit");
    await flushPromises();
    expect(say()).toBe(once + 1);
  });

  it("geçmiş sürümler AÇIK/kapalı olarak listelenir", async () => {
    const { w } = await bakim({ version: 3, revisions: [
      { version: 3, createdAt: "2026-11-01T10:00:00Z", status: "published" },
      { version: 2, createdAt: "2026-10-01T10:00:00Z", status: "draft" }
    ] });
    expect(w.text()).toContain("Sürüm 3");
    expect(w.text()).toContain("AÇIK");
    expect(w.text()).toContain("kapalı");
  });
});

describe("Yönetici yorumları: klavye erişimi", () => {
  it("yazar adı gerçek bir düğmedir: tıklamak yorumu seçer ve kartı işaretler", async () => {
    const { w } = await yorumlar();
    const yazar = w.find("ul li button");
    expect(yazar.text()).toBe("Ali");
    expect(yazar.attributes("aria-label")).toBe("Yorumu incele: Ali");
    expect(yazar.attributes("aria-current")).toBeUndefined();
    await yazar.trigger("click");
    expect(w.find("ul li button").attributes("aria-current")).toBe("true");
  });
});
