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
import AddressesView from "../src/views/account/AddressesView.vue";
import AccountOrderDetailView from "../src/views/account/OrderDetailView.vue";
import { ac, yanitla, para, temizle } from "./destek.js";

const BEN = { id: "u1", fullName: "Ada", email: "ada@x.test", roles: ["CUSTOMER"], isSystemAdmin: false, stores: [] };
const toasts = () => useToastStore().items.map((i) => i.message);
const dugme = (w, ad) => w.findAll("button").find((b) => b.text() === ad);
const onayDugmesi = (ad) => [...document.body.querySelectorAll("button")].filter((b) => b.textContent.trim() === ad).at(-1);

beforeEach(() => {
  vi.clearAllMocks();
  vi.spyOn(console, "warn").mockImplementation(() => {});
  window.scrollTo = () => {};
});
afterEach(() => {
  temizle();
  vi.restoreAllMocks();
});

/* ---------------------------------------------------------------- adresler */

const ADRES = (ek) => ({ id: "a1", title: "Ev", fullName: "Ada Lovelace", phone: "5551112233", city: "İzmir", district: "Bornova", line: "Çiçek Sok 5", postalCode: null, ...ek });
function adresler(items = [ADRES()]) {
  yanitla(api, { "/me/addresses": { items } });
  return ac(AddressesView, { kullanici: BEN });
}
async function doldur(w, v) {
  for (const [id, deger] of Object.entries(v)) await w.find(`#${id}`).setValue(deger);
}

describe("Adreslerim", () => {
  it("kayıtlı adresler çizilir; yoksa boş durum ve 'Adres ekle' çıkar", async () => {
    const { w } = await adresler();
    for (const p of ["Ev", "Ada Lovelace", "Çiçek Sok 5", "Bornova / İzmir", "5551112233"]) expect(w.text()).toContain(p);
    const bos = await adresler([]);
    expect(bos.w.text()).toContain("Kayıtlı adresiniz yok");
    expect(dugme(bos.w, "Adres ekle")).toBeDefined();
  });

  it("adres formu alanları tarayıcının otomatik doldurması için autocomplete taşır", async () => {
    const { w } = await adresler();
    await dugme(w, "+ Yeni adres").trigger("click");
    const beklenen = { "#addressName": "name", "#addressPhone": "tel", "#city": "address-level1", "#district": "address-level2", "#postalCode": "postal-code", "#line": "street-address" };
    for (const [secici, deger] of Object.entries(beklenen)) expect(w.find(secici).attributes("autocomplete")).toBe(deger);
  });

  it("yeni adres boş forma açılır, POST gider; boş posta kodu null olur", async () => {
    const { w } = await adresler();
    await dugme(w, "+ Yeni adres").trigger("click");
    expect(w.find("#addressName").element.value).toBe("");
    await doldur(w, { title: "İş", addressName: "Ada L.", addressPhone: "5559998877", city: "Ankara", district: "Çankaya", line: "Atatürk Blv. 1" });
    api.post.mockResolvedValue({});
    const onceki = api.get.mock.calls.length;
    await w.find("form").trigger("submit");
    await flushPromises();
    expect(api.post).toHaveBeenCalledWith("/me/addresses", {
      title: "İş", fullName: "Ada L.", phone: "5559998877", city: "Ankara", district: "Çankaya", line: "Atatürk Blv. 1", postalCode: null
    });
    expect(toasts()).toContain("Adresiniz kaydedildi.");
    expect(w.find("form").exists()).toBe(false);
    expect(api.get.mock.calls.length).toBe(onceki + 1);
  });

  it("düzenleme mevcut değerleri doldurur ve PUT ile aynı kimliğe yazar", async () => {
    const { w } = await adresler();
    await dugme(w, "Düzenle").trigger("click");
    expect(w.find("#city").element.value).toBe("İzmir");
    await w.find("#postalCode").setValue("35040");
    api.put.mockResolvedValue({});
    await w.find("form").trigger("submit");
    await flushPromises();
    expect(api.put.mock.calls[0][0]).toBe("/me/addresses/a1");
    expect(api.put.mock.calls[0][1]).toMatchObject({ city: "İzmir", postalCode: "35040" });
    expect(api.post).not.toHaveBeenCalled();
  });

  it("yeni adres açılınca önceki düzenlemenin değerleri sızmaz", async () => {
    const { w } = await adresler();
    await dugme(w, "Düzenle").trigger("click");
    await dugme(w, "Vazgeç").trigger("click");
    await dugme(w, "+ Yeni adres").trigger("click");
    expect(w.find("#city").element.value).toBe("");
  });

  it("sunucu hatası bildirim olur, form açık kalır", async () => {
    const { w } = await adresler();
    await dugme(w, "Düzenle").trigger("click");
    api.put.mockRejectedValue(new Error("Telefon geçersiz."));
    await w.find("form").trigger("submit");
    await flushPromises();
    expect(toasts()).toContain("Telefon geçersiz.");
    expect(w.find("form").exists()).toBe(true);
  });

  it("silme önce onay ister; onaylanınca DELETE gider, vazgeçilince gitmez", async () => {
    const { w } = await adresler();
    await w.find("article").findAll("button").find((b) => b.text() === "Sil").trigger("click");
    expect(api.delete).not.toHaveBeenCalled();
    expect(document.body.textContent).toContain("Adres silinsin mi?");
    api.delete.mockResolvedValue({});
    await flushPromises();
    onayDugmesi("Sil").click();
    await flushPromises();
    expect(api.delete).toHaveBeenCalledWith("/me/addresses/a1");
    expect(toasts()).toContain("Adres silindi.");
  });
});

/* ------------------------------------------------------------------ sipariş */

const SIPARIS = (ek) => ({
  id: "o1", orderNumber: "DX-77", placedAt: "2026-11-01T10:00:00Z", status: "paid", total: para(150000),
  discount: null, loyaltyDiscount: null, loyaltyPointsUsed: 0, note: "",
  shippingAddress: { fullName: "Ada", line: "Sok 1", district: "Bornova", city: "İzmir", postalCode: "35000", phone: "555" },
  packages: [{ packageId: "pk1", status: "pending", storeName: "Teknoloji Evi", items: [] }], ...ek
});
function siparis(o = SIPARIS()) {
  yanitla(api, { "/me/orders/DX-77": o });
  return ac(AccountOrderDetailView, { params: { orderNo: "DX-77" }, kullanici: BEN });
}

describe("Hesabım: sipariş ayrıntısı", () => {
  it.each([
    ["pending", true], ["preparing", true], ["shipped", false], ["delivered", false], ["cancelled", false]
  ])("paket %s iken iptal düğmesi=%s", async (durum, var_) => {
    const { w } = await siparis(SIPARIS({ packages: [{ packageId: "pk1", status: durum, storeName: "T", items: [] }] }));
    expect(!!dugme(w, "Siparişi iptal et")).toBe(var_);
  });

  it("paketlerden biri henüz hazırlanmamışsa diğeri kargodayken de iptal edilebilir", async () => {
    const { w } = await siparis(SIPARIS({ packages: [
      { packageId: "a", status: "shipped", storeName: "A", items: [] },
      { packageId: "b", status: "pending", storeName: "B", items: [] }
    ] }));
    expect(dugme(w, "Siparişi iptal et")).toBeDefined();
  });

  it("iptal önce onay ister; onaylanınca sipariş kimliğiyle POST gider ve ayrıntı yenilenir", async () => {
    const { w } = await siparis();
    await dugme(w, "Siparişi iptal et").trigger("click");
    expect(api.post).not.toHaveBeenCalled();
    expect(document.body.textContent).toContain("Sipariş iptal edilsin mi?");
    api.post.mockResolvedValue({ message: "Sipariş iptal edildi." });
    const onceki = api.get.mock.calls.length;
    await flushPromises();
    onayDugmesi("Siparişi iptal et").click();
    await flushPromises();
    expect(api.post).toHaveBeenCalledWith("/me/orders/o1/cancel");
    expect(toasts()).toContain("Sipariş iptal edildi.");
    expect(api.get.mock.calls.length).toBe(onceki + 1);
  });

  it("iptal reddedilirse hata bildirimi çıkar", async () => {
    const { w } = await siparis();
    await dugme(w, "Siparişi iptal et").trigger("click");
    api.post.mockRejectedValue(new Error("Paket artık kargoda."));
    await flushPromises();
    onayDugmesi("Siparişi iptal et").click();
    await flushPromises();
    expect(toasts()).toContain("Paket artık kargoda.");
  });

  it("kupon ve puan indirimi ile ödeme bekleniyor uyarısı yalnızca ilgili durumda çıkar", async () => {
    const { w } = await siparis(SIPARIS({ status: "pending_payment", discount: para(10000), loyaltyDiscount: para(5000), loyaltyPointsUsed: 100, note: "Kapıya bırakın" }));
    const m = w.text();
    for (const p of ["Kupon indirimi", "Puan indirimi", "100 puan", "Ödeme bekleniyor", "Kapıya bırakın"]) expect(m).toContain(p);
    const sade = await siparis();
    for (const p of ["Kupon indirimi", "Puan indirimi", "Ödeme bekleniyor", "Sipariş notu"]) expect(sade.w.text()).not.toContain(p);
  });

  it("ödeme bekleyen siparişte 'Ödemeye devam et' ödeme sayfasına gider; ödenmişte çıkmaz", async () => {
    const { w } = await siparis(SIPARIS({ status: "pending_payment" }));
    // Test altyapısındaki RouterLink saplaması href üretmez; hedef `to` prop'unda durur.
    const bag = w.findAllComponents(RouterLink).find((a) => a.text().includes("Ödemeye devam et"));
    expect(bag).toBeTruthy();
    expect(bag.props("to")).toEqual({ name: "payment", params: { orderId: "o1" } });
    const odenmis = await siparis();
    expect(odenmis.w.text()).not.toContain("Ödemeye devam et");
  });

  it("teslimat adresi çizilir; posta kodu yoksa satır çıkmaz", async () => {
    const { w } = await siparis(SIPARIS({ shippingAddress: { fullName: "Ada", line: "Sok 1", district: "Bornova", city: "İzmir", postalCode: null, phone: "555" } }));
    expect(w.text()).toContain("Bornova / İzmir");
    expect(w.text()).not.toContain("35000");
  });
});
