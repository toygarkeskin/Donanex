// @vitest-environment jsdom
import { describe, it, expect, beforeEach, afterEach, vi } from "vitest";
import { flushPromises, mount } from "@vue/test-utils";

vi.mock("../src/lib/api", async (orijinal) => {
  const gercek = await orijinal();
  const cagri = vi.fn();
  const api = Object.assign(cagri, { get: vi.fn(), post: vi.fn(), put: vi.fn(), patch: vi.fn(), delete: vi.fn() });
  return { ...gercek, api, refreshAccessToken: vi.fn(() => Promise.resolve(null)), oturumIziVar: () => false, setAccessToken: vi.fn() };
});

import { api } from "../src/lib/api";
import ShopLayout from "../src/layouts/ShopLayout.vue";
import FooterBolumu from "../src/components/FooterBolumu.vue";
import { footerAyari, menuAyari, bakimMesaji, varsayilanFooter, varsayilanMenu } from "../src/lib/footerAyari";
import { useCartStore } from "../src/stores/cart";
import { useAuthStore } from "../src/stores/auth";
import { ac, yanitla, temizle } from "./destek.js";

const UYE = { id: "u1", fullName: "Ada Yılmaz", email: "a@x.test", roles: ["CUSTOMER"], isSystemAdmin: false, stores: [] };
const SAHIP = { ...UYE, id: "u2", roles: ["STORE_OWNER"], stores: [{ id: "m1", slug: "ilk", name: "İlk" }] };
const YONETICI = { ...UYE, id: "u3", isSystemAdmin: true };

const kategori = (slug, productCount) => ({ id: slug, slug, name: slug.toUpperCase(), productCount });

beforeEach(() => {
  vi.clearAllMocks();
  vi.spyOn(console, "warn").mockImplementation(() => {});
  footerAyari.value = varsayilanFooter();
  menuAyari.value = varsayilanMenu();
  bakimMesaji.value = "";
});
afterEach(() => {
  temizle();
  vi.useRealTimers();
  vi.restoreAllMocks();
});

describe("Mağaza yerleşimi", () => {
  const yerlesim = ({ kullanici = null, sepet = 0, ek = {}, query = {} } = {}) => {
    yanitla(api, {
      "/categories": { items: [kategori("klavye", 4), kategori("bos", 0), ...Array.from({ length: 9 }, (_, i) => kategori(`k${i}`, 1))] },
      "/site-settings/maintenance": { data: null },
      "/site-settings/footer": { data: null },
      "/site-settings/header": { data: null },
      "/cart": { items: [], itemCount: sepet, packages: [] },
      "/me/favorites": { items: [] },
      "/me/notifications": { items: [], unread: 0 },
      ...ek
    });
    api.post.mockResolvedValue({});
    return ac(ShopLayout, { kullanici, query, stubs: { RouterView: true } });
  };
  const hesapDugmesi = (w) => w.find("button[aria-haspopup]").exists() ? w.find("button[aria-haspopup]") : w.findAll("button").find((b) => b.text().includes("Ada"));

  it("kategori şeridinde yalnızca ürünü olan kategoriler, en çok 8 tane ve kendi süzgecine bağlı olarak çıkar", async () => {
    const { w } = await yerlesim();
    const kategoriler = w.find("nav[aria-label='Kategoriler']").findAll("a").map((a) => a.text());
    expect(kategoriler).toHaveLength(8);
    expect(kategoriler[0]).toBe("KLAVYE");
    expect(kategoriler).not.toContain("BOS");
  });

  it("kategori isteği başarısız olsa da sayfa açılır", async () => {
    const { w } = await yerlesim({ ek: { "/categories": new Error("yok") } });
    expect(w.find("nav[aria-label='Kategoriler']").findAll("a")).toHaveLength(0);
    expect(w.find("nav[aria-label='Ana menü']").exists()).toBe(true);
  });

  it("bakım mesajı varsa üstte duyurulur; dakikada bir yeniden sorulur", async () => {
    vi.useFakeTimers({ toFake: ["setInterval", "clearInterval"] });
    const { w } = await yerlesim({ ek: { "/site-settings/maintenance": { data: { message: "Gece 02:00'de bakım var." } } } });
    expect(w.find("[role=status]").text()).toBe("Gece 02:00'de bakım var.");
    const once = api.get.mock.calls.filter(([y]) => y === "/site-settings/maintenance").length;
    vi.advanceTimersByTime(60000);
    await flushPromises();
    expect(api.get.mock.calls.filter(([y]) => y === "/site-settings/maintenance").length).toBe(once + 1);
    temizle();
    expect(vi.getTimerCount()).toBe(0);
  });

  it("ziyaretçiye 'Giriş yap' çıkar, hesap menüsü ve bildirim zili çıkmaz; alt gezinmede 'Giriş' vardır", async () => {
    const { w } = await yerlesim();
    expect(w.text()).toContain("Giriş yap");
    expect(w.find("button[aria-label^='Bildirimler']").exists()).toBe(false);
    const alt = w.find("nav[aria-label='Alt gezinme']").text();
    expect(alt).toContain("Giriş");
    expect(alt).not.toContain("Hesabım");
  });

  it("üyeye adının ilk kısmı, bildirim zili ve alt gezinmede 'Hesabım' çıkar; favoriler yüklenir", async () => {
    const { w } = await yerlesim({ kullanici: UYE });
    expect(hesapDugmesi(w).text()).toContain("Ada");
    expect(hesapDugmesi(w).text()).not.toContain("Yılmaz");
    expect(w.find("button[aria-label^='Bildirimler']").exists()).toBe(true);
    expect(w.find("nav[aria-label='Alt gezinme']").text()).toContain("Hesabım");
    expect(api.get).toHaveBeenCalledWith("/me/favorites");
  });

  it("hesap menüsü: mağazası olmayana 'Mağaza aç', olana 'Mağaza paneli'; yönetim bağlantısı yalnızca sistem yöneticisine", async () => {
    const a = await yerlesim({ kullanici: UYE });
    await hesapDugmesi(a.w).trigger("click");
    expect(a.w.text()).toContain("Mağaza aç");
    expect(a.w.text()).not.toContain("Mağaza Paneli");
    expect(a.w.text()).not.toContain("Yönetim Paneli");
    temizle();
    const b = await yerlesim({ kullanici: SAHIP });
    await hesapDugmesi(b.w).trigger("click");
    expect(b.w.text()).toContain("Mağaza Paneli");
    temizle();
    const c = await yerlesim({ kullanici: YONETICI });
    await hesapDugmesi(c.w).trigger("click");
    expect(c.w.text()).toContain("Yönetim Paneli");
  });

  it("hesap menüsü dışarı tıklayınca, Escape ile ve sayfa değişince kapanır", async () => {
    const { w, yonlendirici } = await yerlesim({ kullanici: UYE });
    const acikMi = () => w.text().includes("Siparişlerim");
    await hesapDugmesi(w).trigger("click");
    expect(acikMi()).toBe(true);
    document.body.click();
    await flushPromises();
    expect(acikMi()).toBe(false);
    await hesapDugmesi(w).trigger("click");
    document.dispatchEvent(new KeyboardEvent("keydown", { key: "a" }));
    await flushPromises();
    expect(acikMi()).toBe(true);
    document.dispatchEvent(new KeyboardEvent("keydown", { key: "Escape" }));
    await flushPromises();
    expect(acikMi()).toBe(false);
    await hesapDugmesi(w).trigger("click");
    yonlendirici.currentRoute.value.fullPath = "/urunler";
    await flushPromises();
    expect(acikMi()).toBe(false);
  });

  it("çıkış: oturum kapanır, sepet sıfırlanıp yeniden yüklenir ve ana sayfaya gidilir", async () => {
    const { w, yonlendirici, pinia } = await yerlesim({ kullanici: UYE, sepet: 3 });
    await hesapDugmesi(w).trigger("click");
    const sepetOnce = api.get.mock.calls.filter(([y]) => y === "/cart").length;
    await w.findAll("button").find((b) => b.text().includes("Çıkış")).trigger("click");
    await flushPromises();
    expect(api.post).toHaveBeenCalledWith("/auth/sign-out", {});
    expect(useAuthStore(pinia).isSignedIn).toBe(false);
    expect(api.get.mock.calls.filter(([y]) => y === "/cart").length).toBe(sepetOnce + 1);
    expect(yonlendirici.push).toHaveBeenCalledWith({ name: "home" });
  });

  it("sepet rozeti: üst düğmede 99'dan fazlası '99+', alt gezinmede 9'dan fazlası '9+'; boş sepette alt rozet çıkmaz", async () => {
    const a = await yerlesim({ sepet: 150 });
    expect(a.w.text()).toContain("99+");
    expect(a.w.find("nav[aria-label='Alt gezinme']").text()).toContain("9+");
    temizle();
    const b = await yerlesim({ sepet: 0 });
    expect(b.w.find("nav[aria-label='Alt gezinme']").text()).not.toMatch(/\d/);
  });

  it("sepet zaten yüklüyse yeniden istenmez", async () => {
    yanitla(api, { "/categories": { items: [] }, "/site-settings/maintenance": { data: null }, "/cart": { items: [], itemCount: 1 } });
    await ac(ShopLayout, {
      stubs: { RouterView: true },
      once: (pinia) => {
        const cart = useCartStore(pinia);
        cart.loaded = true;
      }
    });
    expect(api.get).not.toHaveBeenCalledWith("/cart");
  });

  it("arama gönderilince ürünler sayfasına arama terimiyle gidilir; boş aramada süzgeçsiz gidilir", async () => {
    const { w, yonlendirici } = await yerlesim();
    const kutu = w.find("#site-arama");
    kutu.element.value = "  klavye  ";
    await kutu.trigger("input");
    await kutu.element.closest("form").dispatchEvent(new Event("submit", { cancelable: true }));
    expect(yonlendirici.push).toHaveBeenCalledWith({ name: "products", query: { ara: "klavye" } });
    kutu.element.value = "   ";
    await kutu.trigger("input");
    kutu.element.closest("form").dispatchEvent(new Event("submit", { cancelable: true }));
    expect(yonlendirici.push).toHaveBeenLastCalledWith({ name: "products", query: {} });
  });

  it("adresteki arama terimi kutuya gelir ve adres değişince güncellenir", async () => {
    const { w, yonlendirici } = await yerlesim({ query: { ara: "fare" } });
    expect(w.find("#site-arama").element.value).toBe("fare");
    yonlendirici.currentRoute.value.query = { ara: "monitör" };
    await flushPromises();
    expect(w.find("#site-arama").element.value).toBe("monitör");
  });

  it("mobil menü düğmesi menüyü açar; Escape ve sayfa değişimi kapatır", async () => {
    const { w, yonlendirici } = await yerlesim();
    await w.find("button[aria-label='Menü']").trigger("click");
    expect(w.find("[aria-label='Mobil menü']").exists()).toBe(true);
    document.dispatchEvent(new KeyboardEvent("keydown", { key: "Escape" }));
    await flushPromises();
    expect(w.find("[aria-label='Mobil menü']").exists()).toBe(false);
    await w.find("button[aria-label='Menü']").trigger("click");
    yonlendirici.currentRoute.value.fullPath = "/sepet";
    await flushPromises();
    expect(w.find("[aria-label='Mobil menü']").exists()).toBe(false);
  });

  it("'İçeriğe atla' bağlantısı ana içeriğe odaklanır", async () => {
    const { w } = await yerlesim();
    const icerik = document.getElementById("icerik");
    expect(icerik).not.toBeNull();
    await w.find("a[href='#icerik']").trigger("click");
    expect(document.activeElement).toBe(icerik);
  });

  it("menü panelden geliyorsa onun bağlantıları gösterilir", async () => {
    menuAyari.value = { links: [{ label: "Kampanyalar", href: "/kampanya", icon: "etiket" }] };
    const { w } = await yerlesim();
    expect(w.find("nav[aria-label='Ana menü']").text()).toContain("Kampanyalar");
    expect(w.find("nav[aria-label='Ana menü']").text()).not.toContain("Sipariş Takibi");
  });

  it("alt bilgi: dış (https) bağlantı yeni sekmede noopener noreferrer ile, iç bağlantı uygulama içinde açılır; sosyal bağlantılar da güvenli açılır", async () => {
    footerAyari.value = {
      ...varsayilanFooter(),
      contact: { phone: "0850 000 00 00", email: "destek@donanex.test", hours: "Hafta içi 09-18" },
      groups: [{ title: "Bağlantılar", links: [{ label: "Blog", href: "https://blog.donanex.test" }, { label: "SSS", href: "/sss" }] }],
      social: [{ label: "Instagram", url: "https://instagram.test/donanex" }]
    };
    const { w } = await yerlesim();
    const blog = w.find("a[href='https://blog.donanex.test']");
    expect(blog.attributes("target")).toBe("_blank");
    expect(blog.attributes("rel")).toBe("noopener noreferrer");
    expect(w.find("a[href='/sss']").exists()).toBe(false);
    expect(w.text()).toContain("SSS");
    const sosyal = w.find("a[href='https://instagram.test/donanex']");
    expect(sosyal.attributes("rel")).toBe("noopener noreferrer");
    expect(w.text()).toContain("0850 000 00 00");
    expect(w.text()).toContain("Hafta içi 09-18");
  });

  it("http (şifresiz) dış bağlantı dış bağlantı sayılmaz, yeni sekmede açılmaz", async () => {
    footerAyari.value = { ...varsayilanFooter(), groups: [{ title: "G", links: [{ label: "Eski", href: "http://eski.test" }] }] };
    const { w } = await yerlesim();
    expect(w.find("a[target='_blank'][href='http://eski.test']").exists()).toBe(false);
  });

  it("iletişim bilgisi yoksa iletişim satırları çıkmaz; proje uyarısı her zaman alt bilgide durur", async () => {
    footerAyari.value = { ...varsayilanFooter(), contact: { phone: "", email: "", hours: "" } };
    const { w } = await yerlesim();
    expect(w.find("footer dl").exists()).toBe(false);
    expect(w.find("footer").text()).toContain("okul/portföy projesidir");
  });

  it("bileşen kalkınca belge dinleyicileri kaldırılır", async () => {
    await yerlesim();
    const kaldir = vi.spyOn(document, "removeEventListener");
    temizle();
    const olaylar = kaldir.mock.calls.map(([o]) => o);
    expect(olaylar).toEqual(expect.arrayContaining(["click", "keydown"]));
  });
});

describe("Alt bilgi ve menü ayarları", () => {
  const taze = async () => {
    vi.resetModules();
    const { api: tazeApi } = await import("../src/lib/api");
    const modul = await import("../src/lib/footerAyari");
    return { api: tazeApi, ...modul };
  };

  it("geçerli alt bilgi ayarı varsayılanın yerine geçer; yalnızca bir kez istenir, 'zorla' ile yeniden istenir", async () => {
    const m = await taze();
    const veri = { ...m.varsayilanFooter(), tagline: "Panelden gelen" };
    m.api.get.mockResolvedValue({ data: veri });
    await m.footerYukle();
    await m.footerYukle();
    expect(m.api.get).toHaveBeenCalledTimes(1);
    expect(m.footerAyari.value.tagline).toBe("Panelden gelen");
    await m.footerYukle(true);
    expect(m.api.get).toHaveBeenCalledTimes(2);
  });

  it("bozuk alt bilgi ayarı (grup listesi ya da iletişim yok) ve istek hatası varsayılanı bozmaz", async () => {
    const m = await taze();
    m.api.get.mockResolvedValueOnce({ data: { groups: "x", contact: {} } });
    await m.footerYukle();
    expect(m.footerAyari.value.tagline).toBe(m.varsayilanFooter().tagline);
    m.api.get.mockResolvedValueOnce({ data: { groups: [] } });
    await m.footerYukle(true);
    expect(m.footerAyari.value.groups.length).toBeGreaterThan(0);
    m.api.get.mockRejectedValueOnce(new Error("yok"));
    await m.footerYukle(true);
    expect(m.footerAyari.value.groups.length).toBeGreaterThan(0);
  });

  it("varsayılan alt bilgideki bilgi sayfası bağlantıları gerçek rotalara gider", async () => {
    const m = await taze();
    const yasal = m.varsayilanFooter().groups.find((g) => g.title === "Yasal").links;
    expect(yasal.map((l) => l.href)).toEqual(["/kvkk", "/gizlilik", "/cerez-politikasi", "/mesafeli-satis", "/iptal-iade"]);
  });

  it("menü ayarı yalnızca bağlantı listesi doluysa kullanılır", async () => {
    const m = await taze();
    m.api.get.mockResolvedValueOnce({ data: { links: [] } });
    await m.menuYukle();
    expect(m.menuAyari.value.links.map((l) => l.label)).toEqual(["Ürünler", "Mağazalar", "Sipariş Takibi"]);
    m.api.get.mockResolvedValueOnce({ data: { links: [{ label: "Fırsatlar", href: "/firsat", icon: "etiket" }] } });
    await m.menuYukle(true);
    expect(m.menuAyari.value.links.map((l) => l.label)).toEqual(["Fırsatlar"]);
  });

  it("bakım mesajı yalnızca metinse alınır; hata ya da başka türde boş olur", async () => {
    const m = await taze();
    m.api.get.mockResolvedValueOnce({ data: { message: "Bakım" } });
    await m.bakimYukle();
    expect(m.bakimMesaji.value).toBe("Bakım");
    m.api.get.mockResolvedValueOnce({ data: { message: 42 } });
    await m.bakimYukle();
    expect(m.bakimMesaji.value).toBe("");
    m.api.get.mockResolvedValueOnce({ data: { message: "Yine" } });
    await m.bakimYukle();
    m.api.get.mockRejectedValueOnce(new Error("yok"));
    await m.bakimYukle();
    expect(m.bakimMesaji.value).toBe("");
  });
});

describe("Alt bilgi bölümü", () => {
  it("başlığa tıklayınca (telefonda) açılır ve kapanır; aria-expanded izler", async () => {
    const w = mount(FooterBolumu, { props: { baslik: "Destek" }, slots: { default: "<a>SSS</a>" } });
    const dugme = w.find("button");
    expect(dugme.text()).toContain("Destek");
    expect(dugme.attributes("aria-expanded")).toBe("false");
    expect(w.find("div.pb-3").classes()).toContain("hidden");
    await dugme.trigger("click");
    expect(dugme.attributes("aria-expanded")).toBe("true");
    expect(w.find("div.pb-3").classes()).toContain("block");
    await dugme.trigger("click");
    expect(w.find("div.pb-3").classes()).toContain("hidden");
    w.unmount();
  });
});
