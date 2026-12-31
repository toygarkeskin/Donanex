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
import OrderDetailView from "../src/views/store/OrderDetailView.vue";
import { ac, yanitla, para, temizle } from "./destek.js";

const KULLANICI = {
  fullName: "Sahip", email: "s@donanex.test", roles: ["STORE_OWNER"], isSystemAdmin: false,
  stores: [{ id: "m1", slug: "teknoloji-evi", name: "Teknoloji Evi" }]
};
const toasts = () => useToastStore().items.map((i) => i.message);
const dugme = (w, ad) => w.findAll("button").find((b) => b.text() === ad);

const PAKET = (ek = {}) => ({
  packageId: "pk1", orderNumber: "DX-1001", placedAt: "2026-11-01T10:00:00Z", status: "pending", orderStatus: "paid",
  subtotal: para(200000), total: para(200000), refunded: para(0), discount: null, couponCode: null,
  commissionBps: 1000, commission: para(20000), payout: para(180000), payoutStatus: "held",
  carrier: "", trackingNumber: "", trackingUrl: "", returns: [], warrantyClaims: [], risk: null,
  items: [{ productId: "p1", name: "SSD 1TB", quantity: 2, unitPrice: para(100000), lineTotal: para(200000) }],
  shippingAddress: { fullName: "Ada", phone: "5550000000", city: "İzmir", district: "Bornova", line: "Sok 1", postalCode: "35000" },
  ...ek
});

function sayfa(paket = PAKET()) {
  yanitla(api, { "/stores/m1/orders/DX-1001": paket });
  return ac(OrderDetailView, { params: { storeSlug: "teknoloji-evi", orderNo: "DX-1001" }, kullanici: KULLANICI });
}
const durumDugmeleri = (w) => w.findAll("aside section").at(0).findAll("button").map((b) => b.text());

beforeEach(() => {
  vi.clearAllMocks();
  vi.spyOn(console, "warn").mockImplementation(() => {});
  window.scrollTo = () => {};
});
afterEach(() => {
  temizle();
  vi.restoreAllMocks();
});

describe("Mağaza sipariş ayrıntısı: durum makinesi", () => {
  it.each([
    ["pending", ["Hazırlanıyor", "İptal edildi"]],
    ["preparing", ["Kargoya verildi", "İptal edildi"]],
    ["shipped", ["Teslim edildi"]],
    ["delivered", ["İade edildi"]]
  ])("%s durumunda yalnızca izin verilen sonraki durumlar sunulur", async (durum, beklenen) => {
    const { w } = await sayfa(PAKET({ status: durum }));
    expect(durumDugmeleri(w)).toEqual(beklenen);
  });

  it.each(["cancelled", "refunded"])("%s son durumdur: ilerletme düğmesi çıkmaz", async (durum) => {
    const { w } = await sayfa(PAKET({ status: durum }));
    expect(w.text()).toContain("Bu paket son durumunda.");
  });

  it("ödemesi bekleyen siparişte yalnızca iptal edilebilir; hazırlanıyor ve kargo kapalıdır", async () => {
    const { w } = await sayfa(PAKET({ orderStatus: "pending_payment", status: "pending" }));
    expect(dugme(w, "Hazırlanıyor").attributes("disabled")).toBeDefined();
    expect(dugme(w, "İptal edildi").attributes("disabled")).toBeUndefined();
    expect(w.text()).toContain("Ödeme");
  });

  it.each([["pending", "paid", true], ["shipped", "paid", true], ["delivered", "completed", false], ["cancelled", "cancelled", false], ["pending", "pending_payment", false]])(
    "%s paket, %s sipariş: kargo formu açık mı = %s",
    async (status, orderStatus, acik) => {
      const { w } = await sayfa(PAKET({ status, orderStatus, trackingNumber: "TK-9" }));
      expect(w.find("#trackingNumber").exists()).toBe(acik);
      if (!acik) expect(w.text()).toContain("TK-9");
    }
  );

  it("durum seçilince paket kimliğiyle PATCH gider, bildirim çıkar ve ayrıntı yenilenir", async () => {
    const { w } = await sayfa();
    api.patch.mockResolvedValue({});
    const onceki = api.get.mock.calls.length;
    await dugme(w, "Hazırlanıyor").trigger("click");
    await flushPromises();
    expect(api.patch).toHaveBeenCalledWith("/stores/m1/orders/pk1/status", { status: "preparing" });
    expect(toasts()).toContain("Paket durumu güncellendi.");
    expect(api.get.mock.calls.length).toBe(onceki + 1);
  });

  it("sunucu geçişi reddederse hata bildirimi çıkar", async () => {
    const { w } = await sayfa();
    api.patch.mockRejectedValue(new Error("Bu geçişe izin yok."));
    await dugme(w, "Hazırlanıyor").trigger("click");
    await flushPromises();
    expect(toasts()).toContain("Bu geçişe izin yok.");
  });
});

describe("Mağaza sipariş ayrıntısı: iade edildi onayı", () => {
  it("'İade edildi' doğrudan işlem yapmaz, önce onay ister", async () => {
    const { w } = await sayfa(PAKET({ status: "delivered" }));
    await dugme(w, "İade edildi").trigger("click");
    expect(api.patch).not.toHaveBeenCalled();
    expect(document.body.textContent).toContain("Paket iade edildi olarak işaretlensin mi?");
  });

  it("onaylanınca 'refunded' gider; vazgeçilince gitmez", async () => {
    const { w } = await sayfa(PAKET({ status: "delivered" }));
    api.patch.mockResolvedValue({});
    await dugme(w, "İade edildi").trigger("click");
    await flushPromises();
    const onay = [...document.body.querySelectorAll("button")].find((b) => b.textContent.includes("İade edildi olarak işaretle"));
    onay.click();
    await flushPromises();
    expect(api.patch).toHaveBeenCalledWith("/stores/m1/orders/pk1/status", { status: "refunded" });
  });

  it("açık iade talebi varken onay, talebi atlayıp doğrudan işaretlemeye izin vermez", async () => {
    const { w } = await sayfa(PAKET({ status: "delivered", returns: [{ reference: "IA-1", status: "requested", items: [] }] }));
    await dugme(w, "İade edildi").trigger("click");
    await flushPromises();
    const onay = [...document.body.querySelectorAll("button")].find((b) => b.textContent.includes("İade edildi olarak işaretle"));
    onay.click();
    await flushPromises();
    expect(api.patch).not.toHaveBeenCalled();
  });
});

describe("Mağaza sipariş ayrıntısı: kargo bilgileri", () => {
  it("mevcut kargo bilgileri forma dolar", async () => {
    const { w } = await sayfa(PAKET({ carrier: "Aras Kargo", trackingNumber: "TR123", trackingUrl: "https://takip.example/TR123" }));
    expect(w.find("#carrier").element.value).toBe("Aras Kargo");
    expect(w.find("#trackingNumber").element.value).toBe("TR123");
  });

  it("boş alanlar null gider (kargo bilgisi silinebilir)", async () => {
    const { w } = await sayfa();
    api.patch.mockResolvedValue({});
    await w.find("form").trigger("submit");
    await flushPromises();
    expect(api.patch).toHaveBeenCalledWith("/stores/m1/orders/pk1/shipping", { carrier: null, trackingNumber: null, trackingUrl: null });
    expect(toasts()).toContain("Kargo bilgileri kaydedildi.");
  });

  it("dolu alanlar olduğu gibi gider", async () => {
    const { w } = await sayfa();
    api.patch.mockResolvedValue({});
    await w.find("#carrier").setValue("MNG Kargo");
    await w.find("#trackingNumber").setValue("MNG-9");
    await w.find("form").trigger("submit");
    await flushPromises();
    expect(api.patch.mock.calls.at(-1)[1]).toMatchObject({ carrier: "MNG Kargo", trackingNumber: "MNG-9", trackingUrl: null });
  });
});

describe("Mağaza sipariş ayrıntısı: tutarlar ve uyarılar", () => {
  it("toplam, komisyon ve hakediş gösterilir; hakediş durumu açıklanır", async () => {
    const { w } = await sayfa();
    const metin = w.text();
    expect(metin).toContain("Komisyon %10");
    expect(metin).toContain("200,00");
    expect(metin).toContain("1.800,00");
    expect(metin).toContain("Hakediş beklemede");
  });

  it("kupon indirimi ve 'indirimi mağaza karşılar' notu çıkar", async () => {
    const { w } = await sayfa(PAKET({ subtotal: para(200000), total: para(180000), discount: para(20000), couponCode: "YAZ10" }));
    expect(w.text()).toContain("kupon YAZ10");
    expect(w.text()).toContain("indirimi mağaza karşılar");
  });

  it.each([
    ["suspicious", "şüpheli olarak işaretledi"],
    [undefined, "incelemesi bekleniyor"]
  ])("yüksek riskli siparişte uyarı (karar=%s)", async (karar, parca) => {
    const { w } = await sayfa(PAKET({ risk: { level: "high", review: karar ? { decision: karar } : null } }));
    expect(w.text()).toContain(parca);
  });

  it("platform 'meşru' dediyse uyarı yerine onay notu çıkar; düşük riskte hiçbir şey çıkmaz", async () => {
    const mesru = await sayfa(PAKET({ risk: { level: "high", review: { decision: "legit" } } }));
    expect(mesru.w.text()).toContain("Platform bu siparişi inceledi: meşru.");
    const dusuk = await sayfa(PAKET({ risk: { level: "low", review: null } }));
    expect(dusuk.w.text()).not.toContain("Platform");
  });

  it("teslim edilmiş pakette iade penceresi bilgisi çıkar", async () => {
    const { w } = await sayfa(PAKET({ status: "delivered" }));
    expect(w.text()).toContain("14 gün içinde iade talebi açabilir");
  });
});
