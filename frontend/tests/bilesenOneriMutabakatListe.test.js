// @vitest-environment jsdom
// Öneri şeridi (diğer testlerde hep saplanıyordu), mutabakat raporu, iade/garanti listeleri, kategori ve analitik şeritleri.
import { describe, it, expect, beforeEach, afterEach, vi } from "vitest";
import { flushPromises, mount } from "@vue/test-utils";

vi.mock("../src/lib/api", async (orijinal) => {
  const gercek = await orijinal();
  const cagri = vi.fn();
  const api = Object.assign(cagri, { get: vi.fn(), post: vi.fn(), put: vi.fn(), patch: vi.fn(), delete: vi.fn() });
  return { ...gercek, api, refreshAccessToken: vi.fn(() => Promise.resolve(null)), oturumIziVar: () => false };
});

import { api } from "../src/lib/api";
import OneriSeridi from "../src/components/OneriSeridi.vue";
import MutabakatRaporu from "../src/components/MutabakatRaporu.vue";
import IadeListesi from "../src/components/IadeListesi.vue";
import GarantiListesi from "../src/components/GarantiListesi.vue";
import CategoryStrip from "../src/components/CategoryStrip.vue";
import AnalitikSerit from "../src/components/AnalitikSerit.vue";
import { useCartStore } from "../src/stores/cart";
import { useToastStore } from "../src/stores/toast";
import { ac, para, hata, temizle } from "./destek.js";

const LINK = { props: ["to"], template: `<a :data-to="JSON.stringify(to)"><slot /></a>` };
const hedef = (a) => JSON.parse(a.attributes("data-to"));

beforeEach(() => {
  vi.clearAllMocks();
  vi.spyOn(console, "warn").mockImplementation(() => {});
});
afterEach(() => {
  temizle();
  vi.useRealTimers();
  vi.restoreAllMocks();
});

describe("Öneri şeridi", () => {
  const URUN = (id, ek = {}) => ({
    id,
    name: `Ürün ${id}`,
    slug: `urun-${id}`,
    storeSlug: "ilk",
    categoryName: "Klavye",
    imageUrl: null,
    price: para(129900),
    ...ek
  });
  const ser = async ({ props = { urunIdleri: ["b", "a"] }, oneriler = [URUN("x"), URUN("y")], sepet = [] } = {}) => {
    api.get.mockImplementation((yol) =>
      yol.startsWith("/oneriler") ? (oneriler instanceof Error ? Promise.reject(oneriler) : Promise.resolve({ items: oneriler })) : Promise.resolve({})
    );
    return ac(OneriSeridi, {
      props,
      stubs: { OneriSeridi: false, RouterLink: LINK },
      once: (pinia) => {
        useCartStore(pinia).items = sepet;
      }
    });
  };
  const dugme = (w, i) => w.findAll("article")[i].find("button");

  it("sepetteki ürünlere göre öneri ister; ürünler bağlantı, kategori ve fiyatla listelenir", async () => {
    const { w } = await ser();
    expect(api.get).toHaveBeenCalledWith("/oneriler?adet=24&urun=b&urun=a");
    const kartlar = w.findAll("article");
    expect(kartlar).toHaveLength(2);
    expect(kartlar[0].text()).toContain("Klavye");
    expect(kartlar[0].text()).toContain("₺1.299,00");
    expect(hedef(kartlar[0].findAll("a")[1])).toEqual({ name: "product", params: { storeSlug: "ilk", productSlug: "urun-x" } });
    expect(w.text()).toContain("Bunları da sepete ekleyebilirsiniz");
  });

  it("öneri yoksa ya da istek başarısızsa şerit hiç çıkmaz", async () => {
    const a = await ser({ oneriler: [] });
    expect(a.w.find("section").exists()).toBe(false);
    temizle();
    const b = await ser({ oneriler: new Error("yok") });
    expect(b.w.find("section").exists()).toBe(false);
  });

  it("aynı ürünler farklı sırada gelirse yeniden istenmez; ürün listesi değişince istenir", async () => {
    const { w } = await ser();
    await w.setProps({ urunIdleri: ["a", "b"] });
    await flushPromises();
    expect(api.get).toHaveBeenCalledTimes(1);
    await w.setProps({ urunIdleri: ["a", "b", "c"] });
    await flushPromises();
    expect(api.get).toHaveBeenCalledTimes(2);
    expect(api.get).toHaveBeenLastCalledWith("/oneriler?adet=24&urun=a&urun=b&urun=c");
  });

  it("sepete ekler, bildirir; eklenirken düğme kilitlenir ve sepetteyse 'Bir tane daha' yazar", async () => {
    let bitir;
    api.post.mockImplementation(() => new Promise((r) => (bitir = r)));
    const { w, pinia } = await ser({ sepet: [{ productId: "y", quantity: 1 }] });
    expect(dugme(w, 0).text()).toBe("Sepete ekle");
    expect(dugme(w, 1).text()).toBe("Bir tane daha");
    await dugme(w, 0).trigger("click");
    expect(api.post).toHaveBeenCalledWith("/cart/items", { productId: "x", quantity: 1 });
    expect(dugme(w, 0).text()).toBe("Ekleniyor…");
    expect(dugme(w, 0).attributes("disabled")).toBeDefined();
    expect(dugme(w, 1).attributes("disabled")).toBeUndefined();
    bitir({ items: [{ productId: "x", quantity: 1 }], itemCount: 1 });
    await flushPromises();
    expect(useToastStore(pinia).items.at(-1)).toMatchObject({ message: "Ürün x sepete eklendi." });
    expect(dugme(w, 0).text()).toBe("Bir tane daha");
    expect(dugme(w, 0).attributes("disabled")).toBeUndefined();
  });

  it("sepete eklenemezse sunucu mesajı gösterilir ve düğme açılır", async () => {
    api.post.mockRejectedValue(hata("Stok tükendi."));
    const { w, pinia } = await ser();
    await dugme(w, 0).trigger("click");
    await flushPromises();
    expect(useToastStore(pinia).items.at(-1)).toMatchObject({ message: "Stok tükendi." });
    expect(dugme(w, 0).text()).toBe("Sepete ekle");
  });

  it("sepet değişince öneri isteği başarısız olursa eski öneriler kalmaz", async () => {
    const { w } = await ser();
    expect(w.findAll("article")).toHaveLength(2);
    api.get.mockRejectedValue(new Error("yok"));
    await w.setProps({ urunIdleri: ["z"] });
    await flushPromises();
    expect(w.find("section").exists()).toBe(false);
  });

  it("başlık ve öneri sayısı ayarlanabilir", async () => {
    const { w } = await ser({ props: { urunIdleri: [], baslik: "Birlikte alınanlar", adet: 6 } });
    expect(api.get).toHaveBeenCalledWith("/oneriler?adet=6");
    expect(w.text()).toContain("Birlikte alınanlar");
  });
});

describe("Mutabakat raporu", () => {
  const SIMDI = new Date("2026-03-10T22:30:00Z"); // Türkiye saatiyle 11 Mart
  const RAPOR = (ek = {}) => ({
    totals: { packages: 3, gross: 150000, discount: 10000, sales: 140000, cancellations: 0, returns: 20000, warranty: 0, manual: 0, net: 120000, commission: 12000, payout: 108000 },
    issues: [],
    days: [
      { day: "2026-03-09", packages: 2, gross: 100000, net: 90000 },
      { day: "2026-03-10", packages: 0, gross: 0, net: 0 },
      { day: "2026-03-11", packages: 1, gross: 50000, net: 30000 }
    ],
    ...ek
  });
  const rapor = async ({ veri = RAPOR(), props = { yol: "/stores/m1/reconciliation" } } = {}) => {
    vi.useFakeTimers({ toFake: ["Date"] });
    vi.setSystemTime(SIMDI);
    api.get.mockImplementation(() => (veri instanceof Error ? Promise.reject(veri) : Promise.resolve(veri)));
    return ac(MutabakatRaporu, { props });
  };
  const kart = (w, ad) => w.findAll("section[aria-label='Dönem toplamı'] .card").find((k) => k.find("p").text() === ad).findAll("p")[1].text();

  it("varsayılan aralık Türkiye saatine göre son 30 gündür; dönem toplamları para olarak, paket sayısı düz yazılır", async () => {
    const { w } = await rapor();
    expect(api.get).toHaveBeenCalledWith("/stores/m1/reconciliation?from=2026-02-10&to=2026-03-11");
    expect(kart(w, "Paket")).toBe("3");
    expect(kart(w, "Brüt satış")).toBe("₺1.500,00");
    expect(kart(w, "Kupon indirimi")).toBe("₺100,00");
    expect(kart(w, "Kalan")).toBe("₺1.200,00");
    expect(kart(w, "Hakediş")).toBe("₺1.080,00");
  });

  it("hazır aralık düğmeleri tarihleri bugünden geriye kurar ve yeniden yükler", async () => {
    const { w } = await rapor();
    await w.findAll("button").find((b) => b.text() === "7 gün").trigger("click");
    await flushPromises();
    expect(api.get).toHaveBeenLastCalledWith("/stores/m1/reconciliation?from=2026-03-05&to=2026-03-11");
    await w.findAll("button").find((b) => b.text() === "90 gün").trigger("click");
    await flushPromises();
    expect(api.get).toHaveBeenLastCalledWith("/stores/m1/reconciliation?from=2025-12-12&to=2026-03-11");
  });

  it("yönetim görünümünde platform sütunları kullanılır", async () => {
    const { w } = await rapor({
      props: { yol: "/admin/reconciliation", tur: "yonetim" },
      veri: RAPOR({ totals: { payments: 4, orderTotal: 200000, discount: 0, collected: 200000, refunds: 0, net: 200000, commission: 20000, payout: 180000 } })
    });
    expect(kart(w, "Ödeme")).toBe("4");
    expect(kart(w, "Mağazalara hakediş")).toBe("₺1.800,00");
    expect(w.text()).not.toContain("Brüt satış");
  });

  it("tutarsızlık yoksa 'Yok ✓'; varsa Türkçe açıklama, sipariş, mağaza, beklenen ve kayıtlı tutarla listelenir", async () => {
    const a = await rapor();
    expect(a.w.find("#tutarsizlik-baslik").text()).toContain("Yok ✓");
    temizle();
    const b = await rapor({
      veri: RAPOR({
        issues: [
          { code: "excess_refund", orderNumber: "D-9", storeName: "İlk Mağaza", expected: 10000, actual: 15000 },
          { code: "yeni_kod", orderNumber: "D-10", expected: 0, actual: 1 }
        ]
      })
    });
    expect(b.w.find("#tutarsizlik-baslik").text()).toContain("2");
    const satirlar = b.w.findAll("[aria-labelledby='tutarsizlik-baslik'] li");
    expect(satirlar[0].text()).toContain("Pakete ödenenden fazla iade");
    expect(satirlar[0].text()).toMatch(/D-9 · İlk Mağaza · beklenen ₺100,00, kayıtlı ₺150,00/);
    expect(satirlar[1].text()).toContain("yeni_kod");
  });

  it("hareketsiz günler varsayılan olarak gizlenir; kutu kaldırılınca görünür", async () => {
    const { w } = await rapor();
    const gunSayisi = () => w.findAll("tbody tr").length;
    expect(gunSayisi()).toBe(2);
    await w.find("input[type=checkbox]").setValue(false);
    expect(gunSayisi()).toBe(3);
  });

  it("aralıkta hiç hareket yoksa bildirilir", async () => {
    const { w } = await rapor({ veri: RAPOR({ days: [{ day: "2026-03-10", packages: 0 }] }) });
    expect(w.text()).toContain("Bu aralıkta hareket yok.");
  });

  it("yükleme hatası gösterilir; adres değişince yeniden yüklenir", async () => {
    api.get.mockRejectedValueOnce(hata("Yetkiniz yok."));
    vi.useFakeTimers({ toFake: ["Date"] });
    vi.setSystemTime(SIMDI);
    const { w } = await ac(MutabakatRaporu, { props: { yol: "/stores/m1/reconciliation" } });
    expect(w.text()).toContain("Yetkiniz yok.");
    api.get.mockResolvedValue(RAPOR());
    await w.setProps({ yol: "/stores/m2/reconciliation" });
    await flushPromises();
    expect(api.get).toHaveBeenLastCalledWith("/stores/m2/reconciliation?from=2026-02-10&to=2026-03-11");
    expect(w.text()).not.toContain("Yetkiniz yok.");
  });
});

describe("İade ve garanti listeleri", () => {
  const IADE = (ek = {}) => ({
    id: "r1",
    reference: "IA-1",
    status: "requested",
    createdAt: "2026-03-01T10:00:00Z",
    reason: "defective",
    note: "",
    items: [{ productId: "p1", name: "Klavye", quantity: 2, condition: null }],
    storeNote: null,
    refund: null,
    ...ek
  });
  const GARANTI = (ek = {}) => ({
    id: "w1",
    reference: "GA-1",
    status: "requested",
    createdAt: "2026-03-01T10:00:00Z",
    quantity: 1,
    productName: "Fare",
    description: "Sol tuş\nçift tıklıyor",
    storeNote: null,
    resolution: null,
    refund: null,
    ...ek
  });
  const tak = (bilesen, props) => mount(bilesen, { props, global: { stubs: { RouterLink: LINK } } });

  it("iade: gerekçe Türkçe, not, ürün adedi ve durum; boş listede hiçbir şey çizilmez", () => {
    const w = tak(IadeListesi, { iadeler: [IADE({ note: "Tuşlar basmıyor", reason: "bilinmeyen" })] });
    expect(w.text()).toContain("bilinmeyen: Tuşlar basmıyor");
    expect(w.text()).toContain("2 × Klavye");
    expect(tak(IadeListesi, { iadeler: [IADE()] }).text()).toContain("Ürün arızalı / çalışmıyor");
    expect(tak(IadeListesi, { iadeler: [] }).find("ul").exists()).toBe(false);
  });

  it("iade: mağaza notu, onaylıysa gönderme talimatı, ürün durumu ve iade edilen tutar gösterilir", () => {
    const w = tak(IadeListesi, {
      iadeler: [IADE({ status: "approved", storeNote: "Kutusuyla gönderin", items: [{ productId: "p1", name: "Klavye", quantity: 1, condition: "damaged" }] })]
    });
    expect(w.text()).toContain("Mağazanın notu: Kutusuyla gönderin");
    expect(w.text()).toContain("orijinal kutusunda mağazaya gönderin");
    expect(w.text()).toContain("Hasarlı");
    const t = tak(IadeListesi, { iadeler: [IADE({ status: "completed", refund: para(25000) })] });
    expect(t.text()).toContain("₺250,00 iade edildi");
    expect(t.text()).not.toContain("orijinal kutusunda");
    expect(t.text()).not.toContain("Mağazanın notu");
  });

  it("iade: bağlantı işlevi verilirse referans ayrıntıya bağlanır, verilmezse düz yazıdır", () => {
    const a = tak(IadeListesi, { iadeler: [IADE()], baglanti: (r) => ({ name: "return-detail", params: { ref: r.reference } }) });
    expect(hedef(a.find("a"))).toEqual({ name: "return-detail", params: { ref: "IA-1" } });
    const b = tak(IadeListesi, { iadeler: [IADE()] });
    expect(b.find("a").exists()).toBe(false);
    expect(b.text()).toContain("IA-1");
  });

  it("garanti: ürün, açıklama, mağaza notu, onay talimatı, çözüm ve iade tutarı", () => {
    const w = tak(GarantiListesi, {
      talepler: [GARANTI({ status: "approved", storeNote: "Servise gönderin" }), GARANTI({ id: "w2", reference: "GA-2", status: "resolved", resolution: "refunded", refund: para(49900) })]
    });
    const [ilk, ikinci] = w.findAll("li");
    expect(ilk.text()).toContain("1 × Fare");
    expect(ilk.text()).toContain("Sol tuş\nçift tıklıyor");
    expect(ilk.text()).toContain("Mağazanın notu: Servise gönderin");
    expect(ilk.text()).toContain("Ürünü faturasıyla birlikte mağazaya gönderin.");
    expect(ikinci.text()).toContain("Ücreti iade edildi · ₺499,00");
    expect(ikinci.text()).not.toContain("faturasıyla");
    expect(ikinci.text()).not.toContain("Mağazanın notu");
    expect(tak(GarantiListesi, { talepler: [GARANTI({ resolution: "repaired" })] }).text()).not.toContain("·  ₺");
  });

  it("garanti: bağlantı işlevi verilirse referans bağlantıdır; boş listede çizilmez", () => {
    const a = tak(GarantiListesi, { talepler: [GARANTI()], baglanti: (x) => ({ name: "warranty-detail", params: { ref: x.reference } }) });
    expect(hedef(a.find("a"))).toEqual({ name: "warranty-detail", params: { ref: "GA-1" } });
    expect(tak(GarantiListesi, { talepler: [] }).find("ul").exists()).toBe(false);
  });
});

describe("Kategori ve analitik şeritleri", () => {
  it("kategori şeridi her kategoriyi süzgece bağlar ve seçili olanı işaretler; boşsa çizilmez", async () => {
    const { w, yonlendirici } = await ac(CategoryStrip, {
      props: { categories: [{ id: "1", slug: "klavye", name: "Klavye" }, { id: "2", slug: "fare", name: "Fare" }] },
      query: { kategori: "fare" },
      stubs: { RouterLink: LINK }
    });
    const [klavye, fare] = w.findAll("a");
    expect(hedef(klavye)).toEqual({ name: "products", query: { kategori: "klavye" } });
    expect(fare.classes()).toContain("bg-ink-100");
    expect(klavye.classes()).not.toContain("bg-ink-100");
    yonlendirici.currentRoute.value.query = { kategori: "klavye" };
    await flushPromises();
    expect(klavye.classes()).toContain("bg-ink-100");
    temizle();
    const bos = await ac(CategoryStrip, { props: { categories: [] } });
    expect(bos.w.find("nav").exists()).toBe(false);
  });

  it("analitik şeridi: tutarlar para olarak, çubuklar en büyüğe göre; metin gelen değer de sayılır", () => {
    const w = mount(AnalitikSerit, {
      props: {
        satirlar: [
          { ad: "Klavye", revenue: "40000", adet: 4 },
          { ad: "Fare", revenue: 10000, adet: 1 }
        ],
        ad: (s) => s.ad,
        alt: (s) => `${s.adet} adet`
      }
    });
    const [a, b] = w.findAll("li");
    expect(a.text()).toContain("Klavye");
    expect(a.text()).toContain("₺400,00");
    expect(a.text()).toContain("4 adet");
    const genislik = (li) => li.find("[aria-hidden] div").attributes("style");
    expect(genislik(a)).toContain("width: 100%");
    expect(genislik(b)).toContain("width: 25%");
  });

  it("analitik şeridi: başka ölçüt seçilebilir; hepsi sıfırsa çubuklar NaN olmaz; boşsa mesaj", () => {
    const w = mount(AnalitikSerit, { props: { satirlar: [{ ad: "A", tutar: 0 }], ad: (s) => s.ad, deger: "tutar" } });
    expect(w.find("[aria-hidden] div").attributes("style")).toContain("width: 0%");
    expect(w.find("p.text-xs").exists()).toBe(false);
    const eksik = mount(AnalitikSerit, { props: { satirlar: [{ ad: "A", revenue: 5000 }, { ad: "B" }], ad: (s) => s.ad } });
    const stiller = eksik.findAll("[aria-hidden] div").map((d) => d.attributes("style"));
    expect(stiller[0]).toContain("width: 100%");
    expect(stiller.join(" ")).not.toContain("NaN");
    const bos = mount(AnalitikSerit, { props: { satirlar: [], ad: () => "", bos: "Henüz satış yok." } });
    expect(bos.text()).toBe("Henüz satış yok.");
  });
});
