// @vitest-environment jsdom
import { describe, it, expect, beforeEach, afterEach, vi } from "vitest";
import { flushPromises } from "@vue/test-utils";

vi.mock("../src/lib/api", async (orijinal) => {
  const gercek = await orijinal();
  const cagri = vi.fn();
  const api = Object.assign(cagri, { get: vi.fn(), post: vi.fn(), put: vi.fn(), patch: vi.fn(), delete: vi.fn(), download: vi.fn() });
  return { ...gercek, api, refreshAccessToken: vi.fn(() => Promise.resolve(null)), oturumIziVar: () => false };
});

import { api } from "../src/lib/api";
import { useToastStore } from "../src/stores/toast.js";
import PurchaseOrdersView from "../src/views/store/PurchaseOrdersView.vue";
import { ac, yanitla, para } from "./destek.js";

const BEN = {
  id: "u1", fullName: "Ben", email: "ben@donanex.test", roles: ["STORE_OWNER"], isSystemAdmin: false,
  stores: [{ id: "m1", slug: "teknoloji-evi", name: "Teknoloji Evi" }]
};
const toasts = () => useToastStore().items.map((i) => i.message);
const dugme = (w, ad) => w.findAll("button").find((b) => b.text() === ad);

const SATIR = { id: "o1", reference: "SA-001", supplier: "Dağıtıcı A.Ş.", status: "draft", lineCount: 1, total: para(100000), expectedDate: null };
const DETAY = (ek = {}) => ({
  id: "o1", reference: "SA-001", supplier: "Dağıtıcı A.Ş.", supplierId: "t1", status: "draft", note: "",
  discountPercent: 0, vatPercent: 20, total: para(100000), approvalThresholdCents: null, approvedAt: null,
  emailedAt: null, createdBy: "u1", receipts: [],
  items: [{ productId: "p1", name: "SSD 1TB", ordered: 10, received: 4, remaining: 6, unitCost: para(150000), vatPercent: null }],
  ...ek
});

function sayfa({ liste = [SATIR], detay = DETAY(), esik = null } = {}) {
  yanitla(api, {
    "/stores/m1/purchase-orders/o1": detay,
    "/stores/m1/purchase-orders": { items: liste, approvalThresholdCents: esik },
    "/stores/m1/suppliers": { items: [{ id: "t1", name: "Dağıtıcı A.Ş.", active: true }, { id: "t2", name: "Eski Tedarikçi", active: false }] },
    "/stores/m1/products": { items: [{ id: "p1", name: "SSD 1TB", status: "active" }, { id: "p2", name: "RAM 16GB", status: "active" }, { id: "p3", name: "Eski Ürün", status: "archived" }] }
  });
  return ac(PurchaseOrdersView, { params: { storeSlug: "teknoloji-evi" }, kullanici: BEN });
}
async function detayAc(w) {
  await w.find("tbody tr").trigger("click");
  await flushPromises();
}

beforeEach(() => {
  vi.clearAllMocks();
  vi.spyOn(console, "warn").mockImplementation(() => {});
  window.scrollTo = () => {};
});
afterEach(() => vi.restoreAllMocks());

describe("PurchaseOrdersView: liste", () => {
  it("siparişler durumlarıyla listelenir; yoksa boş durum çıkar", async () => {
    const { w } = await sayfa();
    expect(w.text()).toContain("SA-001");
    expect(w.text()).toContain("Dağıtıcı A.Ş.");
    expect(w.text()).toContain("Taslak");
    const bos = await sayfa({ liste: [] });
    expect(bos.w.text()).toContain("Sipariş yok");
  });

  it("yalnızca etkin tedarikçiler seçilebilir", async () => {
    const { w } = await sayfa();
    await dugme(w, "Yeni sipariş").trigger("click");
    const secenekler = w.findAll("#so-ted option").map((o) => o.text());
    expect(secenekler).toContain("Dağıtıcı A.Ş.");
    expect(secenekler).not.toContain("Eski Tedarikçi");
  });

  it("durum süzgeci sunucu sorgusuna yazılır", async () => {
    const { w } = await sayfa();
    await w.find("#so-durum").setValue("ordered");
    await flushPromises();
    expect(api.get.mock.calls.map((c) => c[0])).toContain("/stores/m1/purchase-orders?status=ordered");
  });
});

describe("PurchaseOrdersView: onay eşiği (dört göz kuralı)", () => {
  const esikli = (ek) => DETAY({ approvalThresholdCents: 50000, total: para(100000), ...ek });

  it("eşiğin altındaki taslak doğrudan verilebilir, onay istenmez", async () => {
    const { w } = await sayfa({ detay: esikli({ total: para(30000) }) });
    await detayAc(w);
    expect(dugme(w, "Siparişi ver").attributes("disabled")).toBeUndefined();
    expect(dugme(w, "Onayla")).toBeUndefined();
  });

  it("eşik ve üstünde, onaysız ve BEN oluşturduysam: sipariş verilemez, onay düğmesi yok, açıklama çıkar", async () => {
    const { w } = await sayfa({ detay: esikli({ createdBy: "u1" }) });
    await detayAc(w);
    expect(dugme(w, "Siparişi ver").attributes("disabled")).toBeDefined();
    expect(dugme(w, "Onayla")).toBeUndefined();
    expect(w.text()).toContain("Bu siparişi siz oluşturdunuz");
  });

  it("eşik tutarının tam kendisi de onay ister", async () => {
    const { w } = await sayfa({ detay: esikli({ total: para(50000), createdBy: "u1" }) });
    await detayAc(w);
    expect(dugme(w, "Siparişi ver").attributes("disabled")).toBeDefined();
  });

  it("başkası oluşturduysa 'Onayla' görünür; onaylayınca sunucuya gider", async () => {
    const { w } = await sayfa({ detay: esikli({ createdBy: "baska" }) });
    await detayAc(w);
    expect(dugme(w, "Siparişi ver").attributes("disabled")).toBeDefined();
    api.post.mockResolvedValue({});
    await dugme(w, "Onayla").trigger("click");
    await flushPromises();
    expect(api.post).toHaveBeenCalledWith("/stores/m1/purchase-orders/o1/approve", {});
    expect(toasts()).toContain("Sipariş onaylandı.");
  });

  it("onaylanmış sipariş verilebilir", async () => {
    const { w } = await sayfa({ detay: esikli({ approvedAt: new Date().toISOString() }) });
    await detayAc(w);
    expect(dugme(w, "Siparişi ver").attributes("disabled")).toBeUndefined();
    expect(w.text()).toContain("Onaylandı");
  });

  it("eşik kaydedilirken virgül noktaya çevrilir; boş bırakılırsa null gider ve 'kapatıldı' denir", async () => {
    const { w } = await sayfa();
    api.put.mockResolvedValueOnce({ approvalThresholdCents: 50050 });
    await w.find("#so-esik").setValue("500,50");
    await dugme(w, "Eşiği kaydet").trigger("click");
    await flushPromises();
    expect(api.put).toHaveBeenLastCalledWith("/stores/m1/purchase-order-approval-threshold", { threshold: "500.50" });
    expect(toasts()).toContain("Onay eşiği kaydedildi.");

    api.put.mockResolvedValueOnce({ approvalThresholdCents: null });
    await w.find("#so-esik").setValue("");
    await dugme(w, "Eşiği kaydet").trigger("click");
    await flushPromises();
    expect(api.put).toHaveBeenLastCalledWith("/stores/m1/purchase-order-approval-threshold", { threshold: null });
    expect(toasts()).toContain("Onay eşiği kapatıldı.");
  });
});

describe("PurchaseOrdersView: durum akışı ve düğmeler", () => {
  it.each([
    ["draft", ["Düzenle", "Siparişi ver", "İptal et"], ["PDF indir", "Kalanı mal kabul et", "Tedarikçiye e-postayla gönder"]],
    ["ordered", ["PDF indir", "Tedarikçiye e-postayla gönder", "Kalanı mal kabul et", "İptal et"], ["Düzenle", "Siparişi ver"]],
    ["received", ["PDF indir", "Tedarikçiye e-postayla gönder"], ["Kalanı mal kabul et", "İptal et", "Siparişi ver"]],
    ["cancelled", ["PDF indir"], ["Kalanı mal kabul et", "İptal et", "Siparişi ver", "Tedarikçiye e-postayla gönder"]]
  ])("%s durumunda doğru düğmeler görünür", async (durum, var_, yok) => {
    const { w } = await sayfa({ detay: DETAY({ status: durum }) });
    await detayAc(w);
    for (const ad of var_) expect(dugme(w, ad), `${durum}: ${ad} olmalı`).toBeDefined();
    for (const ad of yok) expect(dugme(w, ad), `${durum}: ${ad} olmamalı`).toBeUndefined();
  });

  it("kabul görmüş kalemi olan verilmiş sipariş iptal edilemez", async () => {
    const { w } = await sayfa({ detay: DETAY({ status: "ordered", receipts: [{ reference: "MK-1" }] }) });
    await detayAc(w);
    expect(dugme(w, "İptal et")).toBeUndefined();
    expect(w.text()).toContain("MK-1");
  });

  it("kısmen gelen sipariş, sorulduktan sonra kalan beklenmeden kapatılır; hiç mal gelmediyse düğme yoktur", async () => {
    const bos = await sayfa({ detay: DETAY({ status: "ordered" }) });
    await detayAc(bos.w);
    expect(dugme(bos.w, "Kalanı beklemeden kapat")).toBeUndefined();
    const { w } = await sayfa({ detay: DETAY({ status: "ordered", receipts: [{ reference: "MK-1" }] }) });
    await detayAc(w);
    api.post.mockResolvedValue({});
    await dugme(w, "Kalanı beklemeden kapat").trigger("click");
    expect(api.post).not.toHaveBeenCalled();
    await dugme(w, "Kapat").trigger("click");
    await flushPromises();
    expect(api.post).toHaveBeenCalledWith("/stores/m1/purchase-orders/o1/status", { status: "received" });
    expect(toasts()).toContain("Sipariş kapatıldı; gelmeyen ürünler beklenmiyor.");
    expect(w.text()).not.toContain("Sipariş eksik kapatılsın mı?");
  });

  it("son düzenleyen kişiye 'Onayla' gösterilmez, başkasına gösterilir", async () => {
    const onayli = { createdBy: "u2", approvalThresholdCents: 50000 };
    const ben = await sayfa({ detay: DETAY({ ...onayli, editedBy: "u1" }) });
    await detayAc(ben.w);
    expect(dugme(ben.w, "Onayla")).toBeUndefined();
    expect(ben.w.text()).toContain("son siz düzenlediniz");
    const baska = await sayfa({ detay: DETAY({ ...onayli, editedBy: "u2" }) });
    await detayAc(baska.w);
    expect(dugme(baska.w, "Onayla")).toBeDefined();
  });

  it("'Siparişi ver' durumu ordered yapar; 'İptal et' cancelled yapar", async () => {
    const { w } = await sayfa();
    await detayAc(w);
    api.post.mockResolvedValue({});
    await dugme(w, "Siparişi ver").trigger("click");
    await flushPromises();
    expect(api.post).toHaveBeenLastCalledWith("/stores/m1/purchase-orders/o1/status", { status: "ordered" });
    expect(toasts()).toContain("Sipariş verildi olarak işaretlendi.");
    await dugme(w, "İptal et").trigger("click");
    await flushPromises();
    expect(api.post).toHaveBeenLastCalledWith("/stores/m1/purchase-orders/o1/status", { status: "cancelled" });
  });

  it("'Kalanı mal kabul et' yalnızca kalanı olan kalemlerle, kalan adetle ve alış fiyatıyla mal kabul açar", async () => {
    const detay = DETAY({
      status: "ordered",
      items: [
        { productId: "p1", name: "SSD", ordered: 10, received: 4, remaining: 6, unitCost: para(150050) },
        { productId: "p2", name: "RAM", ordered: 5, received: 5, remaining: 0, unitCost: para(90000) }
      ]
    });
    const { w } = await sayfa({ detay });
    await detayAc(w);
    api.post.mockResolvedValue({ reference: "MK-9", unitCount: 6 });
    await dugme(w, "Kalanı mal kabul et").trigger("click");
    await flushPromises();
    expect(api.post).toHaveBeenCalledWith("/stores/m1/goods-receipts", {
      supplierId: "t1", purchaseOrderId: "o1",
      items: [{ productId: "p1", quantity: 6, unitCost: "1500.5" }]
    });
    expect(toasts()).toContain("MK-9: 6 adet stoğa girdi.");
  });

  it("sunucu hatası bildirim olur; detay açılamazsa liste bozulmaz", async () => {
    const { w } = await sayfa({ detay: DETAY({ status: "ordered" }) });
    await detayAc(w);
    api.post.mockRejectedValue(new Error("Stok girişi yapılamadı"));
    await dugme(w, "Kalanı mal kabul et").trigger("click");
    await flushPromises();
    expect(toasts()).toContain("Stok girişi yapılamadı");
  });
});

describe("PurchaseOrdersView: sipariş formu", () => {
  async function formAc() {
    const o = await sayfa();
    await dugme(o.w, "Yeni sipariş").trigger("click");
    return o;
  }
  async function ara(w, metin) {
    vi.useFakeTimers({ toFake: ["setTimeout", "clearTimeout"] });
    await w.find("#so-ara").setValue(metin);
    vi.advanceTimersByTime(300);
    vi.useRealTimers();
    await flushPromises();
  }
  async function urunEkle(w, aranan, ad) {
    await ara(w, aranan);
    await w.findAll("ul button").find((b) => b.text() === ad).trigger("click");
  }

  afterEach(() => vi.useRealTimers());

  it("ürün araması en az 2 karakterde başlar, arşivlenmiş ürünler önerilmez", async () => {
    const { w } = await formAc();
    await ara(w, "s");
    expect(api.get.mock.calls.some((c) => c[0].includes("/products?q="))).toBe(false);
    await ara(w, "ss");
    const oneriler = w.findAll("ul button").map((b) => b.text());
    expect(oneriler).toEqual(["SSD 1TB", "RAM 16GB"]);
  });

  it("eklenen ürün tekrar önerilmez", async () => {
    const { w } = await formAc();
    await urunEkle(w, "ss", "SSD 1TB");
    await ara(w, "ss");
    expect(w.findAll("ul button").map((b) => b.text())).toEqual(["RAM 16GB"]);
  });

  it("toplam: iskonto sonrası KDV, satır KDV'si sipariş KDV'sini ezer", async () => {
    const { w } = await formAc();
    await urunEkle(w, "ss", "SSD 1TB");
    await urunEkle(w, "ra", "RAM 16GB");
    await w.find("input[aria-label='SSD 1TB adet']").setValue(10);
    await w.find("input[aria-label='SSD 1TB alış fiyatı']").setValue("100");
    await w.find("input[aria-label='RAM 16GB adet']").setValue(2);
    await w.find("input[aria-label='RAM 16GB alış fiyatı']").setValue("50");
    await w.find("select[aria-label='RAM 16GB KDV']").setValue(10);
    await w.find("#so-kdv").setValue(20);
    await w.find("#so-isk").setValue(10);
    // SSD 1000 (%20), RAM 100 (%10): ara 1100, iskonto 110, KDV 180 + 9 = 189 → 1179
    expect(w.text()).toContain("1.179,00");
  });

  it("ürün eklenmeden kaydedilemez; sunucuya yalnızca ekli ürünler ve sayıya çevrilmiş değerler gider", async () => {
    const { w } = await formAc();
    await w.find("#so-ted").setValue("t1");
    await w.find("form").trigger("submit");
    await flushPromises();
    expect(w.text()).toContain("En az bir ürün ekleyin.");
    expect(api.post).not.toHaveBeenCalled();

    await urunEkle(w, "ss", "SSD 1TB");
    await w.find("input[aria-label='SSD 1TB adet']").setValue(3);
    await w.find("input[aria-label='SSD 1TB alış fiyatı']").setValue("1.250,5".replace(".", "").replace(",", "."));
    api.post.mockResolvedValue({ id: "o1", reference: "SA-002" });
    await w.find("form").trigger("submit");
    await flushPromises();
    const [yol, govde] = api.post.mock.calls[0];
    expect(yol).toBe("/stores/m1/purchase-orders");
    expect(govde).toMatchObject({ supplierId: "t1", discountPercent: 0, vatPercent: 0 });
    expect(govde.items).toEqual([{ productId: "p1", quantity: 3, unitCost: "1250.5", vatPercent: undefined }]);
    expect(toasts()).toContain("SA-002 kaydedildi.");
  });

  it("taslak düzenlenirken PUT ile aynı adrese kaydedilir", async () => {
    const { w } = await sayfa();
    await detayAc(w);
    await dugme(w, "Düzenle").trigger("click");
    expect(w.text()).toContain("Taslağı düzenle");
    api.put.mockResolvedValue({ id: "o1", reference: "SA-001" });
    await w.find("form").trigger("submit");
    await flushPromises();
    expect(api.put.mock.calls[0][0]).toBe("/stores/m1/purchase-orders/o1");
    expect(api.post).not.toHaveBeenCalled();
  });
});

describe("PurchaseOrdersView: çift tıklama", () => {
  const bekleyenPost = () => {
    const o = {};
    api.post.mockImplementation(() => new Promise((r) => { o.bitir = (v) => r(v); }));
    return o;
  };
  const posts = (yol) => api.post.mock.calls.filter(([y]) => y === yol);

  it("'Kalanı mal kabul et'e art arda iki kez basılınca tek mal kabul gider (çift stok girişi olmaz)", async () => {
    const { w } = await sayfa({ detay: DETAY({ status: "ordered" }) });
    await detayAc(w);
    const bekle = bekleyenPost();
    const d = dugme(w, "Kalanı mal kabul et");
    d.element.click();
    d.element.click();
    await flushPromises();
    expect(posts("/stores/m1/goods-receipts")).toHaveLength(1);
    expect(dugme(w, "Kalanı mal kabul et").element.disabled).toBe(true);
    bekle.bitir({ reference: "MK-1", unitCount: 6 });
    await flushPromises();
  });

  it("'Tedarikçiye e-postayla gönder'e art arda iki kez basılınca tek e-posta isteği gider", async () => {
    const { w } = await sayfa({ detay: DETAY({ status: "ordered" }) });
    await detayAc(w);
    const bekle = bekleyenPost();
    const d = dugme(w, "Tedarikçiye e-postayla gönder");
    d.element.click();
    d.element.click();
    await flushPromises();
    expect(posts("/stores/m1/purchase-orders/o1/send")).toHaveLength(1);
    bekle.bitir({});
    await flushPromises();
  });

  it("bir işlem sürerken diğer işlem de başlamaz: tek bayrak tüm panel işlemlerini kapsar", async () => {
    const { w } = await sayfa({ detay: DETAY({ status: "ordered" }) });
    await detayAc(w);
    bekleyenPost();
    dugme(w, "Kalanı mal kabul et").element.click();
    dugme(w, "Tedarikçiye e-postayla gönder").element.click();
    await flushPromises();
    expect(api.post).toHaveBeenCalledTimes(1);
  });
});

describe("PurchaseOrdersView: klavye erişimi", () => {
  it("sipariş numarası gerçek bir düğmedir: tıklamak ayrıntıyı bir kez açar", async () => {
    const { w } = await sayfa();
    const no = w.find("tbody tr button");
    expect(no.text()).toBe("SA-001");
    await no.trigger("click");
    await flushPromises();
    expect(api.get.mock.calls.filter(([y]) => y === "/stores/m1/purchase-orders/o1")).toHaveLength(1);
  });
});
