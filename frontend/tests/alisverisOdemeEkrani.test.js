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
import PaymentView from "../src/views/shop/PaymentView.vue";
import { ac, yanitla, temizle } from "./destek.js";

const UYE = { id: "u1", fullName: "Ada", email: "ada@x.test", roles: ["CUSTOMER"], isSystemAdmin: false, stores: [] };
const SIPARIS = { orderNumber: "DX-900", trackingCode: "TAKIP-ABC-123" };
const toasts = () => useToastStore().items.map((i) => i.message);
const dugme = (w, ad) => w.findAll("button").find((b) => b.text().includes(ad));

beforeEach(() => {
  vi.clearAllMocks();
  vi.spyOn(console, "warn").mockImplementation(() => {});
  sessionStorage.clear();
});
afterEach(() => {
  vi.useRealTimers();
  vi.unstubAllGlobals();
  temizle();
  vi.restoreAllMocks();
});

async function ode({ mod = "simulated", kayitli = SIPARIS, kullanici = null, query = {} } = {}) {
  if (kayitli) sessionStorage.setItem("donanex.order.o1", JSON.stringify(kayitli));
  yanitla(api, {
    "/payments/methods": mod instanceof Error ? mod : { mode: mod },
    "/cart": new Error("sepet yok")
  });
  return ac(PaymentView, { params: { orderId: "o1" }, query, kullanici });
}

describe("Ödeme ekranı: benzetim kipi", () => {
  it("benzetim uyarısı ve iki düğme çıkar; sipariş no ve takip kodu sekmede saklı kayıttan gelir", async () => {
    const { w } = await ode();
    expect(w.text()).toContain("Bu bir ödeme benzetimidir");
    expect(w.text()).toContain("Kart bilgisi girmeyin.");
    expect(w.text()).toContain("Sipariş DX-900");
    expect(w.text()).toContain("TAKIP-ABC-123");
    expect(dugme(w, "Ödemeyi başarılı tamamla")).toBeTruthy();
    expect(dugme(w, "Ödemeyi başarısız olarak dene")).toBeTruthy();
  });

  it("kip öğrenilemezse benzetim UYDURULMAZ: hata ve 'Yeniden dene' çıkar, ödeme düğmeleri çıkmaz", async () => {
    const { w } = await ode({ mod: new Error("ağ") });
    expect(w.text()).toContain("Ödeme yöntemi yüklenemedi");
    expect(w.text()).not.toContain("Bu bir ödeme benzetimidir");
    expect(dugme(w, "Ödemeyi başarılı tamamla")).toBeUndefined();
    expect(dugme(w, "Kartla öde")).toBeUndefined();
    expect(dugme(w, "Yeniden dene")).toBeTruthy();
  });

  it("sekmedeki sipariş kaydı bozuksa sayfa çökmez; kayıt yok sayılır ve ödeme düğmeleri yine çıkar", async () => {
    sessionStorage.setItem("donanex.order.o1", "{bu json degil");
    const { w } = await ode({ kayitli: null });
    expect(w.text()).toContain("takip kodu bu sekmede bulunamadı");
    expect(dugme(w, "Ödemeyi başarılı tamamla")).toBeTruthy();
  });

  it("'Yeniden dene' kipi bu sefer öğrenirse hata kalkar ve doğru ödeme düğmesi çıkar", async () => {
    const { w } = await ode({ mod: new Error("ağ") });
    yanitla(api, { "/payments/methods": { mode: "iyzico" }, "/cart": new Error("sepet yok") });
    await dugme(w, "Yeniden dene").trigger("click");
    await flushPromises();
    expect(w.text()).not.toContain("Ödeme yöntemi yüklenemedi");
    expect(w.text()).not.toContain("Bu bir ödeme benzetimidir");
    expect(dugme(w, "Kartla öde")).toBeTruthy();
  });

  it("başarılı ödeme: sonuç 'success' ve takip koduyla gider; onay mesajı çıkar; ödeme düğmeleri kaybolur", async () => {
    const { w } = await ode();
    api.post.mockResolvedValue({ status: "paid", orderNumber: "DX-900" });
    await dugme(w, "Ödemeyi başarılı tamamla").trigger("click");
    await flushPromises();
    expect(api.post).toHaveBeenCalledWith("/orders/o1/payment", { outcome: "success", trackingCode: "TAKIP-ABC-123" });
    expect(w.text()).toContain("Ödeme alındı — sipariş DX-900 onaylandı.");
    expect(toasts()).toContain("Ödeme alındı.");
    expect(dugme(w, "Ödemeyi başarılı tamamla")).toBeUndefined();
  });

  it("başarısız ödeme: sipariş iptal ve stok iadesi söylenir", async () => {
    const { w } = await ode();
    api.post.mockResolvedValue({ status: "cancelled", orderNumber: "DX-900" });
    await dugme(w, "Ödemeyi başarısız olarak dene").trigger("click");
    await flushPromises();
    expect(api.post.mock.calls[0][1].outcome).toBe("failure");
    expect(w.text()).toContain("Sipariş iptal edildi ve ürünler stoğa geri alındı.");
    expect(toasts()).toContain("Ödeme başarısız olarak işaretlendi, stok iade edildi.");
  });

  it("işlem sürerken iki düğme de kapanır (çift ödeme olmasın); hata olunca yeniden açılır", async () => {
    const { w } = await ode();
    let bitir;
    api.post.mockReturnValue(new Promise((_, red) => { bitir = red; }));
    await dugme(w, "Ödemeyi başarılı tamamla").trigger("click");
    expect(dugme(w, "İşleniyor…").attributes("disabled")).toBeDefined();
    expect(dugme(w, "Ödemeyi başarısız olarak dene").attributes("disabled")).toBeDefined();
    bitir(new Error("Sipariş zaten ödenmiş."));
    await flushPromises();
    expect(toasts()).toContain("Sipariş zaten ödenmiş.");
    expect(dugme(w, "Ödemeyi başarılı tamamla").attributes("disabled")).toBeUndefined();
  });

  it("takip kodu kaydı yoksa istekte null gider", async () => {
    const { w } = await ode({ kayitli: null, kullanici: UYE });
    api.post.mockResolvedValue({ status: "paid", orderNumber: "DX-900" });
    await dugme(w, "Ödemeyi başarılı tamamla").trigger("click");
    await flushPromises();
    expect(api.post.mock.calls[0][1].trackingCode).toBeNull();
  });
});

describe("Ödeme ekranı: misafir ve üye", () => {
  it("misafirde takip kodu kaydı yoksa 'sekme bulunamadı' uyarısı çıkar; üyede çıkmaz", async () => {
    expect((await ode({ kayitli: null })).w.text()).toContain("takip kodu bu sekmede bulunamadı");
    expect((await ode({ kayitli: null, kullanici: UYE })).w.text()).not.toContain("takip kodu bu sekmede bulunamadı");
  });

  it("ödeme sonrası misafire 'Siparişimi takip et' ve hesap oluşturma önerisi, üyeye 'Siparişlerime git' çıkar", async () => {
    const m = await ode();
    api.post.mockResolvedValue({ status: "paid", orderNumber: "DX-900" });
    await dugme(m.w, "Ödemeyi başarılı tamamla").trigger("click");
    await flushPromises();
    expect(m.w.text()).toContain("Siparişimi takip et");
    expect(m.w.text()).toContain("Hesap oluşturursanız");
    expect(m.w.text()).not.toContain("Siparişlerime git");
    const u = await ode({ kullanici: UYE });
    await dugme(u.w, "Ödemeyi başarılı tamamla").trigger("click");
    await flushPromises();
    expect(u.w.text()).toContain("Siparişlerime git");
    expect(u.w.text()).not.toContain("Hesap oluşturursanız");
  });

  it("takip kodu panoya kopyalanır ve 'Kopyalandı' yazar; pano reddederse yönerge bildirilir", async () => {
    const yaz = vi.fn().mockResolvedValue();
    vi.stubGlobal("navigator", { ...navigator, clipboard: { writeText: yaz } });
    const { w } = await ode();
    await dugme(w, "Kopyala").trigger("click");
    await flushPromises();
    expect(yaz).toHaveBeenCalledWith("TAKIP-ABC-123");
    expect(w.text()).toContain("Kopyalandı");
    yaz.mockRejectedValue(new Error("izin yok"));
    await dugme(w, "Kopyal").trigger("click");
    await flushPromises();
    expect(toasts()).toContain("Kodu seçip kopyalayabilirsiniz.");
  });
});

describe("Ödeme ekranı: gerçek ödeme (iyzico)", () => {
  it("'Kartla öde' sağlayıcının güvenli sayfasına gider; kart bilgisi alanı yoktur", async () => {
    const assign = vi.fn();
    vi.stubGlobal("location", { ...window.location, assign });
    const { w } = await ode({ mod: "iyzico" });
    expect(w.find("input").exists()).toBe(false);
    expect(w.text()).toContain("Donanex kart bilgisi görmez ve saklamaz");
    expect(w.text()).not.toContain("Bu bir ödeme benzetimidir");
    api.post.mockResolvedValue({ paymentPageUrl: "https://odeme.iyzico.test/form/abc" });
    await dugme(w, "Kartla öde").trigger("click");
    await flushPromises();
    expect(api.post).toHaveBeenCalledWith("/orders/o1/checkout-form", { trackingCode: "TAKIP-ABC-123" });
    expect(assign).toHaveBeenCalledWith("https://odeme.iyzico.test/form/abc");
  });

  it("form açılamazsa hata bildirilir, yönlendirme yapılmaz ve düğme yeniden açılır", async () => {
    const assign = vi.fn();
    vi.stubGlobal("location", { ...window.location, assign });
    const { w } = await ode({ mod: "iyzico" });
    api.post.mockRejectedValue(new Error("Sağlayıcıya ulaşılamadı."));
    await dugme(w, "Kartla öde").trigger("click");
    await flushPromises();
    expect(toasts()).toContain("Sağlayıcıya ulaşılamadı.");
    expect(assign).not.toHaveBeenCalled();
    expect(dugme(w, "Kartla öde").attributes("disabled")).toBeUndefined();
  });
});

describe("Ödeme ekranı: sağlayıcıdan dönüş (?sonuc=)", () => {
  it("'odendi' onay mesajı gösterir; yeniden ödeme düğmesi çıkmaz, devam yolları çıkar", async () => {
    const { w } = await ode({ mod: "iyzico", query: { sonuc: "odendi" }, kullanici: UYE });
    expect(w.text()).toContain("Ödeme alındı, siparişiniz onaylandı.");
    expect(dugme(w, "Kartla öde")).toBeUndefined();
    expect(dugme(w, "Yeniden dene")).toBeUndefined();
    expect(w.text()).toContain("Siparişlerime git");
  });

  it("'inceleme' bilgi mesajı gösterir ve yeniden ödeme önermez (çifte çekim olmasın)", async () => {
    const { w } = await ode({ mod: "iyzico", query: { sonuc: "inceleme" } });
    expect(w.text()).toContain("ödeme kuruluşunun incelemesinde");
    expect(dugme(w, "Kartla öde")).toBeUndefined();
    expect(dugme(w, "Yeniden dene")).toBeUndefined();
  });

  it("'bekliyor' bilgi mesajı gösterir ve yeniden ödeme önermez (çifte çekim olmasın)", async () => {
    const { w } = await ode({ mod: "iyzico", query: { sonuc: "bekliyor" } });
    expect(w.text()).toContain("sonucu henüz gelmedi");
    expect(dugme(w, "Kartla öde")).toBeUndefined();
    expect(dugme(w, "Yeniden dene")).toBeUndefined();
  });

  it("'iade' paranın geri döneceğini söyler ve yeniden ödeme önermez", async () => {
    const { w } = await ode({ mod: "iyzico", query: { sonuc: "iade" } });
    expect(w.text()).toContain("otomatik olarak iade edilecek");
    expect(dugme(w, "Kartla öde")).toBeUndefined();
    expect(dugme(w, "Yeniden dene")).toBeUndefined();
  });

  it("'basarisiz' ve 'hata' durumunda 'Yeniden dene' çıkar; hata mesajı çekim yapıldıysa destek ister", async () => {
    const b = await ode({ mod: "iyzico", query: { sonuc: "basarisiz" } });
    expect(b.w.text()).toContain("Ödeme tamamlanamadı.");
    expect(dugme(b.w, "Yeniden dene")).toBeTruthy();
    const h = await ode({ mod: "iyzico", query: { sonuc: "hata" } });
    expect(h.w.text()).toContain("Kartınızdan çekim yapıldıysa destek ekibimizle iletişime geçin.");
    expect(dugme(h.w, "Yeniden dene")).toBeTruthy();
  });

  it("'Yeniden dene' adresteki sonucu temizler ve yeni ödeme formu ister", async () => {
    const assign = vi.fn();
    vi.stubGlobal("location", { ...window.location, assign });
    const { w, yonlendirici } = await ode({ mod: "iyzico", query: { sonuc: "basarisiz" } });
    api.post.mockResolvedValue({ paymentPageUrl: "https://odeme.iyzico.test/form/yeni" });
    await dugme(w, "Yeniden dene").trigger("click");
    await flushPromises();
    expect(yonlendirici.replace).toHaveBeenCalledWith({ query: {} });
    expect(assign).toHaveBeenCalledWith("https://odeme.iyzico.test/form/yeni");
  });

  it("bilinmeyen ?sonuc= değeri hiçbir mesaj çıkarmaz (adresteki değer ödemeyi 'onaylamaz')", async () => {
    const { w } = await ode({ mod: "iyzico", query: { sonuc: "odendi_gibi" } });
    expect(w.text()).not.toContain("siparişiniz onaylandı");
    expect(dugme(w, "Kartla öde")).toBeTruthy();
  });
});
