// @vitest-environment jsdom
import { describe, it, expect, beforeEach, afterEach, vi } from "vitest";
import { flushPromises } from "@vue/test-utils";

vi.mock("../src/lib/api", async (orijinal) => {
  const gercek = await orijinal();
  const cagri = vi.fn();
  const api = Object.assign(cagri, { get: vi.fn(), post: vi.fn(), put: vi.fn(), patch: vi.fn(), delete: vi.fn() });
  return { ...gercek, api, refreshAccessToken: vi.fn(() => Promise.resolve(null)), oturumIziVar: () => false };
});
vi.mock("../src/components/TalepEkleri.vue", () => ({ default: { template: "<div class='ekler' />" } }));

import { api } from "../src/lib/api";
import { useFavoriStore } from "../src/stores/favori.js";
import AccountTicketsView from "../src/views/account/TicketsView.vue";
import LoyaltyView from "../src/views/account/LoyaltyView.vue";
import FavoritesView from "../src/views/account/FavoritesView.vue";
import AccountOrdersView from "../src/views/account/OrdersView.vue";
import { ac, yanitla, para, temizle } from "./destek.js";

const BEN = { id: "u1", fullName: "Ada", email: "ada@x.test", roles: ["CUSTOMER"], isSystemAdmin: false, stores: [] };

beforeEach(() => {
  vi.clearAllMocks();
  vi.spyOn(console, "warn").mockImplementation(() => {});
  window.scrollTo = () => {};
});
afterEach(() => {
  temizle();
  vi.restoreAllMocks();
});

/* ------------------------------------------------------------------ talepler */

const TALEP = (ek) => ({ id: "t1", reference: "DT-1", subject: "Kargom gelmedi", status: "open", createdAt: "2026-11-01T10:00:00Z", ...ek });
const AYRINTI = (ek) => ({ id: "t1", message: "Üç gündür bekliyorum", messages: [], attachments: [], status: "open", ...ek });
function talepler(liste = [TALEP()], ayrinti = AYRINTI()) {
  yanitla(api, { "/me/tickets/t1": ayrinti, "/me/tickets": { items: liste, total: liste.length, page: 1, pages: 1 } });
  return ac(AccountTicketsView, { kullanici: BEN });
}

describe("Hesabım: destek taleplerim", () => {
  it("talepler referans ve durumla listelenir; yoksa boş durum çıkar", async () => {
    const { w } = await talepler();
    expect(w.text()).toContain("DT-1");
    expect(w.text()).toContain("Kargom gelmedi");
    expect(w.text()).toContain("Açık");
    expect((await talepler([])).w.text()).toContain("Henüz destek talebiniz yok");
  });

  it("tıklayınca ayrıntı açılır; aynı talebe tekrar tıklayınca kapanır (ayrıntı tekrar istenmez)", async () => {
    const { w } = await talepler();
    await w.find("article button").trigger("click");
    await flushPromises();
    expect(w.text()).toContain("Üç gündür bekliyorum");
    expect(api.get).toHaveBeenCalledWith("/me/tickets/t1");
    const once = api.get.mock.calls.length;
    await w.find("article button").trigger("click");
    expect(w.text()).not.toContain("Üç gündür bekliyorum");
    expect(api.get.mock.calls.length).toBe(once);
  });

  it("talep düğmesi açık/kapalı durumunu ekran okuyucuya bildirir (aria-expanded)", async () => {
    const { w } = await talepler();
    expect(w.find("article button").attributes("aria-expanded")).toBe("false");
    await w.find("article button").trigger("click");
    await flushPromises();
    expect(w.find("article button").attributes("aria-expanded")).toBe("true");
    await w.find("article button").trigger("click");
    expect(w.find("article button").attributes("aria-expanded")).toBe("false");
  });

  it("yanıt yoksa bunu söyler; yanıtlar 'Destek ekibi' ve 'Siz' olarak ayrışır", async () => {
    const yok = await talepler();
    await yok.w.find("article button").trigger("click");
    await flushPromises();
    expect(yok.w.text()).toContain("Henüz yanıt verilmedi.");
    const { w } = await talepler([TALEP()], AYRINTI({ messages: [
      { id: "m1", isStaff: true, body: "Araştırıyoruz", createdAt: "2026-11-02T10:00:00Z" },
      { id: "m2", isStaff: false, body: "Teşekkürler", createdAt: "2026-11-02T11:00:00Z" }
    ] }));
    await w.find("article button").trigger("click");
    await flushPromises();
    expect(w.text()).toContain("Destek ekibi ·");
    expect(w.text()).toContain("Siz ·");
    expect(w.text()).not.toContain("Henüz yanıt verilmedi.");
  });
});

/* -------------------------------------------------------------------- puanlar */

describe("Hesabım: sadakat puanlarım", () => {
  const puan = (veri) => { yanitla(api, { "/me/loyalty": veri }); return ac(LoyaltyView, { kullanici: BEN }); };

  it("bakiye ve açıklama gösterilir; hareket yoksa boş durum çıkar", async () => {
    const { w } = await puan({ balance: 1250, items: [] });
    expect(w.text()).toContain("1250");
    expect(w.text()).toContain("1 puan 0,50 TL");
    expect(w.text()).toContain("Henüz puan hareketi yok");
  });

  it("hareketler Türkçe etiketle; kazanç artı ve yeşil, harcama eksi ve kırmızı; bilinmeyen neden ham görünür", async () => {
    const { w } = await puan({ balance: 10, items: [
      { reason: "earned", orderNumber: "DX-1", points: 120, createdAt: "2026-11-01T10:00:00Z" },
      { reason: "spent", orderNumber: "DX-2", points: -50, createdAt: "2026-11-02T10:00:00Z" },
      { reason: "yeni_neden", orderNumber: "DX-3", points: 5, createdAt: "2026-11-03T10:00:00Z" }
    ] });
    const li = w.findAll("ul li");
    expect(li[0].text()).toContain("Kazanıldı · Sipariş DX-1");
    expect(li[0].text()).toContain("+120");
    expect(li[0].find(":scope > span:last-child").classes()).toContain("text-green-700");
    expect(li[1].text()).toContain("Harcandı");
    expect(li[1].text()).toContain("-50");
    expect(li[1].find(":scope > span:last-child").classes()).toContain("text-red-700");
    expect(li[2].text()).toContain("yeni_neden");
  });
});

/* ------------------------------------------------------------------ favoriler */

describe("Hesabım: favorilerim", () => {
  async function favoriler(sunucu, favoriIdleri) {
    yanitla(api, { "/me/favorites": { items: sunucu } });
    return ac(FavoritesView, { kullanici: BEN, once: (pinia) => { useFavoriStore(pinia).ids = favoriIdleri; } });
  }
  const URUN = (id, ad) => ({ id, slug: id, name: ad, price: para(10000), images: [], stock: 3 });

  it("yalnızca hâlâ favori işaretli ürünler görünür (kalbi kaldırılan listeden düşer)", async () => {
    const { w } = await favoriler([URUN("a", "SSD"), URUN("b", "RAM")], ["a"]);
    expect(w.text()).toContain("SSD");
    expect(w.text()).not.toContain("RAM");
  });

  it("görünecek ürün yoksa boş durum çıkar", async () => {
    expect((await favoriler([URUN("a", "SSD")], [])).w.text()).toContain("Henüz favoriniz yok");
    expect((await favoriler([], [])).w.text()).toContain("Henüz favoriniz yok");
  });
});

/* ------------------------------------------------------------------ siparişler */

describe("Hesabım: siparişlerim", () => {
  const SIPARIS = (ek) => ({
    id: "o1", orderNumber: "DX-77", placedAt: "2026-11-01T10:00:00Z", status: "paid", total: para(250000),
    packages: [{ items: [{ productId: "p1", name: "SSD", imageUrl: "" }] }, { items: [{ productId: "p2", name: "RAM", imageUrl: "" }] }], ...ek
  });
  const liste = (items) => { yanitla(api, { "/me/orders": { items, total: items.length, page: 1, pages: 1 } }); return ac(AccountOrdersView, { kullanici: BEN }); };

  it("sipariş no, mağaza sayısı ve tutar gösterilir; sayfa boyutu 10 istenir", async () => {
    const { w } = await liste([SIPARIS()]);
    expect(w.text()).toContain("DX-77");
    expect(w.text()).toContain("2 mağaza");
    expect(w.text()).toContain("2.500,00");
    expect(api.get.mock.calls[0][0]).toContain("pageSize=10");
  });

  it("sipariş yoksa 'Alışverişe başla' çıkar", async () => {
    const { w } = await liste([]);
    expect(w.text()).toContain("Henüz siparişiniz yok");
    expect(w.text()).toContain("Alışverişe başla");
  });
});
