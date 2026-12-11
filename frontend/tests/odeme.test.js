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
import { useToastStore } from "../src/stores/toast.js";
import { useCartStore } from "../src/stores/cart.js";
import CheckoutView from "../src/views/shop/CheckoutView.vue";
import { ac, yanitla, para, hata } from "./destek.js";

const URUN = { productId: "p1", name: "SSD 1TB", available: true, quantity: 2, stock: 9, lineTotal: para(200000), unitPrice: para(100000) };
const SEPET = { items: [URUN], itemCount: 2, subtotal: para(200000), canCheckout: true, hasIssues: false };
const KULLANICI = { fullName: "Ada Lovelace", email: "ada@donanex.test", phone: "5550000000", roles: ["CUSTOMER"], stores: [] };

const toplam = (w) => w.find(".text-xl.font-bold").text().replace(/\s/g, "");

beforeEach(() => {
  vi.clearAllMocks();
  vi.spyOn(console, "warn").mockImplementation(() => {});
  window.scrollTo = () => {};
  sessionStorage.clear();
});
afterEach(() => vi.restoreAllMocks());

async function doldur(w, ek = {}) {
  const alanlar = { "#email": "ada@donanex.test", "#phone": "5550000000", "#fullName": "Ada Lovelace", "#city": "İzmir", "#district": "Bornova", "#line": "Atatürk Cad. 5", ...ek };
  for (const [secici, deger] of Object.entries(alanlar)) await w.find(secici).setValue(deger);
}

const AUTOCOMPLETE = { "#city": "address-level1", "#district": "address-level2", "#postalCode": "postal-code", "#line": "street-address" };

describe("CheckoutView: sipariş oluşturma", () => {
  it("adres alanları tarayıcının otomatik doldurması için autocomplete taşır", async () => {
    yanitla(api, { "/cart": SEPET });
    const { w } = await ac(CheckoutView);
    for (const [secici, deger] of Object.entries(AUTOCOMPLETE)) expect(w.find(secici).attributes("autocomplete")).toBe(deger);
  });

  it("siparişi beklenen toplam, adres ve Idempotency-Key ile gönderir; takip kodunu saklar ve ödemeye yönlenir", async () => {
    yanitla(api, { "/cart": SEPET });
    api.post.mockResolvedValue({ orderId: "o1", trackingCode: "TK-123", orderNumber: "DX-1" });
    const { w, yonlendirici } = await ac(CheckoutView);
    await doldur(w, { "#note": "Zili çalın" });
    await w.find("form").trigger("submit");
    await flushPromises();

    const [yol, govde, secenek] = api.post.mock.calls[0];
    expect(yol).toBe("/orders");
    expect(govde.expectedTotalCents).toBe(200000);
    expect(govde.couponCode).toBeNull();
    expect(govde.shippingAddress).toMatchObject({ city: "İzmir", district: "Bornova", postalCode: null });
    expect(govde.note).toBe("Zili çalın");
    expect(secenek.headers["Idempotency-Key"]).toMatch(/^[0-9a-f-]{36}$/);

    expect(JSON.parse(sessionStorage.getItem("donanex.order.o1"))).toEqual({ trackingCode: "TK-123", orderNumber: "DX-1" });
    expect(yonlendirici.replace).toHaveBeenCalledWith({ name: "payment", params: { orderId: "o1" } });
    expect(useCartStore().items).toEqual([]);
  });

  it("aynı sayfadan tekrar gönderimde aynı Idempotency-Key kullanılır (çift sipariş olmasın)", async () => {
    yanitla(api, { "/cart": SEPET });
    api.post.mockRejectedValue(hata("Ağ hatası"));
    const { w } = await ac(CheckoutView);
    await doldur(w);
    await w.find("form").trigger("submit");
    await flushPromises();
    await w.find("form").trigger("submit");
    await flushPromises();
    const [a, b] = api.post.mock.calls.map((c) => c[2].headers["Idempotency-Key"]);
    expect(a).toBe(b);
  });

  it("sunucu hatası forma ve bildirime yazılır; sipariş açılmadığı için sepet korunur", async () => {
    yanitla(api, { "/cart": SEPET });
    api.post.mockRejectedValue(hata("Stok yetersiz"));
    const { w, yonlendirici } = await ac(CheckoutView);
    await doldur(w);
    await w.find("form").trigger("submit");
    await flushPromises();
    expect(w.text()).toContain("Stok yetersiz");
    expect(useToastStore().items.map((i) => i.message)).toContain("Stok yetersiz");
    expect(yonlendirici.replace).not.toHaveBeenCalled();
    expect(useCartStore().items).toHaveLength(1);
  });

  it("fiyat değişince (price_changed) sepet yeniden yüklenir, uyarı çıkar, sipariş açılmaz", async () => {
    let yukleme = 0;
    yanitla(api, { "/cart": () => (++yukleme > 1 ? { ...SEPET, subtotal: para(250000), items: [{ ...URUN, lineTotal: para(250000) }] } : SEPET) });
    api.post.mockRejectedValue(hata("Fiyat değişti", { reason: "price_changed" }));
    const { w, yonlendirici } = await ac(CheckoutView);
    expect(toplam(w)).toContain("2.000,00");
    await doldur(w);
    await w.find("form").trigger("submit");
    await flushPromises();
    expect(w.text()).toContain("bazı ürünlerin fiyatı değişti");
    expect(toplam(w)).toContain("2.500,00");
    expect(yonlendirici.replace).not.toHaveBeenCalled();
  });

  it("gönder düğmesi sepet ödemeye uygun değilken kapalıdır", async () => {
    yanitla(api, { "/cart": { ...SEPET, canCheckout: false, hasIssues: true } });
    const { w } = await ac(CheckoutView);
    expect(w.find("button[type=submit]").attributes("disabled")).toBeDefined();
  });

  it("boş sepette form yerine boş durum çizilir", async () => {
    yanitla(api, { "/cart": { items: [], itemCount: 0 } });
    const { w } = await ac(CheckoutView);
    expect(w.text()).toContain("Sepetiniz boş");
    expect(w.find("form").exists()).toBe(false);
  });
});

describe("CheckoutView: kupon", () => {
  const KUPON = { code: "YAZ10", storeName: "Teknoloji Evi", discount: para(20000) };

  it("kupon uygulanınca indirim toplamdan düşer ve siparişe kupon kodu gider", async () => {
    yanitla(api, { "/cart/coupon": KUPON, "/cart": SEPET });
    api.post.mockResolvedValue({ orderId: "o2", trackingCode: "T", orderNumber: "N" });
    const { w } = await ac(CheckoutView);
    await w.find("#kupon").setValue(" yaz10 ");
    await w.findAll("button").find((b) => b.text() === "Uygula").trigger("click");
    await flushPromises();
    expect(api.get).toHaveBeenCalledWith("/cart/coupon?code=yaz10");
    expect(w.text()).toContain("uygulandı");
    expect(toplam(w)).toContain("1.800,00");
    await doldur(w);
    await w.find("form").trigger("submit");
    await flushPromises();
    expect(api.post.mock.calls[0][1]).toMatchObject({ couponCode: "YAZ10", expectedTotalCents: 180000 });
  });

  it("geçersiz kupon hata gösterir, toplam değişmez; kaldırınca eski toplam döner", async () => {
    yanitla(api, { "/cart/coupon": hata("Kupon süresi dolmuş"), "/cart": SEPET });
    const { w } = await ac(CheckoutView);
    await w.find("#kupon").setValue("ESKI");
    await w.findAll("button").find((b) => b.text() === "Uygula").trigger("click");
    await flushPromises();
    expect(w.find("[role=alert]").text()).toBe("Kupon süresi dolmuş");
    expect(toplam(w)).toContain("2.000,00");
  });

  it("sipariş anında kupon geçersiz çıkarsa (coupon_invalid) kupon kaldırılır, sipariş açılmaz", async () => {
    yanitla(api, { "/cart/coupon": KUPON, "/cart": SEPET });
    api.post.mockRejectedValue(hata("Kupon artık geçerli değil", { reason: "coupon_invalid" }));
    const { w, yonlendirici } = await ac(CheckoutView);
    await w.find("#kupon").setValue("YAZ10");
    await w.findAll("button").find((b) => b.text() === "Uygula").trigger("click");
    await flushPromises();
    await doldur(w);
    await w.find("form").trigger("submit");
    await flushPromises();
    expect(w.text()).not.toContain("uygulandı");
    expect(w.find("[role=alert]").text()).toBe("Kupon artık geçerli değil");
    expect(toplam(w)).toContain("2.000,00");
    expect(yonlendirici.replace).not.toHaveBeenCalled();
  });
});

describe("CheckoutView: sadakat puanı", () => {
  const ac2 = (bakiye) => {
    yanitla(api, { "/cart": SEPET, "/me/loyalty": { balance: bakiye, pointValueCents: 50, maxRedeemPercent: 50 }, "/me/addresses": { items: [] } });
    return ac(CheckoutView, { kullanici: KULLANICI });
  };

  it("kullanılabilir puan toplamın %50'siyle sınırlıdır (2.000 TL → 1.000 TL indirim → en çok 2000 puan)", async () => {
    const { w } = await ac2(5000);
    expect(w.text()).toContain("en çok 2000");
  });

  it("bakiye tavandan düşükse bakiye sınırdır", async () => {
    const { w } = await ac2(300);
    expect(w.text()).toContain("en çok 300");
  });

  it("'En çok' düğmesi puanı doldurur, indirim toplamdan düşer ve siparişe puan adedi gider", async () => {
    const { w } = await ac2(300);
    api.post.mockResolvedValue({ orderId: "o3", trackingCode: "T", orderNumber: "N" });
    await w.findAll("button").find((b) => b.text() === "En çok").trigger("click");
    expect(w.text()).toContain("Puan indirimi");
    expect(toplam(w)).toContain("1.850,00"); // 2000 TL − 300×0,50 TL
    await w.find("form").trigger("submit");
    await flushPromises();
    expect(api.post.mock.calls[0][1]).toMatchObject({ loyaltyPoints: 300, expectedTotalCents: 185000 });
  });

  it("tavanı aşan puan girişi tavana kırpılır", async () => {
    const { w } = await ac2(300);
    await w.find("#puan").setValue(9999);
    expect(toplam(w)).toContain("1.850,00");
  });

  it("misafirde ve bakiyesi yokken puan alanı çizilmez", async () => {
    yanitla(api, { "/cart": SEPET });
    const misafir = await ac(CheckoutView);
    expect(misafir.w.find("#puan").exists()).toBe(false);
    const { w } = await ac2(0);
    expect(w.find("#puan").exists()).toBe(false);
  });

  it("girişli kullanıcının bilgileri ve ilk kayıtlı adresi forma gelir", async () => {
    yanitla(api, {
      "/cart": SEPET, "/me/loyalty": { balance: 0, pointValueCents: 50, maxRedeemPercent: 50 },
      "/me/addresses": { items: [{ id: "a1", title: "Ev", fullName: "Ada L.", phone: "5551", city: "Ankara", district: "Çankaya", line: "Sok 1", postalCode: "06000" }] }
    });
    const { w } = await ac(CheckoutView, { kullanici: KULLANICI });
    expect(w.find("#email").element.value).toBe("ada@donanex.test");
    expect(w.find("#city").element.value).toBe("Ankara");
    expect(w.find("#postalCode").element.value).toBe("06000");
  });
});
