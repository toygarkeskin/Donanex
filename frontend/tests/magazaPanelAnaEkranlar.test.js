// @vitest-environment jsdom
import { describe, it, expect, beforeEach, afterEach, vi } from "vitest";
import { flushPromises, mount } from "@vue/test-utils";
import { RouterLink } from "vue-router";

vi.mock("../src/lib/api", async (orijinal) => {
  const gercek = await orijinal();
  const cagri = vi.fn();
  const api = Object.assign(cagri, { get: vi.fn(), post: vi.fn(), put: vi.fn(), patch: vi.fn(), delete: vi.fn() });
  return { ...gercek, api, refreshAccessToken: vi.fn(() => Promise.resolve(null)), oturumIziVar: () => false };
});

import { api } from "../src/lib/api";
import DashboardView from "../src/views/store/DashboardView.vue";
import OrdersView from "../src/views/store/OrdersView.vue";
import ProductsView from "../src/views/store/ProductsView.vue";
import ReviewsView from "../src/views/store/ReviewsView.vue";
import MediaView from "../src/views/store/MediaView.vue";
import MedyaKutuphanesi from "../src/components/MedyaKutuphanesi.vue";
import CizgiGrafik from "../src/components/CizgiGrafik.vue";
import KarsilamaKarti from "../src/components/KarsilamaKarti.vue";
import PaginationBar from "../src/components/PaginationBar.vue";
import { useToastStore } from "../src/stores/toast";
import { ac, yanitla, para, hata, temizle } from "./destek.js";

const SAHIP = {
  id: "u1",
  fullName: "Ada Yılmaz",
  email: "a@x.test",
  roles: ["STORE_OWNER"],
  isSystemAdmin: false,
  stores: [
    { id: "m1", slug: "ilk", name: "İlk Mağaza" },
    { id: "m2", slug: "ikinci", name: "İkinci Mağaza" }
  ]
};
// Her açılışta yeni nesne: bir test rota parametresini değiştirince ötekiler etkilenmesin.
const panelAc = (bilesen) => ac(bilesen, { params: { storeSlug: "ilk" }, kullanici: SAHIP });
const sonToast = (pinia) => useToastStore(pinia).items.at(-1);
const sayfa = (items, ek = {}) => ({ items, total: items.length, page: 1, pages: 1, ...ek });

beforeEach(() => {
  vi.clearAllMocks();
  vi.spyOn(console, "warn").mockImplementation(() => {});
});
afterEach(() => {
  vi.useRealTimers();
  temizle();
  vi.restoreAllMocks();
});

const gunler = (siparis, ciro) =>
  Array.from({ length: 14 }, (_, i) => ({
    date: `2026-03-${String(i + 1).padStart(2, "0")}`,
    orders: siparis(i),
    revenueCents: ciro(i)
  }));

describe("Mağaza paneli ana ekranı", () => {
  const OZET = {
    revenue: para(1234500),
    pendingPackages: 2,
    preparingPackages: 1,
    openTickets: 0,
    activeProducts: 12,
    draftProducts: 3,
    lowStock: 4,
    totalPackages: 40,
    last14Days: gunler(
      (i) => (i < 7 ? 1 : 2),
      (i) => String(i < 7 ? 10000 : 15000)
    )
  };
  const paket = (no, ek = {}) => ({ packageId: no, orderNumber: no, customerName: "Ali V.", placedAt: "2026-03-10T10:00:00Z", status: "pending", subtotal: para(50000), ...ek });
  const panel = ({ ozet = OZET, magaza = { id: "m1", slug: "ilk", name: "İlk Mağaza", status: "active" }, siparisler = [paket("D-1")] } = {}) => {
    yanitla(api, {
      "/stores/m1/dashboard": ozet,
      "/stores/m1/orders": sayfa(siparisler),
      "/stores/m1": magaza,
      "/stores/m2/dashboard": { ...ozet, totalPackages: 99 },
      "/stores/m2/orders": sayfa([]),
      "/stores/m2": { ...magaza, id: "m2", name: "İkinci Mağaza" }
    });
    return panelAc(DashboardView);
  };
  const kart = (w, etiket) => w.findAll("article, a.card").find((k) => k.text().includes(etiket));

  it("panel, mağaza ve son 6 sipariş birlikte istenir; kartlar değerleri gösterir", async () => {
    const { w } = await panel();
    expect(api.get).toHaveBeenCalledWith("/stores/m1/dashboard");
    expect(api.get).toHaveBeenCalledWith("/stores/m1");
    expect(api.get).toHaveBeenCalledWith("/stores/m1/orders?pageSize=6");
    expect(kart(w, "Toplam ciro").text()).toContain("₺12.345,00");
    expect(kart(w, "Toplam paket").text()).toContain("40");
    expect(kart(w, "Yayındaki ürün").text()).toContain("12");
    expect(w.text()).toContain("İlk Mağaza");
  });

  it("bekleyen paket, açık destek ve azalan stok varsa uyarı tonunda, yoksa nötr gösterilir", async () => {
    const { w } = await panel();
    expect(kart(w, "Bekleyen paket").find("p.text-xl").classes()).toContain("text-amber-700");
    expect(kart(w, "Açık destek talebi").find("p.text-xl").classes()).toContain("text-ink-900");
    expect(kart(w, "Azalan stok").find("p.text-xl").classes()).toContain("text-amber-700");
  });

  it("mağaza aktif değilse satışa kapalı uyarısı ve durumu yazılır; aktifse uyarı yoktur", async () => {
    const a = await panel({ magaza: { id: "m1", slug: "ilk", name: "İlk", status: "pending" } });
    expect(a.w.text()).toContain("Mağazanız satışa kapalı");
    expect(a.w.text()).toContain("Onay bekliyor");
    temizle();
    const b = await panel();
    expect(b.w.text()).not.toContain("satışa kapalı");
  });

  it("son 7 gün toplamı ve önceki haftaya göre eğilim yazılır; ölçüt 'Ciro'ya geçince para birimiyle hesaplanır", async () => {
    const { w } = await panel();
    const ozetSatiri = () => w.find("section.card p.mt-0\\.5").text();
    expect(ozetSatiri()).toContain("14 paket");
    expect(ozetSatiri()).toContain("+%100");
    const ciro = w.findAll("button[aria-pressed]").find((b) => b.text() === "Ciro");
    await ciro.trigger("click");
    expect(ciro.attributes("aria-pressed")).toBe("true");
    expect(ozetSatiri()).toContain("₺1.050,00");
    expect(ozetSatiri()).toContain("+%50");
  });

  it("ciro metin olarak gelse de (BIGINT) sayı gibi toplanır, yan yana eklenmez", async () => {
    const { w } = await panel({ ozet: { ...OZET, last14Days: gunler(() => 0, () => "100") } });
    await w.findAll("button[aria-pressed]").find((b) => b.text() === "Ciro").trigger("click");
    expect(w.find("section.card p.mt-0\\.5").text()).toContain("₺7,00");
  });

  it("düşüşte eğilim eksi ve kırmızıdır; önceki hafta sıfırsa ya da 14 günden az veri varsa eğilim gösterilmez", async () => {
    const a = await panel({ ozet: { ...OZET, last14Days: gunler((i) => (i < 7 ? 4 : 1), () => "0") } });
    const rozet = a.w.find("section.card p.mt-0\\.5 span.rounded-full");
    expect(rozet.text()).toBe("−%75");
    expect(rozet.classes()).toContain("text-red-700");
    temizle();
    const b = await panel({ ozet: { ...OZET, last14Days: gunler((i) => (i < 7 ? 0 : 3), () => "0") } });
    expect(b.w.find("section.card p.mt-0\\.5 span.rounded-full").exists()).toBe(false);
    temizle();
    const c = await panel({ ozet: { ...OZET, last14Days: OZET.last14Days.slice(0, 10) } });
    expect(c.w.find("section.card p.mt-0\\.5 span.rounded-full").exists()).toBe(false);
  });

  it("son siparişler sipariş ayrıntısına bağlanır; sipariş yoksa boş durum yazılır", async () => {
    const a = await panel({ siparisler: [paket("D-1"), paket("D-2", { status: "delivered" })] });
    expect(a.w.text()).toContain("D-1");
    expect(a.w.text()).toContain("Teslim edildi");
    expect(a.w.text()).toContain("₺500,00");
    temizle();
    const b = await panel({ siparisler: [] });
    expect(b.w.text()).toContain("Henüz sipariş yok.");
  });

  it("panel ekranındayken başka mağazaya geçilince o mağazanın verisi yüklenir", async () => {
    const { w, yonlendirici } = await panel();
    yonlendirici.currentRoute.value.params.storeSlug = "ikinci";
    await flushPromises();
    expect(api.get).toHaveBeenCalledWith("/stores/m2/dashboard");
    expect(kart(w, "Toplam paket").text()).toContain("99");
    expect(w.text()).toContain("İkinci Mağaza");
  });
});

describe("Çizgi grafik", () => {
  const grafik = (seri, bicim) => {
    const w = mount(CizgiGrafik, { props: { seri, ...(bicim ? { bicim } : {}) }, attachTo: document.body });
    return w;
  };

  it("veri yoksa 'Gösterilecek veri yok.' yazılır", () => {
    const w = grafik([]);
    expect(w.text()).toContain("Gösterilecek veri yok.");
    w.unmount();
  });

  it("her gün için tarih ve biçimlenmiş değerle erişilebilir bir değme alanı vardır", () => {
    const w = grafik(
      [
        { date: "2026-03-01", deger: 5 },
        { date: "2026-03-02", deger: 10 }
      ],
      (d) => `${d} paket`
    );
    const alanlar = w.findAll("button");
    expect(alanlar).toHaveLength(2);
    expect(alanlar[1].attributes("aria-label")).toMatch(/^02 Mar\.?: 10 paket$/);
    w.unmount();
  });

  it("üstüne gelince ya da odaklanınca o günün değeri kutuda gösterilir; ayrılınca kaybolur", async () => {
    const w = grafik([
      { date: "2026-03-01", deger: 5 },
      { date: "2026-03-02", deger: 10 }
    ]);
    await w.findAll("button")[0].trigger("mouseenter");
    expect(w.find(".pointer-events-none.absolute").text()).toContain("5");
    await w.findAll("button")[0].trigger("mouseleave");
    expect(w.find(".pointer-events-none.absolute").exists()).toBe(false);
    await w.findAll("button")[1].trigger("focus");
    expect(w.find(".pointer-events-none.absolute").text()).toContain("10");
    await w.findAll("button")[1].trigger("blur");
    expect(w.find(".pointer-events-none.absolute").exists()).toBe(false);
    w.unmount();
  });

  it("hepsi sıfır, metin ya da tek günlük veri çizimi bozmaz (NaN üretmez); en yüksek değer en üstte durur", () => {
    const sifir = grafik([
      { date: "2026-03-01", deger: 0 },
      { date: "2026-03-02", deger: 0 }
    ]);
    expect(sifir.html()).not.toContain("NaN");
    sifir.unmount();
    const tek = grafik([{ date: "2026-03-01", deger: "7" }]);
    expect(tek.html()).not.toContain("NaN");
    expect(tek.findAll("path")[1].attributes("d")).toBe("M300.0,10.0");
    tek.unmount();
    const iki = grafik([
      { date: "2026-03-01", deger: "0" },
      { date: "2026-03-02", deger: "8" }
    ]);
    expect(iki.findAll("path")[1].attributes("d")).toBe("M0.0,190.0 L600.0,10.0");
    iki.unmount();
  });

  it("aynı sayfadaki iki grafiğin dolgu kimliği çakışmaz ve her çizim kendi dolgusunu kullanır", () => {
    const seri = [{ date: "2026-03-01", deger: 1 }];
    const w = mount({ components: { CizgiGrafik }, data: () => ({ seri }), template: "<div><CizgiGrafik :seri='seri' /><CizgiGrafik :seri='seri' /></div>" });
    const kimlikler = w.findAll("linearGradient").map((g) => g.attributes("id"));
    expect(new Set(kimlikler).size).toBe(2);
    const dolgular = w.findAll("svg").map((s) => s.findAll("path")[0].attributes("fill"));
    expect(dolgular).toEqual(kimlikler.map((k) => `url(#${k})`));
    w.unmount();
  });
});

describe("Karşılama kartı", () => {
  const kart = async (saat, kullanici = SAHIP) => {
    vi.useFakeTimers({ toFake: ["Date"] });
    vi.setSystemTime(new Date(2026, 2, 10, saat, 0, 0));
    return ac(KarsilamaKarti, { props: { baglam: "İlk Mağaza" }, kullanici });
  };

  it("saate göre selam verir", async () => {
    for (const [saat, selam] of [
      [3, "İyi geceler"],
      [9, "Günaydın"],
      [14, "İyi günler"],
      [21, "İyi akşamlar"]
    ]) {
      const { w } = await kart(saat);
      expect(w.text()).toContain(selam);
      temizle();
    }
  });

  it("adın ilk iki parçasının baş harflerini Türkçe büyük harfle yazar; bağlam satırını gösterir", async () => {
    const { w } = await kart(10, { ...SAHIP, fullName: "ilkay şahin demir" });
    expect(w.find("span.size-14").text()).toBe("İŞ");
    expect(w.text()).toContain("İlk Mağaza");
  });
});

describe("Mağaza siparişleri", () => {
  const paket = (no, items) => ({
    packageId: `pk-${no}`,
    orderNumber: no,
    customerName: "Ali V.",
    placedAt: "2026-03-10T10:00:00Z",
    status: "pending",
    subtotal: para(50000),
    items: items ?? [{ productId: "p1", name: "Klavye", quantity: 1 }]
  });
  const liste = (items = [paket("D-1")]) => {
    yanitla(api, { "/stores/m1/orders": sayfa(items, { pages: 3, total: 50 }) });
    return panelAc(OrdersView);
  };
  const son = () => api.get.mock.calls.at(-1)[0];

  it("ilk açılışta yalnızca sayfa numarasıyla istenir", async () => {
    await liste();
    expect(son()).toBe("/stores/m1/orders?page=1");
  });

  it("durum ve tarih süzgeci sayfayı başa alıp yeniden ister; Temizle hepsini sıfırlar", async () => {
    const { w } = await liste();
    w.findComponent(PaginationBar).vm.$emit("change", 3);
    await flushPromises();
    expect(son()).toBe("/stores/m1/orders?page=3");
    await w.find("select[aria-label='Durum']").setValue("shipped");
    await flushPromises();
    expect(son()).toBe("/stores/m1/orders?status=shipped&page=1");
    await w.find("input[aria-label='Başlangıç']").setValue("2026-03-01");
    await w.find("input[aria-label='Bitiş']").setValue("2026-03-31");
    await flushPromises();
    expect(son()).toBe("/stores/m1/orders?status=shipped&from=2026-03-01&to=2026-03-31&page=1");
    await w.findAll("button").find((b) => b.text() === "Temizle").trigger("click");
    await flushPromises();
    expect(son()).toBe("/stores/m1/orders?page=1");
  });

  it("arama yazarken 350 ms bekler ve tek istek atar", async () => {
    const { w } = await liste();
    vi.useFakeTimers();
    const once = api.get.mock.calls.length;
    await w.find("input[type=search]").setValue("D-");
    await w.find("input[type=search]").setValue("D-12");
    await vi.advanceTimersByTimeAsync(349);
    expect(api.get.mock.calls.length).toBe(once);
    await vi.advanceTimersByTimeAsync(1);
    expect(api.get.mock.calls.length).toBe(once + 1);
    expect(son()).toBe("/stores/m1/orders?q=D-12&page=1");
  });

  it("satıra tıklamak sipariş ayrıntısına götürür; ikiden fazla kalemde kalanı sayı olarak yazar", async () => {
    const { w, yonlendirici } = await liste([
      paket("D-7", [
        { productId: "p1", name: "Klavye", quantity: 1 },
        { productId: "p2", name: "Fare", quantity: 2 },
        { productId: "p3", name: "Kablo", quantity: 1 },
        { productId: "p4", name: "Hub", quantity: 1 }
      ])
    ]);
    expect(w.text()).toContain("Fare × 2");
    expect(w.text()).not.toContain("Kablo");
    expect(w.text()).toContain("+2 ürün daha");
    await w.find("tbody tr").trigger("click");
    expect(yonlendirici.push).toHaveBeenCalledWith({ name: "store-order", params: { storeSlug: "ilk", orderNo: "D-7" } });
  });

  it("sipariş numarası gerçek bir bağlantıdır (klavyeyle açılır); ona basınca satır ayrıca yönlendirmez", async () => {
    const { w, yonlendirici } = await liste();
    const bag = w.findAllComponents(RouterLink).find((b) => b.text() === "D-1");
    expect(bag).toBeTruthy();
    expect(bag.props("to")).toEqual({ name: "store-order", params: { storeSlug: "ilk", orderNo: "D-1" } });
    await bag.trigger("click");
    expect(yonlendirici.push).not.toHaveBeenCalled();
  });

  it("sipariş yoksa boş durum yazılır", async () => {
    const { w } = await liste([]);
    expect(w.text()).toContain("Sipariş bulunamadı");
  });
});

describe("Mağaza ürünleri", () => {
  const urun = (id, ek = {}) => ({ id, name: `Ürün ${id}`, sku: `SKU-${id}`, categoryName: "Klavye", price: para(100000), stock: 10, status: "active", imageUrl: null, hasOrders: false, ...ek });
  const liste = (items = [urun("p1")]) => {
    yanitla(api, { "/stores/m1/products": sayfa(items) });
    return panelAc(ProductsView);
  };
  const dugme = (w, metin) => w.findAll("button").find((b) => b.text() === metin);

  it("liste: fiyat, kategori (yoksa tire), 3 ve altı stok vurgulu", async () => {
    const { w } = await liste([urun("p1", { stock: 3 }), urun("p2", { categoryName: null, stock: 4 })]);
    expect(api.get).toHaveBeenCalledWith("/stores/m1/products?page=1");
    const satirlar = w.findAll("tbody tr");
    expect(satirlar[0].text()).toContain("₺1.000,00");
    expect(satirlar[0].find("span.text-amber-700").text()).toBe("3");
    expect(satirlar[1].text()).toContain("—");
    expect(satirlar[1].find("span.text-amber-700").exists()).toBe(false);
  });

  it("'Yayınla'ya art arda iki kez basılınca tek istek gider; sürerken düğme kapalı, bitince açılır", async () => {
    const { w } = await liste([urun("p1", { status: "draft" })]);
    let bitir;
    api.patch.mockImplementation(() => new Promise((r) => { bitir = () => r({}); }));
    const d = dugme(w, "Yayınla");
    d.element.click();
    d.element.click();
    await flushPromises();
    expect(api.patch).toHaveBeenCalledTimes(1);
    expect(dugme(w, "Yayınla").element.disabled).toBe(true);
    bitir();
    await flushPromises();
    expect(dugme(w, "Yayınla").element.disabled).toBe(false);
  });

  it("taslak ürün yayına alınır, yayındaki ürün taslağa çekilir; liste yenilenir", async () => {
    api.patch.mockResolvedValue({});
    const { w, pinia } = await liste([urun("p1", { status: "draft" }), urun("p2")]);
    await dugme(w, "Yayınla").trigger("click");
    await flushPromises();
    expect(api.patch).toHaveBeenCalledWith("/stores/m1/products/p1/status", { status: "active" });
    expect(sonToast(pinia).message).toBe("Ürün yayına alındı.");
    await dugme(w, "Yayından kaldır").trigger("click");
    await flushPromises();
    expect(api.patch).toHaveBeenCalledWith("/stores/m1/products/p2/status", { status: "draft" });
    expect(sonToast(pinia).message).toBe("Ürün durumu güncellendi.");
  });

  it("durum değiştirme hatası bildirilir", async () => {
    api.patch.mockRejectedValue(hata("Görseli olmayan ürün yayınlanamaz."));
    const { w, pinia } = await liste([urun("p1", { status: "draft" })]);
    await dugme(w, "Yayınla").trigger("click");
    await flushPromises();
    expect(sonToast(pinia)).toMatchObject({ tone: "error", message: "Görseli olmayan ürün yayınlanamaz." });
  });

  it("silmeden önce sorulur: siparişte geçen ürün arşive alınacağı, geçmeyen kalıcı silineceği söylenir", async () => {
    const { w } = await liste([urun("p1", { hasOrders: true }), urun("p2")]);
    await w.findAll("tbody tr")[0].findAll("button").find((b) => b.text() === "Sil").trigger("click");
    expect(w.text()).toContain("Silinmez, arşive alınır.");
    await dugme(w, "Vazgeç").trigger("click");
    expect(w.text()).not.toContain("Ürün silinsin mi?");
    await w.findAll("tbody tr")[1].findAll("button").find((b) => b.text() === "Sil").trigger("click");
    expect(w.text()).toContain("Ürün kalıcı olarak silinecek.");
    expect(api.delete).not.toHaveBeenCalled();
  });

  it("onaylanınca silinir, sunucunun mesajı gösterilir ve liste yenilenir; hata olursa pencere açık kalır", async () => {
    api.delete.mockResolvedValueOnce({ message: "Ürün arşive alındı." }).mockRejectedValueOnce(hata("Silinemedi."));
    const { w, pinia } = await liste([urun("p1")]);
    await dugme(w, "Sil").trigger("click");
    const once = api.get.mock.calls.length;
    await dugme(w, "Devam et").trigger("click");
    await flushPromises();
    expect(api.delete).toHaveBeenCalledWith("/stores/m1/products/p1");
    expect(sonToast(pinia).message).toBe("Ürün arşive alındı.");
    expect(api.get.mock.calls.length).toBe(once + 1);
    expect(w.text()).not.toContain("Ürün silinsin mi?");
    await dugme(w, "Sil").trigger("click");
    await dugme(w, "Devam et").trigger("click");
    await flushPromises();
    expect(sonToast(pinia)).toMatchObject({ tone: "error", message: "Silinemedi." });
    expect(w.text()).toContain("Ürün silinsin mi?");
  });

  it("durum süzgeci ve gecikmeli arama doğru isteği atar", async () => {
    const { w } = await liste();
    await w.find("select[aria-label='Durum']").setValue("archived");
    await flushPromises();
    expect(api.get.mock.calls.at(-1)[0]).toBe("/stores/m1/products?status=archived&page=1");
    vi.useFakeTimers();
    await w.find("input[type=search]").setValue("klavye");
    await vi.advanceTimersByTimeAsync(350);
    expect(api.get.mock.calls.at(-1)[0]).toBe("/stores/m1/products?q=klavye&status=archived&page=1");
  });

  const kutu = (w, ad) => w.find(`input[aria-label='${ad}']`);

  it("toplu fiyat: seçilenler onaydan sonra tek istekle gider, arşivdeki seçilemez, seçim sıfırlanır", async () => {
    api.post.mockResolvedValue({ message: "2 ürünün fiyatı güncellendi." });
    const { w, pinia } = await liste([urun("p1", { price: para(1999) }), urun("p2"), urun("p3", { status: "archived" })]);
    expect(kutu(w, "Ürün p3 ürününü seç").element.disabled).toBe(true);
    await kutu(w, "Bu sayfadaki ürünlerin hepsini seç").setValue(true);
    expect(w.text()).toContain("2 ürün seçili");
    const form = w.find("form[aria-label='Toplu fiyat']");
    await form.find("input").setValue("-12,5");
    expect(form.text()).toContain("₺19,99 → ₺17,49");
    await form.trigger("submit");
    expect(api.post).not.toHaveBeenCalled();
    await dugme(w, "Fiyatları değiştir").trigger("click");
    await flushPromises();
    expect(api.post).toHaveBeenCalledWith("/stores/m1/products/bulk-price", { productIds: ["p1", "p2"], percent: "-12,5" });
    expect(sonToast(pinia).message).toBe("2 ürünün fiyatı güncellendi.");
    expect(w.text()).not.toContain("ürün seçili");
  });

  it.each(["", "0", "-95", "201", "abc", "1,234"])("toplu fiyat: geçersiz oran '%s' uygulanamaz", async (deger) => {
    const { w } = await liste();
    await kutu(w, "Ürün p1 ürününü seç").setValue(true);
    await w.find("form[aria-label='Toplu fiyat'] input").setValue(deger);
    expect(dugme(w, "Uygula").element.disabled).toBe(true);
  });

  it("toplu fiyat: hata olursa seçim korunur; süzgeç değişince görünmeyen ürün seçili kalmaz", async () => {
    api.post.mockRejectedValue(hata("Seçilen ürünlerden biri bulunamadı."));
    const { w, pinia } = await liste();
    await kutu(w, "Ürün p1 ürününü seç").setValue(true);
    await w.find("form[aria-label='Toplu fiyat'] input").setValue("10");
    await w.find("form[aria-label='Toplu fiyat']").trigger("submit");
    await dugme(w, "Fiyatları değiştir").trigger("click");
    await flushPromises();
    expect(sonToast(pinia)).toMatchObject({ tone: "error" });
    expect(w.text()).toContain("1 ürün seçili");
    await w.find("select[aria-label='Durum']").setValue("draft");
    await flushPromises();
    expect(w.text()).not.toContain("ürün seçili");
  });

  it("ürün yoksa ilk ürünü ekleme çağrısı çıkar", async () => {
    const { w } = await liste([]);
    expect(w.text()).toContain("Ürün bulunamadı");
    expect(w.text()).toContain("Ürün ekle");
  });
});

describe("Mağaza yorumları", () => {
  const yorum = (id, ek = {}) => ({ id, rating: 4, authorName: "Ayşe Y.", verifiedPurchase: false, createdAt: "2026-03-01T10:00:00Z", productName: "Klavye", body: `Yorum ${id}`, storeReply: null, ...ek });
  const liste = (items = [yorum("r1")]) => {
    yanitla(api, { "/stores/m1/reviews": sayfa(items) });
    return panelAc(ReviewsView);
  };

  it("yanıtsız yorumda kutu boş ve düğme kapalıdır; yanıtlı yorumda mevcut yanıt kutuya gelir", async () => {
    const { w } = await liste([yorum("r1"), yorum("r2", { storeReply: { body: "Teşekkürler" }, verifiedPurchase: true })]);
    expect(api.get).toHaveBeenCalledWith("/stores/m1/reviews?page=1");
    const formlar = w.findAll("form");
    expect(formlar[0].find("button").text()).toBe("Yanıtla");
    expect(formlar[0].find("button").attributes("disabled")).toBeDefined();
    expect(w.find("#yanit-r2").element.value).toBe("Teşekkürler");
    expect(formlar[1].find("button").text()).toBe("Yanıtı güncelle");
    expect(w.text()).toContain("Satın aldı");
  });

  it("yanıt gönderilir, bildirilir ve liste yenilenir", async () => {
    api.post.mockResolvedValue({});
    const { w, pinia } = await liste();
    await w.find("#yanit-r1").setValue("İlginiz için teşekkürler.");
    const once = api.get.mock.calls.length;
    await w.find("form").trigger("submit");
    await flushPromises();
    expect(api.get.mock.calls.length).toBe(once + 1);
    expect(api.post).toHaveBeenCalledWith("/stores/m1/reviews/r1/reply", { body: "İlginiz için teşekkürler." });
    expect(sonToast(pinia).message).toBe("Mağaza yanıtı kaydedildi.");
  });

  it("yanıt gönderilemezse hata bildirilir ve yazı kaybolmaz", async () => {
    api.post.mockRejectedValue(hata("Yanıt çok uzun."));
    const { w, pinia } = await liste();
    await w.find("#yanit-r1").setValue("Uzun yanıt");
    await w.find("form").trigger("submit");
    await flushPromises();
    expect(sonToast(pinia)).toMatchObject({ tone: "error", message: "Yanıt çok uzun." });
    expect(w.find("#yanit-r1").element.value).toBe("Uzun yanıt");
  });

  it("yanıt durumu süzgeci ilk sayfadan yeniden ister", async () => {
    yanitla(api, { "/stores/m1/reviews": sayfa([yorum("r1")], { pages: 3, total: 30 }) });
    const { w } = await panelAc(ReviewsView);
    w.findComponent(PaginationBar).vm.$emit("change", 2);
    await flushPromises();
    expect(api.get.mock.calls.at(-1)[0]).toBe("/stores/m1/reviews?page=2");
    await w.find("select[aria-label='Yanıt durumu']").setValue("false");
    await flushPromises();
    expect(api.get.mock.calls.at(-1)[0]).toBe("/stores/m1/reviews?replied=false&page=1");
  });

  it("yükleme hatası mesajla gösterilir; 'Yeniden dene' tekrar ister", async () => {
    api.get.mockRejectedValueOnce(hata("Sunucu yanıt vermedi.")).mockResolvedValueOnce(sayfa([yorum("r1")]));
    const { w } = await panelAc(ReviewsView);
    expect(w.find("[role=alert]").text()).toContain("Sunucu yanıt vermedi.");
    await w.findAll("button").find((b) => b.text() === "Yeniden dene").trigger("click");
    await flushPromises();
    expect(w.text()).toContain("Yorum r1");
  });

  it("yorum yoksa boş durum yazılır", async () => {
    const { w } = await liste([]);
    expect(w.text()).toContain("Gösterilecek yorum yok");
  });
});

describe("Mağaza medya ekranı", () => {
  it("medya kütüphanesini bu mağazanın adresiyle açar", async () => {
    api.get.mockResolvedValue({ items: [], total: 0, page: 1, pages: 1, usage: { bytes: 0, limitBytes: 1 } });
    const { w } = await panelAc(MediaView);
    expect(w.findComponent(MedyaKutuphanesi).props("base")).toBe("/stores/m1/media");
  });
});
