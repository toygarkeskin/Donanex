// @vitest-environment jsdom
import { describe, it, expect, beforeEach, afterEach, vi } from "vitest";
import { flushPromises } from "@vue/test-utils";
import { RouterLink } from "vue-router";

vi.mock("../src/lib/api", async (orijinal) => {
  const gercek = await orijinal();
  const cagri = vi.fn();
  const api = Object.assign(cagri, { get: vi.fn(), post: vi.fn(), put: vi.fn(), patch: vi.fn(), delete: vi.fn() });
  return { ...gercek, api, refreshAccessToken: vi.fn(() => Promise.resolve(null)), oturumIziVar: () => false };
});

import { api } from "../src/lib/api";
import { useToastStore } from "../src/stores/toast.js";
import OrdersView from "../src/views/admin/OrdersView.vue";
import AdminOrderDetailView from "../src/views/admin/OrderDetailView.vue";
import HeaderMenuView from "../src/views/admin/HeaderMenuView.vue";
import { ac, yanitla, para, temizle } from "./destek.js";

const YONETICI = { fullName: "Y", email: "y@x.test", roles: ["SYSTEM_ADMIN"], isSystemAdmin: true, stores: [] };
const toasts = () => useToastStore().items.map((i) => i.message);
const dugme = (w, ad) => w.findAll("button").find((b) => b.text() === ad);
const siparisIstegi = () => api.get.mock.calls.map((c) => c[0]).filter((y) => y.startsWith("/admin/orders")).at(-1);

beforeEach(() => {
  vi.clearAllMocks();
  vi.spyOn(console, "warn").mockImplementation(() => {});
  window.scrollTo = () => {};
});
afterEach(() => {
  vi.useRealTimers();
  temizle();
  vi.restoreAllMocks();
});

/* ---------------------------------------------------------------- siparişler */

const SIPARIS = (ek) => ({
  id: "o1", orderNumber: "DX-501", customerName: "Ada", customerEmail: "ada@x.test", userId: "u1",
  packages: [{}, {}], placedAt: "2026-11-01T10:00:00Z", status: "paid", total: para(250000), ...ek
});
function siparisler(items = [SIPARIS()], query = {}) {
  yanitla(api, { "/admin/orders": { items, total: items.length, page: 1, pages: 1 } });
  return ac(OrdersView, { kullanici: YONETICI, query });
}

describe("Yönetici: siparişler", () => {
  it("sipariş no, müşteri, paket sayısı ve tutar gösterilir; üyesiz sipariş 'misafir' işaretlenir", async () => {
    const { w } = await siparisler([SIPARIS(), SIPARIS({ id: "o2", orderNumber: "DX-502", userId: null })]);
    const satirlar = w.findAll("tbody tr").map((t) => t.text());
    expect(satirlar[0]).toContain("DX-501");
    expect(satirlar[0]).toContain("2.500,00");
    expect(satirlar[0]).not.toContain("misafir");
    expect(satirlar[1]).toContain("misafir");
  });

  it("satıra tıklamak sipariş ayrıntısına gider", async () => {
    const { w, yonlendirici } = await siparisler();
    await w.find("tbody tr").trigger("click");
    expect(yonlendirici.push).toHaveBeenCalledWith({ name: "admin-order", params: { orderNo: "DX-501" } });
  });

  it("sipariş numarası gerçek bir bağlantıdır (klavyeyle açılır); ona basınca satır ayrıca yönlendirmez", async () => {
    const { w, yonlendirici } = await siparisler();
    const bag = w.findAllComponents(RouterLink).find((b) => b.text() === "DX-501");
    expect(bag).toBeTruthy();
    expect(bag.props("to")).toEqual({ name: "admin-order", params: { orderNo: "DX-501" } });
    await bag.trigger("click");
    // .stop olmasaydı satırın tıklaması da çalışıp router.push çağırırdı (çift yönlendirme).
    expect(yonlendirici.push).not.toHaveBeenCalled();
  });

  it("sipariş yoksa boş durum çıkar", async () => {
    expect((await siparisler([])).w.text()).toContain("Sipariş bulunamadı");
  });

  it("adres sorgusundaki ?durum= ilk yüklemede süzgeç olur", async () => {
    await siparisler([SIPARIS()], { durum: "pending_payment" });
    expect(api.get.mock.calls[0][0]).toContain("status=pending_payment");
  });

  it("tarih aralığı ve durum süzgeci sorguya yazılır; 'Temizle' hepsini sıfırlar", async () => {
    const { w } = await siparisler();
    await w.find("select[aria-label='Durum']").setValue("paid");
    await w.find("input[aria-label='Başlangıç']").setValue("2026-11-01");
    await w.find("input[aria-label='Bitiş']").setValue("2026-11-30");
    await flushPromises();
    expect(siparisIstegi()).toContain("status=paid");
    expect(siparisIstegi()).toContain("from=2026-11-01");
    expect(siparisIstegi()).toContain("to=2026-11-30");
    await dugme(w, "Temizle").trigger("click");
    await flushPromises();
    expect(siparisIstegi()).not.toContain("status=");
    expect(siparisIstegi()).not.toContain("from=");
  });

  it("arama 350 ms bekletilir", async () => {
    const { w } = await siparisler();
    vi.useFakeTimers({ toFake: ["setTimeout", "clearTimeout"] });
    const once = api.get.mock.calls.length;
    await w.find("input[type=search]").setValue("DX-5");
    vi.advanceTimersByTime(300);
    expect(api.get.mock.calls.length).toBe(once);
    vi.advanceTimersByTime(60);
    vi.useRealTimers();
    await flushPromises();
    expect(siparisIstegi()).toContain("q=DX-5");
  });
});

/* -------------------------------------------------------- sipariş ayrıntısı */

const DETAY = (ek) => ({
  orderNumber: "DX-501", placedAt: "2026-11-01T10:00:00Z", status: "paid", total: para(250000), userId: "u1", note: "",
  contactFullName: "Ada Lovelace", contactEmail: "ada@x.test", contactPhone: "5551112233",
  shippingAddress: { line: "Çiçek Sok 5", district: "Bornova", city: "İzmir" },
  packages: [], payments: [], ...ek
});
function detay(o = DETAY()) {
  yanitla(api, { "/admin/orders/DX-501": o });
  return ac(AdminOrderDetailView, { params: { orderNo: "DX-501" }, kullanici: YONETICI });
}

describe("Yönetici: sipariş ayrıntısı", () => {
  it("müşteri ve teslimat bilgisi gösterilir; misafir siparişi ve not yalnız ilgili durumda çıkar", async () => {
    const { w } = await detay(DETAY({ userId: null, note: "Kapıya bırakın" }));
    for (const p of ["Ada Lovelace", "5551112233", "Bornova / İzmir", "Misafir siparişi", "Kapıya bırakın"]) expect(w.text()).toContain(p);
    const sade = await detay();
    expect(sade.w.text()).not.toContain("Misafir siparişi");
    expect(sade.w.text()).not.toContain("Sipariş notu");
  });

  it("ödeme denemesi yoksa bunu söyler; başarılı ve başarısız denemeler ayrışır", async () => {
    const yok = await detay();
    expect(yok.w.text()).toContain("Ödeme denemesi yok.");
    const { w } = await detay(DETAY({ payments: [
      { reference: "PAY-1", status: "failed", amount: para(250000), provider: "iyzico", createdAt: "2026-11-01T10:00:00Z" },
      { reference: "PAY-2", status: "succeeded", amount: para(250000), provider: "iyzico", createdAt: "2026-11-01T10:05:00Z" }
    ] }));
    const li = w.findAll("aside li");
    expect(li[0].text()).toContain("Başarısız");
    expect(li[0].find("p").classes()).toContain("text-red-700");
    expect(li[1].text()).toContain("Başarılı");
    expect(li[1].find("p").classes()).toContain("text-emerald-700");
  });
});

/* ------------------------------------------------------------------ üst menü */

const MENU = [{ label: "Ürünler", href: "/urunler", icon: "urunler" }, { label: "Mağazalar", href: "/magazalar", icon: "magaza" }];
function menu({ version = 0, status = "draft", links = MENU, revisions = [] } = {}) {
  yanitla(api, {
    "/admin/site-settings/header": { setting: { version, status, data: { links } }, revisions },
    "/site-settings/header": { data: { links: MENU } }
  });
  return ac(HeaderMenuView, { kullanici: YONETICI });
}
const etiketler = (w) => w.findAll("input[aria-label^='Etiket ']").map((i) => i.element.value);

describe("Yönetici: üst menü", () => {
  it("kayıt yoksa varsayılan menü gelir (sürüm yazılmaz); kayıt varsa kayıtlı menü ve sürüm gelir", async () => {
    const v = await menu();
    expect(etiketler(v.w).length).toBeGreaterThan(0);
    expect(v.w.text()).not.toContain("· sürüm");
    const k = await menu({ version: 5, status: "published" });
    expect(etiketler(k.w)).toEqual(["Ürünler", "Mağazalar"]);
    expect(k.w.text()).toContain("· sürüm 5");
    expect(k.w.find("#mn-durum").element.value).toBe("published");
  });

  it("sıra değiştirilir; sınırlarda işlem yapmaz", async () => {
    const { w } = await menu({ version: 1 });
    await w.findAll("button[aria-label='Aşağı']")[0].trigger("click");
    expect(etiketler(w)).toEqual(["Mağazalar", "Ürünler"]);
    await w.findAll("button[aria-label='Yukarı']")[0].trigger("click");
    expect(etiketler(w)).toEqual(["Mağazalar", "Ürünler"]);
    await w.findAll("button[aria-label='Aşağı']")[1].trigger("click");
    expect(etiketler(w)).toEqual(["Mağazalar", "Ürünler"]);
  });

  it("son bağlantı silinemez; 8 bağlantıda ekleme düğmesi kaybolur", async () => {
    const tek = await menu({ version: 1, links: [MENU[0]] });
    expect(tek.w.findAll("button").filter((b) => b.text() === "Sil").every((b) => b.attributes("disabled") !== undefined)).toBe(true);
    const sekiz = await menu({ version: 1, links: Array.from({ length: 8 }, (_, i) => ({ label: `L${i}`, href: "/", icon: "urunler" })) });
    expect(sekiz.w.findAll("button").some((b) => b.text().includes("ekle"))).toBe(false);
  });

  it("ilk kayıtta sürüm gönderilmez; kayıtta sürüm ve durum gider; menü vitrin için yenilenir", async () => {
    const ilk = await menu();
    api.put.mockResolvedValue({});
    await ilk.w.find("form").trigger("submit");
    await flushPromises();
    expect(api.put.mock.calls[0][1].version).toBeUndefined();
    expect(toasts()).toContain("Taslak kaydedildi.");
    const { w } = await menu({ version: 5, status: "draft" });
    await w.find("#mn-durum").setValue("published");
    await w.find("form").trigger("submit");
    await flushPromises();
    expect(api.put.mock.calls.at(-1)[1]).toMatchObject({ version: 5, status: "published" });
    expect(api.put.mock.calls.at(-1)[1].data.links).toHaveLength(2);
    expect(toasts()).toContain("Menü yayında.");
    expect(api.get.mock.calls.map((c) => c[0])).toContain("/site-settings/header");
  });

  it("eşzamanlı değişiklikte güncel menü yeniden yüklenir; başka hatada yüklenmez", async () => {
    const { w } = await menu({ version: 5 });
    const say = () => api.get.mock.calls.filter((c) => c[0] === "/admin/site-settings/header").length;
    const once = say();
    api.put.mockRejectedValueOnce(new Error("Adres geçersiz."));
    await w.find("form").trigger("submit");
    await flushPromises();
    expect(say()).toBe(once);
    api.put.mockRejectedValueOnce(Object.assign(new Error("Menü siz düzenlerken değiştirildi."), { status: 409 }));
    await w.find("form").trigger("submit");
    await flushPromises();
    expect(say()).toBe(once + 1);
  });

  it("geçmiş sürüm ve varsayılan menü forma yüklenir, kaydedilmez", async () => {
    const rev = [{ version: 2, status: "published", createdAt: "2026-10-01T10:00:00Z", data: { links: [{ label: "Eski", href: "/eski", icon: "kargo" }] } }];
    const { w } = await menu({ version: 3, revisions: rev });
    await dugme(w, "Forma yükle").trigger("click");
    expect(etiketler(w)).toEqual(["Eski"]);
    await dugme(w, "Varsayılanı yükle").trigger("click");
    expect(etiketler(w)).not.toEqual(["Eski"]);
    expect(api.put).not.toHaveBeenCalled();
  });
});
