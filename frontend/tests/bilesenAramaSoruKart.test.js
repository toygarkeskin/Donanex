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
import SiteSearch from "../src/components/SiteSearch.vue";
import UrunSorulari from "../src/components/UrunSorulari.vue";
import StatCard from "../src/components/StatCard.vue";
import FiyatGecmisi from "../src/components/FiyatGecmisi.vue";
import PaginationBar from "../src/components/PaginationBar.vue";
import { ac, yanitla, para, hata, temizle } from "./destek.js";
import { useToastStore } from "../src/stores/toast";

const UYE = { id: "u1", fullName: "Ada", email: "a@x.test", roles: ["CUSTOMER"], isSystemAdmin: false, stores: [] };
const SATICI = { ...UYE, id: "u2", roles: ["STORE_OWNER"], stores: [{ id: "m1", slug: "m1", name: "Bir" }] };
const YONETICI = { ...UYE, id: "u3", roles: ["ADMIN"], isSystemAdmin: true };

beforeEach(() => {
  vi.clearAllMocks();
  vi.spyOn(console, "warn").mockImplementation(() => {});
});
afterEach(() => {
  vi.useRealTimers();
  temizle();
  vi.restoreAllMocks();
});

describe("Site araması", () => {
  const MARKALAR = {
    items: [
      { slug: "asus", name: "Asus" },
      { slug: "ibm", name: "IBM" },
      { slug: "lg", name: "LG" }
    ]
  };
  const URUNLER = {
    items: [
      { slug: "klavye", storeSlug: "m1", name: "Asus Klavye", price: para(150000) },
      { slug: "mouse", storeSlug: "m2", name: "Fare", price: para(50000) }
    ]
  };
  const ac_ = () => ac(SiteSearch, { props: { id: "ara1", modelValue: "" } });
  const yaz = async (w, metin) => {
    const girdi = w.find("input");
    girdi.element.value = metin;
    await girdi.trigger("input");
  };
  const bekle = async (ms = 250) => {
    await vi.advanceTimersByTimeAsync(ms);
  };

  beforeEach(() => {
    yanitla(api, { "/brands": MARKALAR, "/products": URUNLER });
  });

  it("iki karakterden kısa yazıda istek atılmaz", async () => {
    const { w } = await ac_();
    vi.useFakeTimers();
    await yaz(w, "a");
    await bekle(500);
    expect(api.get).not.toHaveBeenCalled();
    expect(w.emitted("update:modelValue")[0]).toEqual(["a"]);
  });

  it("hızlı yazımda yalnızca son yazı için tek ürün isteği atılır; markalar bir kez alınıp saklanır", async () => {
    const { w } = await ac_();
    vi.useFakeTimers();
    await yaz(w, "as");
    await bekle(100);
    await yaz(w, "asu");
    await bekle();
    const urunIstekleri = api.get.mock.calls.filter(([y]) => y.startsWith("/products"));
    expect(urunIstekleri).toEqual([["/products?q=asu&pageSize=5"]]);
    await yaz(w, "asus");
    await bekle();
    expect(api.get.mock.calls.filter(([y]) => y === "/brands")).toHaveLength(1);
  });

  it("öneriler: önce markalar (Türkçe büyük/küçük harfe duyarsız), sonra fiyatlı ürünler", async () => {
    const { w } = await ac_();
    vi.useFakeTimers();
    await yaz(w, "ıb");
    await bekle();
    const liste = w.findAll("[role=option]").map((o) => o.text());
    expect(liste[0]).toContain("IBM");
    expect(liste[0]).toContain("Marka");
    expect(liste.some((t) => t.includes("Asus Klavye") && t.includes("1.500,00"))).toBe(true);
    expect(w.find("input").attributes("aria-expanded")).toBe("true");
  });

  it("en çok 3 marka önerilir", async () => {
    yanitla(api, {
      "/brands": { items: ["a1", "a2", "a3", "a4", "a5"].map((s) => ({ slug: s, name: `Ab ${s}` })) },
      "/products": { items: [] }
    });
    const { w } = await ac_();
    vi.useFakeTimers();
    await yaz(w, "ab");
    await bekle();
    expect(w.findAll("[role=option]")).toHaveLength(3);
  });

  it("ok tuşları seçimi döndürür; aria-activedescendant izler; Enter seçili öneriye gider", async () => {
    const { w, yonlendirici } = await ac_();
    vi.useFakeTimers();
    await yaz(w, "as");
    await bekle();
    const girdi = w.find("input");
    await girdi.trigger("keydown", { key: "ArrowDown" });
    expect(girdi.attributes("aria-activedescendant")).toBe("ara1-oneri-0");
    await girdi.trigger("keydown", { key: "ArrowUp" });
    expect(girdi.attributes("aria-activedescendant")).toBe("ara1-oneri-2");
    await girdi.trigger("keydown", { key: "ArrowDown" });
    expect(girdi.attributes("aria-activedescendant")).toBe("ara1-oneri-0");
    await w.find("form").trigger("submit");
    expect(yonlendirici.push).toHaveBeenCalledWith({ name: "brand", params: { slug: "asus" } });
  });

  it("ürün önerisine tıklamak ürün sayfasına götürür", async () => {
    const { w, yonlendirici } = await ac_();
    vi.useFakeTimers();
    await yaz(w, "as");
    await bekle();
    const urun = w.findAll("[role=option]").find((o) => o.text().includes("Fare"));
    await urun.trigger("click");
    expect(yonlendirici.push).toHaveBeenCalledWith({ name: "product", params: { storeSlug: "m2", productSlug: "mouse" } });
  });

  it("seçim yokken Enter 'gonder' yayar (tam arama sayfası) ve öneriler kapanır", async () => {
    const { w, yonlendirici } = await ac_();
    vi.useFakeTimers();
    await yaz(w, "as");
    await bekle();
    await w.find("form").trigger("submit");
    expect(w.emitted("gonder")).toHaveLength(1);
    expect(yonlendirici.push).not.toHaveBeenCalled();
    expect(w.find("[role=listbox]").element.style.display).toBe("none");
  });

  it("Escape listeyi kapatır; yeniden odaklanınca açılır", async () => {
    const { w } = await ac_();
    vi.useFakeTimers();
    await yaz(w, "as");
    await bekle();
    expect(w.find("[role=listbox]").element.style.display).not.toBe("none");
    await w.find("input").trigger("keydown", { key: "Escape" });
    expect(w.find("[role=listbox]").element.style.display).toBe("none");
    await w.find("input").trigger("focus");
    expect(w.find("[role=listbox]").element.style.display).not.toBe("none");
  });

  it("metin silinip iki karakterin altına inince öneriler temizlenir", async () => {
    const { w } = await ac_();
    vi.useFakeTimers();
    await yaz(w, "as");
    await bekle();
    expect(w.findAll("[role=option]").length).toBeGreaterThan(0);
    await yaz(w, "a");
    expect(w.findAll("[role=option]")).toHaveLength(0);
  });

  it("geç gelen eski arama yanıtı yeni yanıtı ezmez", async () => {
    let eskiyiBitir;
    api.get.mockImplementation((yol) => {
      if (yol === "/brands") return Promise.resolve({ items: [] });
      if (yol.includes("q=eski")) return new Promise((r) => (eskiyiBitir = r));
      return Promise.resolve({ items: [{ slug: "yeni", storeSlug: "m1", name: "YENİ SONUÇ", price: para(100) }] });
    });
    const { w } = await ac_();
    vi.useFakeTimers();
    await yaz(w, "eski");
    await bekle();
    await yaz(w, "yeni");
    await bekle();
    expect(w.text()).toContain("YENİ SONUÇ");
    eskiyiBitir({ items: [{ slug: "e", storeSlug: "m1", name: "ESKİ SONUÇ", price: para(100) }] });
    await bekle(0);
    expect(w.text()).toContain("YENİ SONUÇ");
    expect(w.text()).not.toContain("ESKİ SONUÇ");
  });

  it("arama isteği başarısız olursa öneri gösterilmez ve hata sızmaz", async () => {
    api.get.mockRejectedValue(hata("sunucu yok"));
    const { w } = await ac_();
    vi.useFakeTimers();
    await yaz(w, "as");
    await bekle();
    expect(w.findAll("[role=option]")).toHaveLength(0);
  });
});

describe("Ürün soru-cevap", () => {
  const URUN = { id: "u1", storeId: "m1" };
  const soru = (id, ek = {}) => ({ id, body: `Soru ${id}?`, authorName: "Ali", createdAt: "2026-01-02T10:00:00Z", answers: [], ...ek });
  const sayfa = (items, ek = {}) => ({ items, total: items.length, page: 1, pages: 1, ...ek });
  const goster = (kullanici, yanit = sayfa([])) => {
    yanitla(api, { "/urunler/u1/sorular": yanit });
    return ac(UrunSorulari, { props: { urun: URUN }, kullanici });
  };

  it("soru yokken boş durum yazılır; sayaç çıkmaz", async () => {
    const { w } = await goster(UYE);
    expect(w.text()).toContain("henüz soru sorulmadı");
    expect(w.text()).not.toMatch(/\(\d+\)/);
  });

  it("ziyaretçi soru formu yerine giriş çağrısı görür; giriş sorular bölümüne döner", async () => {
    let giris;
    yanitla(api, { "/urunler/u1/sorular": sayfa([]) });
    const { w } = await ac(UrunSorulari, {
      props: { urun: URUN },
      once: async () => {
        const { useAuthStore } = await import("../src/stores/auth.js");
        giris = vi.fn();
        useAuthStore().login = giris;
      }
    });
    expect(w.find("#soru-metni").exists()).toBe(false);
    await w.findAll("button").find((b) => b.text() === "Giriş yap").trigger("click");
    expect(giris).toHaveBeenCalledWith("/#sorular");
  });

  it("üye soru sorar: gönderilir, listenin başına eklenir, sayaç artar, kutu temizlenir", async () => {
    api.post.mockResolvedValue(soru("yeni", { body: "Garanti kaç yıl?" }));
    const { w } = await goster(UYE, sayfa([soru("s1")]));
    await w.find("#soru-metni").setValue("Garanti kaç yıl?");
    await w.find("form").trigger("submit");
    await flushPromises();
    expect(api.post).toHaveBeenCalledWith("/urunler/u1/sorular", { body: "Garanti kaç yıl?" });
    expect(w.findAll("li.card")[0].text()).toContain("Garanti kaç yıl?");
    expect(w.text()).toContain("(2)");
    expect(w.find("#soru-metni").element.value).toBe("");
  });

  it("soru gönderilemezse liste değişmez, metin kutuda kalır ve hata bildirilir", async () => {
    api.post.mockRejectedValue(hata("Çok sık soru soruyorsunuz."));
    const { w, pinia } = await goster(UYE, sayfa([soru("s1")]));
    await w.find("#soru-metni").setValue("Bir soru daha");
    await w.find("form").trigger("submit");
    await flushPromises();
    expect(w.findAll("li.card")).toHaveLength(1);
    expect(w.find("#soru-metni").element.value).toBe("Bir soru daha");
    expect(useToastStore(pinia).items.at(-1)).toMatchObject({ tone: "error", message: "Çok sık soru soruyorsunuz." });
  });

  it("cevapsız soruda üyeye 'yanıtı bekleniyor' yazılır; yanıtlı soruda yanıt ve yazan görünür", async () => {
    const { w } = await goster(
      UYE,
      sayfa([soru("s1"), soru("s2", { answers: [{ id: "y1", body: "İki yıl.", authorName: "Mağaza Bir", createdAt: "2026-01-03T10:00:00Z" }] })])
    );
    expect(w.text()).toContain("Satıcının yanıtı bekleniyor.");
    expect(w.text()).toContain("İki yıl.");
    expect(w.text()).toContain("Mağaza Bir");
  });

  it("ürünün satıcısı soru formu görmez; yanıt formu görür; yanıtı gönderince soruya eklenir", async () => {
    api.post.mockResolvedValue({ id: "y9", body: "Evet var.", authorName: "Mağaza Bir", createdAt: "2026-01-04T10:00:00Z" });
    const { w } = await goster(SATICI, sayfa([soru("s1")]));
    expect(w.find("#soru-metni").exists()).toBe(false);
    expect(w.text()).not.toContain("Satıcının yanıtı bekleniyor.");
    const gonder = w.find("#yanit-s1").element.closest("form").querySelector("button");
    expect(gonder.disabled).toBe(true);
    await w.find("#yanit-s1").setValue("  Evet var.  ");
    await w.find("#yanit-s1").element.closest("form").dispatchEvent(new Event("submit", { cancelable: true }));
    await flushPromises();
    expect(api.post).toHaveBeenCalledWith("/urunler/u1/sorular/s1/yanit", { body: "Evet var." });
    expect(w.text()).toContain("Evet var.");
    expect(w.find("#yanit-s1").element.value).toBe("");
  });

  it("boş ya da yalnız boşluktan oluşan yanıt formdan doğrudan gönderilse bile istek atılmaz", async () => {
    const { w } = await goster(SATICI, sayfa([soru("s1")]));
    await w.find("#yanit-s1").setValue("   ");
    await w.find("#yanit-s1").element.closest("form").dispatchEvent(new Event("submit", { cancelable: true }));
    await flushPromises();
    expect(api.post).not.toHaveBeenCalled();
  });

  it("başka mağazanın satıcısı yanıt formu görmez; sistem yöneticisi görür", async () => {
    const diger = { ...SATICI, stores: [{ id: "m9", slug: "m9", name: "Dokuz" }] };
    const a = await goster(diger, sayfa([soru("s1")]));
    expect(a.w.find("#yanit-s1").exists()).toBe(false);
    expect(a.w.find("#soru-metni").exists()).toBe(true);
    temizle();
    const b = await goster(YONETICI, sayfa([soru("s1")]));
    expect(b.w.find("#yanit-s1").exists()).toBe(true);
    expect(b.w.find("#soru-metni").exists()).toBe(false);
  });

  it("'Daha fazla soru' sonraki sayfayı alıp listeye ekler; son sayfada düğme kalkar", async () => {
    api.get.mockImplementation((yol) =>
      Promise.resolve(
        yol.includes("page=2")
          ? { items: [soru("s6")], total: 6, page: 2, pages: 2 }
          : { items: [soru("s1"), soru("s2"), soru("s3"), soru("s4"), soru("s5")], total: 6, page: 1, pages: 2 }
      )
    );
    const { w } = await ac(UrunSorulari, { props: { urun: URUN }, kullanici: UYE });
    const dahaFazla = () => w.findAll("button").find((b) => b.text().startsWith("Daha fazla soru"));
    expect(dahaFazla().text()).toContain("(1)");
    await dahaFazla().trigger("click");
    await flushPromises();
    expect(api.get).toHaveBeenCalledWith("/urunler/u1/sorular?page=2&pageSize=5");
    expect(w.findAll("li.card")).toHaveLength(6);
    expect(dahaFazla()).toBeUndefined();
  });
});

describe("İstatistik kartı", () => {
  const kart = (props) => ac(StatCard, { props: { label: "Ciro", ...props } });

  it("bağlantı verilmezse makale, verilirse bağlantı olarak çizilir", async () => {
    const a = await kart({ value: 5 });
    expect(a.w.element.tagName).toBe("ARTICLE");
    temizle();
    const b = await kart({ value: 5, to: { name: "store-orders" } });
    expect(b.w.element.tagName).toBe("A");
    expect(b.w.classes()).toContain("card-link");
  });

  it("değer yoksa tire, 0 değeri olduğu gibi yazılır", async () => {
    expect((await kart({})).w.text()).toContain("—");
    temizle();
    const sifir = await kart({ value: 0 });
    expect(sifir.w.find("p.text-xl").text()).toBe("0");
  });

  it("eğilim: artış '+%12', düşüş '−%5', sıfır '%0'; verilmezse rozet yoktur", async () => {
    const art = await kart({ value: 1, trend: 12.4, trendHint: "son 7 gün" });
    expect(art.w.text()).toContain("+%12");
    expect(art.w.text()).toContain("son 7 gün");
    expect(art.w.find("span.rounded-full").classes()).toContain("text-emerald-700");
    temizle();
    const dus = await kart({ value: 1, trend: -4.6 });
    expect(dus.w.text()).toContain("−%5");
    expect(dus.w.find("span.rounded-full").classes()).toContain("text-red-700");
    temizle();
    const sifir = (await kart({ value: 1, trend: 0 })).w.text();
    expect(sifir).toContain("%0");
    expect(sifir).not.toMatch(/[+−]%0/);
    temizle();
    expect((await kart({ value: 1 })).w.find("span.rounded-full").exists()).toBe(false);
  });

  it("ton değere renk verir; bilinmeyen ton nötre düşer; simge ve ipucu yalnızca verilince çıkar", async () => {
    const iyi = await kart({ value: 1, tone: "good", icon: "panel", hint: "Ödenen siparişler" });
    expect(iyi.w.find("p.text-xl").classes()).toContain("text-emerald-700");
    expect(iyi.w.find("svg").exists()).toBe(true);
    expect(iyi.w.text()).toContain("Ödenen siparişler");
    temizle();
    const garip = await kart({ value: 1, tone: "mor" });
    expect(garip.w.find("p.text-xl").classes()).toContain("text-ink-900");
    expect(garip.w.find("svg").exists()).toBe(false);
  });
});

describe("Fiyat geçmişi", () => {
  const kayit = (ek = {}) => ({
    createdAt: "2026-02-01T10:00:00Z",
    oldPrice: para(100000),
    newPrice: para(90000),
    changePercent: -10,
    anomaly: false,
    actorName: "Ada",
    ...ek
  });
  const goster = (yanit) => {
    yanitla(api, { "/stores/s1/products/p1/price-history": yanit });
    return ac(FiyatGecmisi, { props: { storeId: "s1", productId: "p1" } });
  };

  it("kayıt yoksa 'Henüz kayıt yok.' yazılır", async () => {
    const { w } = await goster({ items: [], page: 1, pages: 1, total: 0 });
    expect(w.text()).toContain("Henüz kayıt yok.");
  });

  it("eski → yeni fiyat, değişim yüzdesi (indirim yeşil, zam sarı), uyarı ve işlemi yapan gösterilir", async () => {
    const { w } = await goster({
      items: [kayit(), kayit({ oldPrice: para(90000), newPrice: para(99000), changePercent: 10, anomaly: true })],
      page: 1,
      pages: 1,
      total: 2
    });
    const satirlar = w.findAll("li");
    expect(satirlar[0].text()).toContain("₺1.000,00 → ₺900,00");
    expect(satirlar[0].text()).toContain("%-10");
    expect(satirlar[0].find("span.text-emerald-700").exists()).toBe(true);
    expect(satirlar[0].text()).toContain("Ada");
    expect(satirlar[0].text()).not.toContain("Kontrol edin");
    expect(satirlar[1].text()).toContain("+%10");
    expect(satirlar[1].find("span.text-amber-700").exists()).toBe(true);
    expect(satirlar[1].text()).toContain("Kontrol edin");
  });

  it("ilk kayıtta eski fiyat ve yüzde olmaz, 'ilk kayıt' yazılır", async () => {
    const { w } = await goster({
      items: [kayit({ oldPrice: null, changePercent: null, actorName: null })],
      page: 1,
      pages: 1,
      total: 1
    });
    expect(w.text()).toContain("ilk kayıt");
    expect(w.text()).not.toContain("→");
    expect(w.text()).not.toContain("%");
  });

  it("istek hatası kırmızı mesajla gösterilir", async () => {
    const { w } = await goster(hata("Yetkiniz yok."));
    expect(w.text()).toContain("Yetkiniz yok.");
  });

  it("birden çok sayfada sayfa çubuğu çıkar, sayfa değişince o sayfa istenir; yenile değişince yeniden yüklenir", async () => {
    const { w } = await goster({ items: [kayit()], page: 1, pages: 3, total: 25 });
    w.findComponent(PaginationBar).vm.$emit("change", 2);
    await flushPromises();
    expect(api.get).toHaveBeenCalledWith("/stores/s1/products/p1/price-history?page=2");
    const onceki = api.get.mock.calls.length;
    await w.setProps({ yenile: 1 });
    await flushPromises();
    expect(api.get.mock.calls.length).toBe(onceki + 1);
  });

  it("tek sayfada sayfa çubuğu çıkmaz", async () => {
    const { w } = await goster({ items: [kayit()], page: 1, pages: 1, total: 1 });
    expect(w.findComponent(PaginationBar).exists()).toBe(false);
  });
});
