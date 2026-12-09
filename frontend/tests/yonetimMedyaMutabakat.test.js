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
import MediaView from "../src/views/admin/MediaView.vue";
import ReconciliationView from "../src/views/admin/ReconciliationView.vue";
import { ac, yanitla, hata, temizle } from "./destek.js";

const YONETICI = { fullName: "Y", email: "y@x.test", roles: ["SYSTEM_ADMIN"], isSystemAdmin: true, stores: [] };
const toasts = () => useToastStore().items.map((i) => i.message);
const onayDugmesi = (ad) => [...document.body.querySelectorAll("button")].filter((b) => b.textContent.trim() === ad).at(-1);
const dugme = (w, ad) => w.findAll("button").find((b) => b.text() === ad);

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

/* ---------------------------------------------------------------------- medya */

const GORSEL = (ek) => ({
  id: "m1", originalName: "kapak.png", url: "/u/kapak.png", altText: "Kapak", tags: ["kapak", "yaz"], source: "Stüdyo",
  rightsStatus: "owned", publishable: true, width: 800, height: 600, sizeBytes: 204800, mimeType: "image/png",
  createdAt: "2026-11-01T10:00:00Z", archivedAt: null, ...ek
});
async function medya(items = [GORSEL()], kullanim = []) {
  yanitla(api, {
    "/admin/media/m1/usage": { usage: kullanim },
    "/admin/media": { items, total: items.length, page: 1, pages: 1 }
  });
  return ac(MediaView, { kullanici: YONETICI });
}
const yazIstegi = () => api.get.mock.calls.map((c) => c[0]).filter((y) => y.startsWith("/admin/media?") || y === "/admin/media").at(-1);
async function dosyaSec(w, dosya) {
  const girdi = w.find("#medya-dosya");
  Object.defineProperty(girdi.element, "files", { value: [dosya], configurable: true });
  await girdi.trigger("change");
}
const png = (boyut = 1000, tur = "image/png", ad = "yeni.png") => {
  const f = new File(["x"], ad, { type: tur });
  Object.defineProperty(f, "size", { value: boyut });
  return f;
};

describe("Yönetici: medya kütüphanesi", () => {
  it("başlık yönetici metniyle gelir; görseller yayın durumuyla listelenir", async () => {
    const { w } = await medya([GORSEL(), GORSEL({ id: "m2", originalName: "belirsiz.png", publishable: false })]);
    expect(w.text()).toContain("Platform görselleri");
    const kartlar = w.findAll("ul button[aria-label$='seç']");
    expect(kartlar).toHaveLength(2);
    expect(kartlar[0].text()).toContain("Yayınlanabilir");
    expect(kartlar[1].text()).toContain("Hakkı belirsiz");
  });

  it("görsel yoksa boş durum; arşiv süzgecinde başka başlık çıkar", async () => {
    const { w } = await medya([]);
    expect(w.text()).toContain("Henüz görsel yok");
    await w.find("input[type=checkbox]").setValue(true);
    await flushPromises();
    expect(w.text()).toContain("Arşivde görsel yok");
    expect(yazIstegi()).toContain("arsiv=1");
  });

  it("yükleme hatası uyarı çıkarır; 'Tekrar dene' yeniden ister", async () => {
    yanitla(api, { "/admin/media": hata("Kütüphane açılamadı") });
    const { w } = await ac(MediaView, { kullanici: YONETICI });
    expect(w.text()).toContain("Kütüphane açılamadı");
    expect(w.text()).not.toContain("Henüz görsel yok");
    yanitla(api, { "/admin/media": { items: [], total: 0, page: 1, pages: 1 } });
    await dugme(w, "Tekrar dene").trigger("click");
    await flushPromises();
    expect(w.text()).not.toContain("Kütüphane açılamadı");
  });

  it("arama 300 ms bekletilir; yayın süzgeci sorguya yazılır ve seçimi kapatır", async () => {
    const { w } = await medya();
    await w.find("ul button[aria-label$='seç']").trigger("click");
    await flushPromises();
    expect(w.find("aside").exists()).toBe(true);
    await w.find("#medya-yayin").setValue("0");
    await flushPromises();
    expect(yazIstegi()).toContain("yayinlanabilir=0");
    expect(w.find("aside").exists()).toBe(false);
    vi.useFakeTimers({ toFake: ["setTimeout", "clearTimeout"] });
    const once = api.get.mock.calls.length;
    await w.find("#medya-ara").setValue("kapak");
    vi.advanceTimersByTime(250);
    expect(api.get.mock.calls.length).toBe(once);
    vi.advanceTimersByTime(60);
    vi.useRealTimers();
    await flushPromises();
    expect(yazIstegi()).toContain("q=kapak");
  });

  it("SVG ve 5 MB üstü dosya reddedilir; geçerli dosya kabul edilir", async () => {
    const { w } = await medya();
    await dosyaSec(w, png(1000, "image/svg+xml", "logo.svg"));
    expect(w.text()).toContain("Yalnızca PNG, JPEG ve WebP yüklenebilir (SVG kabul edilmez).");
    await dosyaSec(w, png(5 * 1024 * 1024 + 1));
    expect(w.text()).toContain("Görsel en fazla 5 MB olabilir.");
    await dosyaSec(w, png(5 * 1024 * 1024));
    expect(w.text()).not.toContain("en fazla 5 MB olabilir.");
    expect(w.text()).not.toContain("Yalnızca PNG");
  });

  it("dosya seçmeden yüklenemez; yüklemede üstbilgiler kodlanıp gönderilir, yeni görsel seçilir", async () => {
    const { w } = await medya();
    await w.find("form").trigger("submit");
    expect(w.text()).toContain("Önce bir görsel seçin.");
    expect(api).not.toHaveBeenCalled();
    await dosyaSec(w, png(1000, "image/png", "ürün görseli.png"));
    await w.find("#medya-alt").setValue("Açıklama");
    await w.find("#medya-etiket").setValue("a, b");
    await w.find("#medya-kaynak").setValue("Kendi çekimimiz");
    api.mockResolvedValue({ message: "Görsel yüklendi.", media: GORSEL({ id: "m1", originalName: "yeni.png" }) });
    await w.find("form").trigger("submit");
    await flushPromises();
    const [yol, secenek] = api.mock.calls[0];
    expect(yol).toBe("/admin/media");
    expect(secenek.method).toBe("POST");
    expect(secenek.headers["Content-Type"]).toBe("image/png");
    expect(secenek.headers["X-Dosya-Adi"]).toBe(encodeURIComponent("ürün görseli.png"));
    expect(secenek.headers["X-Alt-Metin"]).toBe(encodeURIComponent("Açıklama"));
    expect(secenek.headers["X-Hak-Durumu"]).toBe("unknown");
    expect(toasts()).toContain("Görsel yüklendi.");
    expect(w.find("aside").exists()).toBe(true);
    expect(w.find("#medya-alt").element.value).toBe("");
  });

  it("yükleme reddedilirse hata formda gösterilir ve alanlar korunur", async () => {
    const { w } = await medya();
    await dosyaSec(w, png());
    await w.find("#medya-alt").setValue("Kalsın");
    api.mockRejectedValue(new Error("Görsel içeriği geçersiz."));
    await w.find("form").trigger("submit");
    await flushPromises();
    expect(w.text()).toContain("Görsel içeriği geçersiz.");
    expect(w.find("#medya-alt").element.value).toBe("Kalsın");
  });

  it("görsel seçilince ayrıntı, ölçü ve kullanım yerleri gelir; kullanılmıyorsa bunu söyler", async () => {
    const { w } = await medya([GORSEL()], [{ kind: "brand", id: "b1", name: "Acme", field: "logo" }]);
    await w.find("ul button[aria-label$='seç']").trigger("click");
    await flushPromises();
    const yan = w.find("aside").text();
    expect(yan).toContain("800×600");
    expect(yan).toContain("200 KB");
    expect(yan).toContain("Marka: Acme");
    expect(yan).toContain("(logo)");
    expect(w.find("#d-etiket").element.value).toBe("kapak, yaz");
    const bos = await medya();
    await bos.w.find("ul button[aria-label$='seç']").trigger("click");
    await flushPromises();
    expect(bos.w.find("aside").text()).toContain("Henüz hiçbir yerde kullanılmıyor.");
  });

  it("hakkı belirsiz görselde yayın uyarısı çıkar; hakkı bilinen görselde çıkmaz", async () => {
    const belirsiz = await medya([GORSEL({ publishable: false, rightsStatus: "unknown" })]);
    await belirsiz.w.find("ul button[aria-label$='seç']").trigger("click");
    await flushPromises();
    expect(belirsiz.w.find("aside").text()).toContain("yayına çıkamaz");
    const iyi = await medya();
    await iyi.w.find("ul button[aria-label$='seç']").trigger("click");
    await flushPromises();
    expect(iyi.w.find("aside").text()).not.toContain("yayına çıkamaz");
  });

  it("bilgi kaydı: alt metin, etiket, kaynak ve hak gider; liste yenilenir", async () => {
    const { w } = await medya();
    await w.find("ul button[aria-label$='seç']").trigger("click");
    await flushPromises();
    await w.find("#d-hak").setValue("licensed");
    await w.find("#d-alt").setValue("Yeni alt");
    api.patch.mockResolvedValue({ message: "Bilgiler kaydedildi.", media: GORSEL({ altText: "Yeni alt", rightsStatus: "licensed" }) });
    const once = api.get.mock.calls.length;
    await w.find("aside form").trigger("submit");
    await flushPromises();
    expect(api.patch).toHaveBeenCalledWith("/admin/media/m1", { altText: "Yeni alt", tags: "kapak, yaz", source: "Stüdyo", rightsStatus: "licensed" });
    expect(toasts()).toContain("Bilgiler kaydedildi.");
    expect(api.get.mock.calls.length).toBeGreaterThan(once);
  });

  it("arşivleme onay ister; onayda arşivlenir ve seçim kapanır; hata bildirilir", async () => {
    const { w } = await medya();
    await w.find("ul button[aria-label$='seç']").trigger("click");
    await flushPromises();
    await dugme(w, "Arşivle").trigger("click");
    expect(api.post).not.toHaveBeenCalled();
    expect(document.body.textContent).toContain("Görsel arşivlensin mi?");
    api.post.mockRejectedValueOnce(new Error("Görsel bir bannerda kullanılıyor."));
    await flushPromises();
    onayDugmesi("Arşivle").click();
    await flushPromises();
    expect(toasts()).toContain("Görsel bir bannerda kullanılıyor.");
    expect(w.find("aside").exists()).toBe(true);
    await dugme(w, "Arşivle").trigger("click");
    api.post.mockResolvedValue({ message: "Görsel arşivlendi." });
    await flushPromises();
    onayDugmesi("Arşivle").click();
    await flushPromises();
    expect(api.post).toHaveBeenLastCalledWith("/admin/media/m1/archive");
    expect(toasts()).toContain("Görsel arşivlendi.");
    expect(w.find("aside").exists()).toBe(false);
  });

  it("arşivdeki görsel düzenlenemez", async () => {
    const { w } = await medya([GORSEL({ archivedAt: "2026-11-05T10:00:00Z" })]);
    await w.find("ul button[aria-label$='seç']").trigger("click");
    await flushPromises();
    expect(w.find("aside").text()).toContain("Bu görsel arşivde; düzenlenemez.");
    expect(w.find("aside form").exists()).toBe(false);
  });
});

/* ------------------------------------------------------------------ mutabakat */

const GUN = (day, ek) => ({ day, payments: 2, orderTotal: 500000, discount: 0, collected: 500000, refunds: 0, net: 500000, commission: 50000, payout: 450000, ...ek });
const RAPOR = (ek) => ({
  totals: { payments: 5, orderTotal: 1250000, discount: 20000, collected: 1230000, refunds: 100000, net: 1130000, commission: 113000, payout: 1017000 },
  days: [GUN("2026-12-08"), GUN("2026-12-07", { payments: 0, orderTotal: 0, collected: 0, refunds: 0, net: 0, commission: 0, payout: 0 })],
  issues: [], ...ek
});
async function mutabakat(rapor = RAPOR()) {
  yanitla(api, { "/admin/reconciliation": rapor });
  vi.useFakeTimers({ toFake: ["Date"], now: new Date("2026-12-09T10:00:00Z") });
  const r = await ac(ReconciliationView, { kullanici: YONETICI });
  vi.useRealTimers();
  return r;
}

describe("Yönetici: mutabakat", () => {
  it("varsayılan aralık son 30 gündür; toplamlar gösterilir", async () => {
    const { w } = await mutabakat();
    expect(api.get.mock.calls[0][0]).toBe("/admin/reconciliation?from=2026-11-10&to=2026-12-09");
    const toplam = w.find("section[aria-label='Dönem toplamı']").text();
    for (const p of ["12.500,00", "12.300,00", "11.300,00", "10.170,00"]) expect(toplam).toContain(p);
  });

  it("hazır aralık düğmeleri tarihi yeniden kurar ve yeniden ister", async () => {
    const { w } = await mutabakat();
    vi.useFakeTimers({ toFake: ["Date"], now: new Date("2026-12-09T10:00:00Z") });
    await dugme(w, "7 gün").trigger("click");
    vi.useRealTimers();
    await flushPromises();
    expect(api.get.mock.calls.at(-1)[0]).toBe("/admin/reconciliation?from=2026-12-03&to=2026-12-09");
  });

  it("tutarsızlık yoksa 'Yok ✓' çıkar", async () => {
    expect((await mutabakat()).w.find("#tutarsizlik-baslik").text()).toContain("Yok ✓");
  });

  it("tutarsızlıklar Türkçe açıklama, sipariş no, mağaza ve tutarlarla listelenir; bilinmeyen kod ham görünür", async () => {
    const { w } = await mutabakat(RAPOR({ issues: [
      { code: "duplicate_payment", orderNumber: "DX-1", storeName: "Teknoloji Evi", expected: 100000, actual: 200000, at: "2026-12-01T10:00:00Z" },
      { code: "yeni_kod", orderNumber: "DX-2", expected: 0, actual: 5000 }
    ] }));
    expect(w.find("#tutarsizlik-baslik").text()).toContain("2");
    const li = w.findAll("section[aria-labelledby='tutarsizlik-baslik'] li");
    expect(li[0].text()).toContain("Birden çok başarılı ödeme");
    expect(li[0].text()).toContain("DX-1");
    expect(li[0].text()).toContain("Teknoloji Evi");
    expect(li[0].text()).toContain("beklenen ₺1.000,00, kayıtlı ₺2.000,00");
    expect(li[1].text()).toContain("yeni_kod");
    expect(li[1].text()).not.toContain("·  ·");
  });

  it("hareketsiz günler varsayılan gizli; kutu kapatılınca görünür; hiç hareket yoksa mesaj çıkar", async () => {
    const { w } = await mutabakat();
    expect(w.findAll("tbody tr")).toHaveLength(1);
    await w.find("section[aria-labelledby='gunluk-baslik'] input[type=checkbox]").setValue(false);
    expect(w.findAll("tbody tr")).toHaveLength(2);
    const bos = await mutabakat(RAPOR({ days: [] }));
    expect(bos.w.text()).toContain("Bu aralıkta hareket yok.");
  });

  it("yükleme hatası uyarı çıkarır, rapor çizilmez", async () => {
    yanitla(api, { "/admin/reconciliation": hata("Rapor hazırlanamadı") });
    const { w } = await ac(ReconciliationView, { kullanici: YONETICI });
    expect(w.text()).toContain("Rapor hazırlanamadı");
    expect(w.find("section[aria-label='Dönem toplamı']").exists()).toBe(false);
  });
});
