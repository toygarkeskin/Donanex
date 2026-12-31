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
import PanelLayout from "../src/layouts/PanelLayout.vue";
import PlainLayout from "../src/layouts/PlainLayout.vue";
import AccountLayout from "../src/views/account/AccountLayout.vue";
import AcilisEkrani from "../src/components/AcilisEkrani.vue";
import BrandLogo from "../src/components/BrandLogo.vue";
import StoresView from "../src/views/shop/StoresView.vue";
import { useAuthStore } from "../src/stores/auth";
import { router } from "../src/router/index.js";
import { ac, yanitla, temizle } from "./destek.js";

// Bağlantının hedefini okunur kılan sap: { name, params } data-to özniteliğine yazılır.
const LINK = { props: ["to"], template: `<a :data-to="JSON.stringify(to)"><slot /></a>` };
const hedef = (a) => JSON.parse(a.attributes("data-to"));
const STUBS = { RouterLink: LINK, RouterView: true, PanelArama: true, BildirimZili: true, GeriTusu: true, ThemeToggle: true };

const MAGAZALAR = [
  { id: "m1", slug: "ilk", name: "İlk Mağaza" },
  { id: "m2", slug: "ikinci", name: "İkinci Mağaza" },
  { id: "m3", slug: "ucuncu", name: "Üçüncü Mağaza" }
];
const SAHIP = { id: "u1", fullName: "ilkay şahin demir", email: "a@x.test", roles: ["STORE_OWNER"], isSystemAdmin: false, stores: MAGAZALAR };
const YONETICI = { ...SAHIP, id: "u2", fullName: "Ada Yılmaz", isSystemAdmin: true };
const YALNIZ_YONETICI = { ...YONETICI, stores: [] };

beforeEach(() => {
  vi.clearAllMocks();
  vi.spyOn(console, "warn").mockImplementation(() => {});
  localStorage.clear();
});
afterEach(() => {
  temizle();
  vi.useRealTimers();
  vi.restoreAllMocks();
});

describe("Panel yerleşimi", () => {
  const panel = async ({ kullanici = SAHIP, storeSlug = "ikinci", yol = null, ozet = { pendingStores: 3, openTickets: 150 } } = {}) => {
    yanitla(api, { "/admin/dashboard": ozet instanceof Error ? ozet : ozet });
    api.post.mockResolvedValue({});
    const sonuc = await ac(PanelLayout, { kullanici, params: storeSlug ? { storeSlug } : {}, stubs: STUBS });
    sonuc.rota = sonuc.yonlendirici.currentRoute.value;
    if (yol) {
      sonuc.rota.path = yol;
      sonuc.rota.fullPath = yol;
      await flushPromises();
    }
    return sonuc;
  };
  const menu = (w) => w.find("nav[aria-label='Panel menüsü']");
  const menuBaglantisi = (w, metin) => menu(w).findAll("a").find((a) => a.text().replace(/\s+/g, " ").trim().startsWith(metin));
  const hesapDugmesi = (w) => w.find("button[aria-label='Hesap menüsü']");

  it("mağaza panelinde başlık adresteki mağazanın adıdır; bağlantılar o mağazaya gider ve gruplanır", async () => {
    const { w } = await panel();
    expect(w.text()).toContain("İkinci Mağaza");
    expect(hedef(menuBaglantisi(w, "Siparişler"))).toEqual({ name: "store-orders", params: { storeSlug: "ikinci" } });
    const gruplar = menu(w).findAll("p").map((p) => p.text());
    expect(gruplar.slice(0, 6)).toEqual(["Genel", "Satış", "Katalog ve stok", "Müşteri", "Mağaza", "Hesabım"]);
    expect(hedef(menuBaglantisi(w, "Güvenlik"))).toEqual({ name: "store-account-security", params: { storeSlug: "ikinci" } });
  });

  it("adreste mağaza yoksa kullanıcının ilk mağazası kullanılır", async () => {
    const { w } = await panel({ storeSlug: null });
    expect(hedef(menuBaglantisi(w, "Ürünler"))).toEqual({ name: "store-products", params: { storeSlug: "ilk" } });
  });

  it("'Diğer mağazalarım' bulunulan mağaza dışındakileri listeler", async () => {
    const { w } = await panel();
    const diger = menu(w).findAll("a").filter((a) => hedef(a).name === "store-dashboard" && a.text().includes("Mağaza"));
    expect(diger.map((a) => a.text())).toEqual(["İlk Mağaza", "Üçüncü Mağaza"]);
    expect(hedef(diger[0])).toEqual({ name: "store-dashboard", params: { storeSlug: "ilk" } });
  });

  it("tek mağazası olana 'Diğer mağazalarım' çıkmaz", async () => {
    const { w } = await panel({ kullanici: { ...SAHIP, stores: [MAGAZALAR[0]] }, storeSlug: "ilk" });
    expect(w.text()).not.toContain("Diğer mağazalarım");
  });

  it("mağaza panelinde yönetim özeti istenmez; bildirim kutusu mağazanınkidir", async () => {
    const { w } = await panel();
    expect(api.get).not.toHaveBeenCalledWith("/admin/dashboard");
    expect(w.findComponent({ name: "BildirimZili" }).props("kutu")).toBe("store:m2");
  });

  it("yönetim panelinde bekleyen mağaza ve açık destek sayıları rozet olur, 99'dan fazlası '99+'", async () => {
    const { w } = await panel({ kullanici: YONETICI, storeSlug: null, yol: "/yonetim" });
    expect(api.get).toHaveBeenCalledWith("/admin/dashboard");
    expect(w.text()).toContain("Yönetim Paneli");
    expect(menuBaglantisi(w, "Mağazalar").text()).toMatch(/Mağazalar\s*3/);
    expect(menuBaglantisi(w, "Destek").text()).toMatch(/Destek\s*99\+/);
    expect(w.findComponent({ name: "BildirimZili" }).props("kutu")).toBe("admin");
    expect(hedef(menuBaglantisi(w, "Hesap güvenliği"))).toEqual({ name: "admin-account-security" });
  });

  it("içerik editörü menüde yalnız içerik sayfalarını görür; yönetici özeti ve bildirimi istenmez", async () => {
    const { w, rota, yonlendirici } = await panel({ kullanici: { ...SAHIP, roles: ["CONTENT_EDITOR"], stores: [] }, storeSlug: null });
    yonlendirici.resolve.mockImplementation((hedefRota) => router.resolve(hedefRota)); // menü gerçek rota işaretlerine bakar
    rota.path = rota.fullPath = "/yonetim/bannerlar";
    await flushPromises();
    const adlar = menu(w).findAll("a").map((a) => hedef(a).name);
    expect(adlar).toEqual([
      "admin-brands", "admin-media", "admin-pages", "admin-banners", "admin-header-menu", "admin-site-settings",
      "admin-account-settings", "admin-account-security"
    ]);
    expect(api.get).not.toHaveBeenCalledWith("/admin/dashboard");
    expect(w.findComponent({ name: "BildirimZili" }).exists()).toBe(false);
    expect(w.text()).toContain("İçerik editörü");
  });

  it("yönetim özeti alınamazsa rozet çıkmaz, menü yine çalışır", async () => {
    const { w } = await panel({ kullanici: YONETICI, storeSlug: null, yol: "/yonetim", ozet: new Error("yok") });
    expect(menuBaglantisi(w, "Mağazalar").text().trim()).toBe("Mağazalar");
  });

  it("sistem yöneticisine mağaza panelinde 'Yönetim paneline geç', yönetimde mağazası varsa 'Mağaza paneline geç' çıkar", async () => {
    const a = await panel({ kullanici: YONETICI });
    expect(a.w.text()).toContain("Yönetim paneline geç");
    expect(a.w.text()).not.toContain("Mağaza paneline geç");
    temizle();
    const b = await panel({ kullanici: YONETICI, storeSlug: null, yol: "/yonetim" });
    expect(b.w.text()).toContain("Mağaza paneline geç");
    expect(b.w.text()).not.toContain("Yönetim paneline geç");
    temizle();
    const c = await panel({ kullanici: YALNIZ_YONETICI, storeSlug: null, yol: "/yonetim" });
    expect(c.w.text()).not.toContain("Mağaza paneline geç");
    temizle();
    const d = await panel();
    expect(d.w.text()).not.toContain("Yönetim paneline geç");
  });

  it("etkin bağlantı işaretlenir: genel bakış yalnızca tam adreste, diğerleri alt sayfalarda da", async () => {
    const { w, yonlendirici, rota } = await panel();
    const yollar = { "store-dashboard": "/panel/ikinci", "store-orders": "/panel/ikinci/siparisler" };
    yonlendirici.resolve.mockImplementation(({ name }) => ({ path: yollar[name] ?? `/panel/ikinci/${name}` }));
    const etkin = () => menu(w).findAll("a").filter((a) => a.classes().includes("bg-brand-50")).map((a) => a.text().trim());
    rota.path = "/panel/ikinci/siparisler/D-7";
    rota.fullPath = rota.path;
    await flushPromises();
    expect(etkin()).toEqual(["Siparişler"]);
    rota.path = "/panel/ikinci";
    rota.fullPath = rota.path;
    await flushPromises();
    expect(etkin()).toEqual(["Genel bakış"]);
    rota.path = "/panel/ikinci/siparislerim";
    rota.fullPath = rota.path;
    await flushPromises();
    expect(etkin()).toEqual([]);
  });

  it("menüyü daraltma tercihi kaydedilir ve sonraki açılışta hatırlanır", async () => {
    const a = await panel();
    const dugme = () => a.w.findAll("button").find((b) => b.text().includes("Menüyü daralt"));
    expect(dugme().attributes("aria-pressed")).toBe("false");
    await dugme().trigger("click");
    expect(dugme().attributes("aria-pressed")).toBe("true");
    expect(dugme().attributes("title")).toBe("Menüyü genişlet");
    expect(localStorage.getItem("panel.menu.dar")).toBe("1");
    await dugme().trigger("click");
    await flushPromises();
    expect(localStorage.getItem("panel.menu.dar")).toBe("0");
    await dugme().trigger("click");
    await flushPromises();
    temizle();
    const b = await panel();
    expect(b.w.findAll("button").find((x) => x.text().includes("Menüyü daralt")).attributes("aria-pressed")).toBe("true");
  });

  it("hesap düğmesinde Türkçe baş harfler; menüde mağaza hesap ayarları; dışarı tıklama ve Escape kapatır, başka tuş kapatmaz", async () => {
    const { w } = await panel();
    expect(hesapDugmesi(w).find("span[aria-hidden]").text()).toBe("İŞ");
    await hesapDugmesi(w).trigger("click");
    expect(hesapDugmesi(w).attributes("aria-expanded")).toBe("true");
    const ayar = w.findAll("a").find((a) => a.text() === "Hesap ayarları");
    expect(hedef(ayar)).toEqual({ name: "store-account-settings", params: { storeSlug: "ikinci" } });
    document.body.click();
    await flushPromises();
    expect(hesapDugmesi(w).attributes("aria-expanded")).toBe("false");
    await hesapDugmesi(w).trigger("click");
    document.dispatchEvent(new KeyboardEvent("keydown", { key: "a" }));
    await flushPromises();
    expect(hesapDugmesi(w).attributes("aria-expanded")).toBe("true");
    document.dispatchEvent(new KeyboardEvent("keydown", { key: "Escape" }));
    await flushPromises();
    expect(hesapDugmesi(w).attributes("aria-expanded")).toBe("false");
  });

  it("mobil kenar menüsü açılır; menüden bağlantıya basınca ve sayfa değişince kapanır", async () => {
    const { w, rota } = await panel();
    const zemin = () => w.find("div.fixed.inset-0");
    await w.find("button[aria-label='Menü']").trigger("click");
    expect(zemin().exists()).toBe(true);
    await menuBaglantisi(w, "Ürünler").trigger("click");
    expect(zemin().exists()).toBe(false);
    await w.find("button[aria-label='Menü']").trigger("click");
    rota.fullPath = "/panel/ikinci/urunler";
    await flushPromises();
    expect(zemin().exists()).toBe(false);
    await w.find("button[aria-label='Menü']").trigger("click");
    document.dispatchEvent(new KeyboardEvent("keydown", { key: "Escape" }));
    await flushPromises();
    expect(zemin().exists()).toBe(false);
  });

  it("'+ Yeni ürün' kısayolu ürün ve genel bakış sayfalarında gizlenir, diğer mağaza sayfalarında çıkar", async () => {
    const { w, rota } = await panel();
    const yeni = () => w.findAll("a").find((a) => a.text().includes("+ Yeni ürün"));
    rota.name = "store-orders";
    await flushPromises();
    expect(hedef(yeni())).toEqual({ name: "store-product-new", params: { storeSlug: "ikinci" } });
    for (const ad of ["store-dashboard", "store-products", "store-product-new"]) {
      rota.name = ad;
      await flushPromises();
      expect(yeni()).toBeUndefined();
    }
  });

  it("panel araması menüdeki ve hesap bölümündeki bağlantıları alır", async () => {
    const { w } = await panel();
    const ogeler = w.findComponent({ name: "PanelArama" }).props("ogeler");
    expect(ogeler).toHaveLength(18);
    expect(ogeler.at(-1)).toEqual({
      label: "Güvenlik",
      grup: "Hesabım",
      icon: "kalkan",
      to: { name: "store-account-security", params: { storeSlug: "ikinci" } }
    });
  });

  it("mağazası seçilmemiş ve mağazası olmayan kullanıcıda hesap bölümü çıkmaz; hesap ayarları genel ayarlara gider", async () => {
    const { w } = await panel({ kullanici: { ...SAHIP, stores: [] }, storeSlug: null });
    expect(menu(w).text()).not.toContain("Hesabım");
    await hesapDugmesi(w).trigger("click");
    expect(hedef(w.findAll("a").find((a) => a.text() === "Hesap ayarları"))).toEqual({ name: "account-settings" });
  });

  it("çıkış oturumu kapatır ve ana sayfaya götürür", async () => {
    const { w, yonlendirici, pinia } = await panel();
    await hesapDugmesi(w).trigger("click");
    await w.findAll("button").find((b) => b.text().includes("Çıkış yap")).trigger("click");
    await flushPromises();
    expect(api.post).toHaveBeenCalledWith("/auth/sign-out", {});
    expect(useAuthStore(pinia).isSignedIn).toBe(false);
    expect(yonlendirici.push).toHaveBeenCalledWith({ name: "home" });
  });

  it("bileşen kalkınca belge dinleyicileri kaldırılır", async () => {
    await panel();
    const kaldir = vi.spyOn(document, "removeEventListener");
    temizle();
    expect(kaldir.mock.calls.map(([o]) => o)).toEqual(expect.arrayContaining(["click", "keydown"]));
  });
});

describe("Hesabım yerleşimi", () => {
  const hesap = (kullanici) => ac(AccountLayout, { kullanici, stubs: { RouterLink: LINK, RouterView: true } });

  it("adın baş harfi ve tam ad gösterilir; tüm hesap bağlantıları sırayla çıkar", async () => {
    const { w } = await hesap({ ...SAHIP, fullName: "ilkay şahin", stores: [] });
    expect(w.text()).toContain("İ");
    expect(w.text()).toContain("ilkay şahin");
    const adlar = w.find("nav[aria-label='Hesap menüsü']").findAll("a").map((a) => hedef(a).name);
    expect(adlar).toEqual([
      "account-orders",
      "account-favorites",
      "account-loyalty",
      "account-addresses",
      "account-tickets",
      "account-settings",
      "account-security",
      "account-store-application"
    ]);
  });

  it("mağazası olana 'Mağaza Aç' yerine 'Mağaza Paneli' çıkar", async () => {
    const { w } = await hesap(SAHIP);
    expect(w.text()).toContain("Mağaza Paneli");
    expect(w.text()).not.toContain("Mağaza Aç");
  });
});

describe("Sade yerleşim, açılış ekranı ve logo", () => {
  it("sade yerleşim logoyu ana sayfaya bağlar ve demo uyarısını gösterir", async () => {
    const { w } = await ac(PlainLayout, { stubs: { RouterLink: LINK, RouterView: true } });
    const logo = w.find("a[aria-label='Donanex ana sayfa']");
    expect(hedef(logo)).toEqual({ name: "home" });
    expect(w.text()).toContain("tek sepet, tek ödeme");
    expect(w.text()).toContain("demo ortamı");
  });

  it("açılış ekranı ekran okuyucuya durum olarak duyurulur", () => {
    const w = mount(AcilisEkrani);
    const durum = w.find("[role=status]");
    expect(durum.attributes("aria-live")).toBe("polite");
    expect(durum.text()).toContain("Oturum açılıyor…");
    expect(w.find("svg").attributes("width")).toBe("44");
    w.unmount();
  });

  it("logo erişilebilir adlıdır; boyutu ayarlanır, yazı istenirse gizlenir", () => {
    const a = mount(BrandLogo);
    expect(a.find("svg").attributes("aria-label")).toBe("Donanex");
    expect(a.find("svg").attributes("width")).toBe("32");
    expect(a.text()).toBe("Donanex");
    const b = mount(BrandLogo, { props: { withText: false, size: 20 } });
    expect(b.find("svg").attributes("height")).toBe("20");
    expect(b.text()).toBe("");
    a.unmount();
    b.unmount();
  });
});

describe("Mağazalar sayfası", () => {
  const MAGAZA = (id, ek = {}) => ({ id, slug: `s-${id}`, name: `Mağaza ${id}`, description: "Açıklama", productCount: 12, logoUrl: null, ...ek });
  const sayfa = (yanit) => {
    api.get.mockImplementation(typeof yanit === "function" ? yanit : () => Promise.resolve(yanit));
    return ac(StoresView, { stubs: { RouterLink: LINK } });
  };

  it("mağazalar kart olarak listelenir; logo varsa adıyla gösterilir, mağaza sayfasına bağlanır", async () => {
    const { w } = await sayfa({ items: [MAGAZA("a", { logoUrl: "/l.png" }), MAGAZA("b")] });
    expect(api.get).toHaveBeenCalledWith("/storefront/stores");
    const kartlar = w.findAll("a");
    expect(kartlar).toHaveLength(2);
    expect(hedef(kartlar[0])).toEqual({ name: "store", params: { slug: "s-a" } });
    expect(kartlar[0].find("img").attributes("alt")).toBe("Mağaza a");
    expect(kartlar[1].find("img").exists()).toBe(false);
    expect(kartlar[0].text()).toContain("12 ürün");
  });

  it("mağaza yoksa boş durum gösterilir", async () => {
    const { w } = await sayfa({ items: [] });
    expect(w.text()).toContain("Mağaza bulunamadı");
  });

  it("arama 350 ms bekleyip tek istek atar", async () => {
    const { w } = await sayfa({ items: [] });
    vi.useFakeTimers();
    const kutu = w.find("#store-search");
    await kutu.setValue("t");
    await kutu.setValue("tek");
    vi.advanceTimersByTime(349);
    expect(api.get).toHaveBeenCalledTimes(1);
    await vi.advanceTimersByTimeAsync(1);
    expect(api.get).toHaveBeenCalledTimes(2);
    expect(api.get).toHaveBeenLastCalledWith("/storefront/stores?q=tek");
  });

  it("tek sayfaya sığan listede sayfalama çıkmaz", async () => {
    const { w } = await sayfa({ items: [MAGAZA("a")], total: 1, page: 1, pages: 1 });
    expect(w.find("nav[aria-label=Sayfalama]").exists()).toBe(false);
  });

  it("sonraki sayfadaki mağazalara geçilir; yeni arama ilk sayfadan başlar", async () => {
    const { w } = await sayfa((yol) =>
      Promise.resolve({ items: [MAGAZA(yol.includes("page=2") ? "son" : "ilk")], total: 51, page: yol.includes("page=2") ? 2 : 1, pages: 2 })
    );
    expect(w.text()).toContain("51 mağaza · sayfa 1 / 2");
    await w.findAll("button").find((b) => b.text().startsWith("Sonraki")).trigger("click");
    await flushPromises();
    expect(api.get).toHaveBeenLastCalledWith("/storefront/stores?page=2");
    expect(w.text()).toContain("Mağaza son");

    vi.useFakeTimers();
    await w.find("#store-search").setValue("tek");
    await vi.advanceTimersByTimeAsync(350);
    expect(api.get).toHaveBeenCalledTimes(3);
    expect(api.get).toHaveBeenLastCalledWith("/storefront/stores?q=tek");
  });
});
