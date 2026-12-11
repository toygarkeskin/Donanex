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
import SiteSettingsView from "../src/views/admin/SiteSettingsView.vue";
import { ac, yanitla, temizle } from "./destek.js";

const YONETICI = { fullName: "Y", email: "y@x.test", roles: ["SYSTEM_ADMIN"], isSystemAdmin: true, stores: [] };
const toasts = () => useToastStore().items.map((i) => i.message);
const dugme = (w, ad) => w.findAll("button").find((b) => b.text() === ad);

const VERI = (ek) => ({
  tagline: "Kayıtlı slogan",
  contact: { phone: "0850", email: "a@b.test", hours: "09-18" },
  trust: [{ icon: "kargo", title: "Hızlı kargo", text: "" }],
  groups: [{ title: "Kurumsal", links: [{ label: "Hakkımızda", href: "/hakkimizda" }, { label: "KVKK", href: "/kvkk" }] }],
  social: [{ label: "Instagram", url: "https://instagram.com/x" }],
  ...ek
});
function sayfa({ version = 0, status = "draft", data = VERI(), revisions = [] } = {}) {
  yanitla(api, {
    "/admin/site-settings/footer": { setting: { version, status, data }, revisions },
    "/site-settings/footer": { data: VERI() }
  });
  return ac(SiteSettingsView, { kullanici: YONETICI });
}
const bagliantilar = (w) => w.findAll("input[aria-label^='Etiket ']").map((i) => i.element.value);

beforeEach(() => {
  vi.clearAllMocks();
  vi.spyOn(console, "warn").mockImplementation(() => {});
  window.scrollTo = () => {};
});
afterEach(() => {
  temizle();
  vi.restoreAllMocks();
});

describe("Yönetici: site ayarları (footer)", () => {
  it("kayıt yoksa varsayılan footer değerleri forma gelir (sürüm yazılmaz)", async () => {
    const { w } = await sayfa();
    expect(w.find("#ft-slogan").element.value).toContain("Çok satıcılı");
    expect(w.text()).not.toContain("· sürüm");
  });

  it("kayıt varsa kayıtlı veri ve sürüm gösterilir", async () => {
    const { w } = await sayfa({ version: 6, status: "published" });
    expect(w.find("#ft-slogan").element.value).toBe("Kayıtlı slogan");
    expect(w.find("#ft-durum").element.value).toBe("published");
    expect(w.text()).toContain("· sürüm 6");
  });

  it("ilk kayıtta sürüm gönderilmez; kayıt sonrası footer vitrin için yenilenir", async () => {
    const { w } = await sayfa();
    api.put.mockResolvedValue({});
    await w.find("form").trigger("submit");
    await flushPromises();
    const [yol, govde] = api.put.mock.calls[0];
    expect(yol).toBe("/admin/site-settings/footer");
    expect(govde.version).toBeUndefined();
    expect(Object.keys(govde.data).sort()).toEqual(["contact", "groups", "social", "tagline", "trust"]);
    expect(toasts()).toContain("Taslak kaydedildi.");
    expect(api.get.mock.calls.map((c) => c[0])).toContain("/site-settings/footer");
  });

  it("kayıtlı sürümde sürüm numarası ve yayın durumu gider", async () => {
    const { w } = await sayfa({ version: 6, status: "draft" });
    await w.find("#ft-durum").setValue("published");
    await w.find("#ft-slogan").setValue("Yeni slogan");
    api.put.mockResolvedValue({});
    await w.find("form").trigger("submit");
    await flushPromises();
    expect(api.put.mock.calls[0][1]).toMatchObject({ version: 6, status: "published" });
    expect(api.put.mock.calls[0][1].data.tagline).toBe("Yeni slogan");
    expect(toasts()).toContain("Footer yayında.");
  });

  it("eşzamanlı değişiklik hatasında güncel veri yeniden yüklenir; başka hatada yüklenmez", async () => {
    const { w } = await sayfa({ version: 6 });
    const sayac = () => api.get.mock.calls.filter((c) => c[0] === "/admin/site-settings/footer").length;
    api.put.mockRejectedValueOnce(new Error("Adres geçersiz."));
    const once = sayac();
    await w.find("form").trigger("submit");
    await flushPromises();
    expect(sayac()).toBe(once);
    api.put.mockRejectedValueOnce(Object.assign(new Error("Ayar siz düzenlerken değiştirildi."), { status: 409 }));
    await w.find("form").trigger("submit");
    await flushPromises();
    expect(sayac()).toBe(once + 1);
    expect(toasts()).toContain("Adres geçersiz.");
  });

  it("bağlantı sırası değiştirilebilir; sınırda işlem yapmaz", async () => {
    const { w } = await sayfa({ version: 1 });
    expect(bagliantilar(w)).toEqual(["Hakkımızda", "KVKK"]);
    const asagi = w.findAll("button[aria-label='Aşağı']");
    // düğme sırası: güven maddesi (0), bağlantılar (1, 2), sosyal hesap (3)
    await asagi[1].trigger("click");
    expect(bagliantilar(w)).toEqual(["KVKK", "Hakkımızda"]);
    await w.findAll("button[aria-label='Yukarı']")[1].trigger("click"); // ilk bağlantının yukarısı yok: sıra değişmez
    expect(bagliantilar(w)).toEqual(["KVKK", "Hakkımızda"]);
  });

  it("bir gruptaki son bağlantı silinemez", async () => {
    const { w } = await sayfa({ version: 1, data: VERI({ groups: [{ title: "G", links: [{ label: "Tek", href: "/" }] }] }) });
    const sil = w.findAll("button").filter((b) => b.text() === "Sil" && b.attributes("disabled") !== undefined);
    expect(sil.length).toBe(1);
  });

  it("üst sınırlar: güven maddesi 6, grup 6, sosyal hesap 8'de ekleme düğmesi kaybolur", async () => {
    const m = (n) => Array.from({ length: n }, (_, i) => ({ icon: "kargo", title: `M${i}`, text: "" }));
    const g = (n) => Array.from({ length: n }, (_, i) => ({ title: `G${i}`, links: [{ label: "x", href: "/" }] }));
    const s = (n) => Array.from({ length: n }, (_, i) => ({ label: `S${i}`, url: "https://x" }));
    const alti = await sayfa({ version: 1, data: VERI({ trust: m(6), groups: g(6), social: s(8) }) });
    for (const ad of ["Madde ekle", "Grup ekle", "Hesap ekle"]) expect(dugme(alti.w, ad)).toBeUndefined();
    const az = await sayfa({ version: 1, data: VERI({ trust: m(5), groups: g(5), social: s(7) }) });
    for (const ad of ["Madde ekle", "Grup ekle", "Hesap ekle"]) expect(dugme(az.w, ad)).toBeDefined();
  });

  it("ekleme düğmeleri varsayılan satırlar ekler", async () => {
    const { w } = await sayfa({ version: 1 });
    await dugme(w, "Hesap ekle").trigger("click");
    const adresler = w.findAll("input[aria-label^='Adres ']").map((i) => i.element.value);
    expect(adresler.at(-1)).toBe("https://");
    await dugme(w, "Grup ekle").trigger("click");
    expect(w.findAll("input[aria-label^='Grup başlığı']").length).toBe(2);
  });

  it("varsayılan değerler yüklenir (kaydetmeden yayına girmez); geçmiş sürüm forma yüklenir", async () => {
    const rev = [{ version: 2, status: "published", createdAt: "2026-10-01T10:00:00Z", data: VERI({ tagline: "Eski slogan" }) }];
    const { w } = await sayfa({ version: 3, revisions: rev });
    await dugme(w, "Forma yükle").trigger("click");
    expect(w.find("#ft-slogan").element.value).toBe("Eski slogan");
    expect(toasts()).toContain("Sürüm 2 forma yüklendi; kaydedince yeni sürüm olur.");
    await dugme(w, "Varsayılan değerleri yükle").trigger("click");
    expect(w.find("#ft-slogan").element.value).toContain("Çok satıcılı");
    expect(api.put).not.toHaveBeenCalled();
  });
});
