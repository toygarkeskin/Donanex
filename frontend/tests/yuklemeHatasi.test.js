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
import YuklemeHatasi from "../src/components/YuklemeHatasi.vue";
import { ac, yanitla, hata, para, temizle } from "./destek.js";

import StoresShop from "../src/views/shop/StoresView.vue";
import ProductsShop from "../src/views/shop/ProductsView.vue";
import HomeShop from "../src/views/shop/HomeView.vue";
import OrdersAccount from "../src/views/account/OrdersView.vue";
import FavoritesAccount from "../src/views/account/FavoritesView.vue";
import LoyaltyAccount from "../src/views/account/LoyaltyView.vue";
import AddressesAccount from "../src/views/account/AddressesView.vue";
import TicketsAccount from "../src/views/account/TicketsView.vue";
import OrderDetailAccount from "../src/views/account/OrderDetailView.vue";
import BannersAdmin from "../src/views/admin/BannersView.vue";
import BrandsAdmin from "../src/views/admin/BrandsView.vue";
import CategoriesAdmin from "../src/views/admin/CategoriesView.vue";
import DashboardAdmin from "../src/views/admin/DashboardView.vue";
import HeaderMenuAdmin from "../src/views/admin/HeaderMenuView.vue";
import MaintenanceAdmin from "../src/views/admin/MaintenanceView.vue";
import NewYearAdmin from "../src/views/admin/NewYearView.vue";
import OrderDetailAdmin from "../src/views/admin/OrderDetailView.vue";
import OrdersAdmin from "../src/views/admin/OrdersView.vue";
import PagesAdmin from "../src/views/admin/PagesView.vue";
import SiteSettingsAdmin from "../src/views/admin/SiteSettingsView.vue";
import StoresAdmin from "../src/views/admin/StoresView.vue";
import TicketsAdmin from "../src/views/admin/TicketsView.vue";
import UsersAdmin from "../src/views/admin/UsersView.vue";
import DashboardStore from "../src/views/store/DashboardView.vue";
import MembersStore from "../src/views/store/MembersView.vue";
import OrderDetailStore from "../src/views/store/OrderDetailView.vue";
import OrdersStore from "../src/views/store/OrdersView.vue";
import ProductFormStore from "../src/views/store/ProductFormView.vue";
import ProductsStore from "../src/views/store/ProductsView.vue";
import ReturnsStore from "../src/views/store/ReturnsView.vue";
import SettingsStore from "../src/views/store/SettingsView.vue";
import TicketsStore from "../src/views/store/TicketsView.vue";
import WarrantyStore from "../src/views/store/WarrantyView.vue";
import ForgotPassword from "../src/views/auth/ForgotPasswordView.vue";

/*
 * Yükleme hatası: istek düşünce sayfa boş/yanıltıcı kalmaz; sunucunun mesajı ve
 * "Yeniden dene" düğmesi çıkar, düğme yeniden istek atar, başarıda hata kalkar.
 */

const YONETICI = { id: "y1", fullName: "Yönetici", email: "y@donanex.test", roles: ["ADMIN"], isSystemAdmin: true, stores: [] };
const SAHIP = {
  id: "s1", fullName: "Sahip", email: "s@donanex.test", roles: ["STORE_OWNER"], isSystemAdmin: false,
  stores: [{ id: "m1", slug: "teknoloji-evi", name: "Teknoloji Evi" }]
};
const MAGAZA = { storeSlug: "teknoloji-evi" };
const LISTE = { items: [], total: 0, page: 1, pages: 1 };
const GUNLER = [];
const ADRES = { fullName: "Ada", phone: "5550000000", city: "İzmir", district: "Bornova", line: "Sok 1", postalCode: "35000" };

const SIPARIS = {
  id: "o1", orderNumber: "DX-1", placedAt: "2026-11-01T10:00:00Z", status: "paid", total: para(1000),
  discount: null, loyaltyDiscount: null, loyaltyPointsUsed: 0, note: "", customerName: "Ada", shippingAddress: ADRES, packages: [], payments: []
};
const PAKET = {
  packageId: "pk1", orderNumber: "DX-1", placedAt: "2026-11-01T10:00:00Z", status: "pending", orderStatus: "paid",
  subtotal: para(1000), total: para(1000), refunded: para(0), discount: null, couponCode: null, commissionBps: 1000,
  commission: para(100), payout: para(900), payoutStatus: "held", carrier: "", trackingNumber: "", trackingUrl: "",
  returns: [], warrantyClaims: [], risk: null, items: [], shippingAddress: ADRES
};
const AYAR = { setting: { version: 0, status: "draft", data: {} }, revisions: [] };

/* [ad, bileşen, ac seçenekleri, başarı yanıtı (tek nesne ya da yol tablosu), yeniden denemeden önce beklenen mesaj] */
const SAYFALAR = [
  ["vitrin: mağazalar", StoresShop, {}, LISTE],
  ["vitrin: ürünler", ProductsShop, {}, LISTE],
  ["vitrin: ana sayfa", HomeShop, {}, LISTE],
  ["hesap: siparişler", OrdersAccount, { kullanici: SAHIP }, LISTE],
  ["hesap: favoriler", FavoritesAccount, { kullanici: SAHIP }, LISTE],
  ["hesap: puanlar", LoyaltyAccount, { kullanici: SAHIP }, { balance: 0, items: [] }],
  ["hesap: adresler", AddressesAccount, { kullanici: SAHIP }, LISTE],
  ["hesap: talepler", TicketsAccount, { kullanici: SAHIP }, LISTE],
  ["hesap: sipariş ayrıntısı", OrderDetailAccount, { kullanici: SAHIP, params: { orderNo: "DX-1" } }, SIPARIS],
  ["yönetim: bannerlar", BannersAdmin, { kullanici: YONETICI }, LISTE],
  ["yönetim: markalar", BrandsAdmin, { kullanici: YONETICI }, LISTE],
  ["yönetim: kategoriler", CategoriesAdmin, { kullanici: YONETICI }, LISTE],
  ["yönetim: özet", DashboardAdmin, { kullanici: YONETICI }, {
    "/admin/dashboard": { paidVolume: para(0), totalOrders: 0, pendingPayment: 0, openTickets: 0, activeUsers: 0, activeStores: 0, pendingStores: 0, activeProducts: 0, last14Days: GUNLER },
    "/admin/orders": LISTE
  }],
  ["yönetim: üst menü", HeaderMenuAdmin, { kullanici: YONETICI }, AYAR],
  ["yönetim: bakım", MaintenanceAdmin, { kullanici: YONETICI }, AYAR],
  ["yönetim: yılbaşı", NewYearAdmin, { kullanici: YONETICI }, AYAR],
  ["yönetim: sipariş ayrıntısı", OrderDetailAdmin, { kullanici: YONETICI, params: { orderNo: "DX-1" } }, SIPARIS],
  ["yönetim: siparişler", OrdersAdmin, { kullanici: YONETICI }, LISTE],
  ["yönetim: sayfalar", PagesAdmin, { kullanici: YONETICI }, LISTE],
  ["yönetim: site ayarı", SiteSettingsAdmin, { kullanici: YONETICI }, AYAR],
  ["yönetim: mağazalar", StoresAdmin, { kullanici: YONETICI }, LISTE],
  ["yönetim: talepler", TicketsAdmin, { kullanici: YONETICI }, LISTE],
  ["yönetim: kullanıcılar", UsersAdmin, { kullanici: YONETICI }, LISTE],
  ["mağaza: özet", DashboardStore, { kullanici: SAHIP, params: MAGAZA }, {
    "/stores/m1/dashboard": { revenue: para(0), pendingPackages: 0, preparingPackages: 0, openTickets: 0, activeProducts: 0, draftProducts: 0, lowStock: 0, totalPackages: 0, last14Days: GUNLER },
    "/stores/m1/orders": LISTE,
    "/stores/m1": { id: "m1", slug: "teknoloji-evi", name: "Teknoloji Evi", status: "active" }
  }],
  ["mağaza: çalışanlar", MembersStore, { kullanici: SAHIP, params: MAGAZA }, LISTE],
  ["mağaza: sipariş ayrıntısı", OrderDetailStore, { kullanici: SAHIP, params: { ...MAGAZA, orderNo: "DX-1" } }, PAKET],
  ["mağaza: siparişler", OrdersStore, { kullanici: SAHIP, params: MAGAZA }, LISTE],
  ["mağaza: ürün formu (düzenleme)", ProductFormStore, { kullanici: SAHIP, params: { ...MAGAZA, productId: "p1" } }, {
    "/categories": LISTE, "/brands": LISTE,
    "/stores/m1/products/p1/": LISTE,
    "/stores/m1/products/p1": { id: "p1", name: "SSD", description: "d", price: para(1000), stock: 1, imageUrl: "", galleryUrls: [], status: "active" }
  }],
  ["mağaza: ürünler", ProductsStore, { kullanici: SAHIP, params: MAGAZA }, LISTE],
  ["mağaza: iadeler", ReturnsStore, { kullanici: SAHIP, params: MAGAZA }, LISTE],
  ["mağaza: ayarlar", SettingsStore, { kullanici: SAHIP, params: MAGAZA }, { id: "m1", name: "Teknoloji Evi", description: "d", contactEmail: "a@b.test", phone: "5550000000", status: "active", slug: "teknoloji-evi" }],
  ["mağaza: talepler", TicketsStore, { kullanici: SAHIP, params: MAGAZA }, LISTE],
  ["mağaza: garanti", WarrantyStore, { kullanici: SAHIP, params: MAGAZA }, LISTE]
];

const yenidenDene = (w) => w.findAll("button").find((b) => b.text() === "Yeniden dene");
const MESAJ = "Sunucuya ulaşılamadı (deneme)";

function basariyaCevir(basari) {
  if ("items" in basari || !Object.values(basari).every((v) => v && typeof v === "object" && !Array.isArray(v)) || !Object.keys(basari).some((k) => k.startsWith("/"))) {
    api.get.mockReset();
    api.get.mockResolvedValue(basari);
  } else {
    api.get.mockReset();
    yanitla(api, Object.fromEntries(Object.entries(basari).sort(([a], [b]) => b.length - a.length)));
  }
}

beforeEach(() => {
  vi.clearAllMocks();
  vi.spyOn(console, "warn").mockImplementation(() => {});
  window.scrollTo = () => {};
});
afterEach(() => {
  temizle();
  vi.restoreAllMocks();
});

describe("Yükleme hatası: sayfalar sessiz kalmaz", () => {
  it.each(SAYFALAR)("%s: hata görünür, Yeniden dene yeniden ister, başarıda hata kalkar", async (_ad, bilesen, secenek, basari) => {
    api.get.mockRejectedValue(hata(MESAJ));
    const { w } = await ac(bilesen, secenek);
    expect(w.text()).toContain(MESAJ);
    expect(w.find("[role=alert]").exists()).toBe(true);
    const dugme = yenidenDene(w);
    expect(dugme).toBeDefined();

    // hâlâ düşüyorsa hata durur (ve yeniden istek atılmıştır)
    const once = api.get.mock.calls.length;
    await dugme.trigger("click");
    await flushPromises();
    expect(api.get.mock.calls.length).toBeGreaterThan(once);
    expect(w.text()).toContain(MESAJ);

    // sunucu düzelince bir sonraki deneme hatayı temizler
    basariyaCevir(basari);
    await yenidenDene(w).trigger("click");
    await flushPromises();
    expect(w.text()).not.toContain(MESAJ);
    expect(w.findComponent(YuklemeHatasi).exists()).toBe(false);
  });

  it("mesajı olmayan hata için sayfanın kendi Türkçe yedek metni gösterilir", async () => {
    api.get.mockRejectedValue(new Error(""));
    const { w } = await ac(OrdersAccount, { kullanici: SAHIP });
    expect(w.text()).toContain("Siparişleriniz yüklenemedi.");
  });

  it("puan sayfası hata durumunda yanlış '0 puan' göstermez", async () => {
    api.get.mockRejectedValue(hata(MESAJ));
    const { w } = await ac(LoyaltyAccount, { kullanici: SAHIP });
    expect(w.text()).not.toContain("Puan bakiyeniz");
  });

  it("ürünler sayfasında süzgeç listeleri düşerse yükleme göstergesi sonsuza kadar kalmaz", async () => {
    api.get.mockRejectedValue(hata(MESAJ));
    const { w } = await ac(ProductsShop);
    expect(w.text()).toContain(MESAJ);
    expect(w.find("[aria-busy=true]").exists()).toBe(false);
  });

  it("ürün formu: yükleme düşünce boş form görünmez", async () => {
    api.get.mockRejectedValue(hata(MESAJ));
    const { w } = await ac(ProductFormStore, { kullanici: SAHIP, params: { ...MAGAZA, productId: "p1" } });
    expect(w.text()).toContain(MESAJ);
    expect(w.find("form").exists()).toBe(false);
  });
});

describe("Parola sıfırlama isteği", () => {
  it("istek düşerse hata gösterilir ve form açık kalır", async () => {
    api.post.mockRejectedValue(hata("Çok fazla deneme"));
    const { w } = await ac(ForgotPassword);
    await w.find("input[type=email]").setValue("a@b.test");
    await w.find("form").trigger("submit");
    await flushPromises();
    expect(w.text()).toContain("Çok fazla deneme");
    expect(w.find("form").exists()).toBe(true);
    expect(w.find("button[type=submit]").attributes("disabled")).toBeUndefined();
  });
});
