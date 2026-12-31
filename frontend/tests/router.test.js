// @vitest-environment jsdom
import { describe, it, expect, beforeEach, beforeAll } from "vitest";
import { createPinia, setActivePinia } from "pinia";

import { router } from "../src/router/index.js";
import { useAuthStore } from "../src/stores/auth.js";

/*
 * Görünümler tembel yüklenir; gerçek ekranları (API, grafik, harita...) yüklemek
 * bu testin konusu değil. Bütün rota kayıtlarındaki bileşenler boş bir
 * bileşenle değiştirilir, böylece yalnızca rota tablosu ve korumalar sınanır.
 */
const BOS = { render: () => null };
beforeAll(() => {
  for (const kayit of router.getRoutes()) {
    for (const ad of Object.keys(kayit.components ?? {})) kayit.components[ad] = BOS;
  }
});

window.scrollTo = () => {}; // jsdom uygulamıyor; gezinme sonrası kaydırma sessizce yutulur

let auth;
const MAGAZA = { id: "671907fe-aaaa-bbbb-cccc-000000000001", slug: "teknoloji-evi" };

function kullanici(ekle = {}) {
  auth.user = { fullName: "Test", roles: ["CUSTOMER"], stores: [], isSystemAdmin: false, ...ekle };
}

beforeEach(async () => {
  setActivePinia(createPinia());
  auth = useAuthStore();
  auth.ready = true; // sessiz giriş (ağ) denenmesin
  auth.user = null;
  await router.push("/");
  await router.isReady();
});

describe("rota tablosu", () => {
  const kayitlar = () => router.getRoutes();

  it("rota adları tekil", () => {
    const adlar = kayitlar().map((k) => k.name).filter(Boolean);
    expect(new Set(adlar).size).toBe(adlar.length);
  });

  it("yönlendirmelerin hedefi var olan bir rotadır", () => {
    for (const k of kayitlar()) {
      const hedef = typeof k.redirect === "object" ? k.redirect : null;
      if (hedef?.name) expect(router.hasRoute(hedef.name), `${String(k.name)} -> ${hedef.name}`).toBe(true);
    }
  });

  it("bilinen adresler beklenen rotaya eşleşir", () => {
    const beklenen = {
      "/": "home",
      "/urunler": "products",
      "/urunler/mağaza/ürün": "product",
      "/sepet": "cart",
      "/giris": "sign-in",
      "/hesabim/siparisler": "account-orders",
      "/magaza/teknoloji-evi/urunler": "store-products",
      "/sayfa/kampanya-1": "info-custom"
    };
    for (const [yol, ad] of Object.entries(beklenen)) {
      expect(router.resolve(yol).name, yol).toBe(ad);
    }
  });

  it("tanımsız adres hiçbir rotaya eşleşmez ya da bulunamadı sayfasına düşer", () => {
    const sonuc = router.resolve("/yok-boyle-bir-sayfa");
    expect(sonuc.name === undefined || sonuc.name === "not-found").toBe(true);
  });

  it("geçersiz sayfa anahtarı (büyük harf, boşluk) özel sayfa kalıbına uymaz", () => {
    expect(router.resolve("/sayfa/Kampanya 1").name).not.toBe("info-custom");
  });

  it("hesap, mağaza ve yönetim alanları giriş ister", () => {
    for (const yol of ["/hesabim/siparisler", "/magaza/teknoloji-evi", "/yonetim", "/eslestir"]) {
      const eslesen = router.resolve(yol).matched;
      expect(eslesen.some((k) => k.meta?.requiresAuth), yol).toBe(true);
    }
  });

  it("vitrin sayfaları giriş istemez", () => {
    for (const yol of ["/", "/urunler", "/sepet", "/magazalar", "/destek", "/giris"]) {
      expect(router.resolve(yol).matched.some((k) => k.meta?.requiresAuth), yol).toBe(false);
    }
  });
});

describe("gezinme korumaları", () => {
  it("misafir hesap sayfasında girişe gider ve dönüş adresi korunur", async () => {
    await router.push("/hesabim/siparisler?sayfa=2");
    expect(router.currentRoute.value.name).toBe("sign-in");
    expect(router.currentRoute.value.query.donus).toBe("/hesabim/siparisler?sayfa=2");
  });

  it("misafir mağaza paneline ve yönetime giremez", async () => {
    await router.push("/magaza/teknoloji-evi");
    expect(router.currentRoute.value.name).toBe("sign-in");
    await router.push("/yonetim");
    expect(router.currentRoute.value.name).toBe("sign-in");
  });

  it("girişli müşteri hesap sayfasını açar", async () => {
    kullanici();
    await router.push("/hesabim/siparisler");
    expect(router.currentRoute.value.name).toBe("account-orders");
  });

  it("yönetici olmayan kullanıcı yönetim alanından ana sayfaya döner", async () => {
    kullanici();
    await router.push("/yonetim");
    expect(router.currentRoute.value.name).toBe("home");
  });

  it("içerik editörü yalnız içerik sayfalarını açar; ötekiler ilk içerik sayfasına döner", async () => {
    kullanici({ roles: ["CONTENT_EDITOR"] });
    for (const ad of ["admin-banners", "admin-pages", "admin-brands", "admin-media", "admin-header-menu", "admin-site-settings", "admin-account-security"]) {
      await router.push({ name: ad });
      expect(router.currentRoute.value.name).toBe(ad);
    }
    for (const ad of ["admin-dashboard", "admin-orders", "admin-users", "admin-reconciliation", "admin-maintenance", "admin-new-year", "admin-categories"]) {
      await router.push("/");
      await router.push({ name: ad });
      expect(router.currentRoute.value.name, ad).toBe("admin-banners");
    }
  });

  it("sistem yöneticisi yönetim alanına girer", async () => {
    kullanici({ isSystemAdmin: true });
    await router.push("/yonetim");
    expect(router.currentRoute.value.path.startsWith("/yonetim")).toBe(true);
  });

  it("mağazası olmayan kullanıcı mağaza başvurusuna yönlenir", async () => {
    kullanici();
    await router.push("/magaza/teknoloji-evi");
    expect(router.currentRoute.value.name).toBe("account-store-application");
  });

  it("eski UUID'li panel bağlantısı okunur adrese çevrilir ve geçmişe eklenmez", async () => {
    kullanici({ stores: [MAGAZA] });
    const onceki = router.currentRoute.value.fullPath;
    await router.push(`/magaza/${MAGAZA.id}/urunler`);
    expect(router.currentRoute.value.fullPath).toBe("/magaza/teknoloji-evi/urunler");
    expect(onceki).toBe("/");
  });

  it("yetkisiz olunan mağazanın paneli kişinin kendi paneline gider", async () => {
    kullanici({ stores: [MAGAZA] });
    await router.push("/magaza/baska-magaza/urunler");
    expect(router.currentRoute.value.name).toBe("store-panel");
  });

  it("kendi mağazasının paneli açılır", async () => {
    kullanici({ stores: [MAGAZA] });
    await router.push("/magaza/teknoloji-evi/urunler");
    expect(router.currentRoute.value.name).toBe("store-products");
  });

  it("sistem yöneticisi her mağazanın panelini görebilir", async () => {
    kullanici({ isSystemAdmin: true, stores: [] });
    await router.push("/magaza/baska-magaza/urunler");
    expect(router.currentRoute.value.name).toBe("store-products");
  });
});

describe("gezinme sonrası sayfa bilgisi", () => {
  const robots = () => document.head.querySelector('meta[name="robots"]')?.getAttribute("content") ?? null;

  it("vitrin sayfası dizine açık, başlık yazılmış", async () => {
    await router.push("/urunler");
    expect(document.title.length).toBeGreaterThan(0);
    expect(robots()).toBeNull();
  });

  it("kişiye özel sayfalar (sepet) ve oturum sayfaları dizine kapalı", async () => {
    await router.push("/sepet");
    expect(robots()).toBe("noindex, nofollow");
    await router.push("/giris");
    expect(robots()).toBe("noindex, nofollow");
  });

  it("giriş gerektiren sayfa dizine kapalı", async () => {
    kullanici();
    await router.push("/hesabim/siparisler");
    expect(robots()).toBe("noindex, nofollow");
  });

  it("arama ve sayfalama parametreli liste dizine kapalı, sade liste açık", async () => {
    await router.push("/urunler?ara=ekran");
    expect(robots()).toBe("noindex, nofollow");
    await router.push("/urunler");
    expect(robots()).toBeNull();
  });
});

describe("scrollBehavior", () => {
  const kaydir = (hash, kayit = null) => router.options.scrollBehavior({ hash }, {}, kayit);

  it("kayıtlı konuma anında döner (geri tuşu)", () => {
    expect(kaydir("", { left: 0, top: 480 })).toEqual({ left: 0, top: 480, behavior: "instant" });
  });

  it("yeni sayfada anında başa gider", () => {
    expect(kaydir("")).toEqual({ top: 0, behavior: "instant" });
  });

  it("#t=... gibi geçersiz seçici kaydırmayı denemez", () => {
    expect(kaydir("#t=abc123")).toEqual({ top: 0, behavior: "instant" });
  });

  it("öğe kimliği olan çapa yumuşak kaydırılır", () => {
    expect(kaydir("#garanti-kosullari")).toEqual({ el: "#garanti-kosullari", behavior: "smooth" });
    expect(kaydir("#Bolum_2")).toEqual({ el: "#Bolum_2", behavior: "smooth" });
  });
});
