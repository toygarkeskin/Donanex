// @vitest-environment jsdom
import { describe, it, expect, beforeEach, afterEach, vi } from "vitest";
import { flushPromises } from "@vue/test-utils";

vi.mock("../src/lib/api", async (orijinal) => {
  const gercek = await orijinal();
  const cagri = vi.fn();
  const api = Object.assign(cagri, { get: vi.fn(), post: vi.fn(), put: vi.fn(), patch: vi.fn(), delete: vi.fn() });
  return { ...gercek, api, refreshAccessToken: vi.fn(() => Promise.resolve(null)), oturumIziVar: () => false };
});
vi.mock("qrcode", () => ({ default: { toDataURL: vi.fn(async (adres) => `data:image/png;base64,${adres}`) } }));

import { api } from "../src/lib/api";
import VaryantYonetimi from "../src/components/VaryantYonetimi.vue";
import QrGiris from "../src/components/QrGiris.vue";
import { useToastStore } from "../src/stores/toast";
import { ac, para, hata, temizle } from "./destek.js";

beforeEach(() => {
  vi.clearAllMocks();
  vi.spyOn(console, "warn").mockImplementation(() => {});
});
afterEach(() => {
  temizle();
  vi.useRealTimers();
  vi.restoreAllMocks();
});

describe("Varyant yönetimi", () => {
  const PROPS = { storeId: "m1", productId: "p1", productName: "SSD 1 TB", storeSlug: "ilk" };
  const YOL = "/stores/m1/products/p1";
  const grupsuz = (ek = {}) => ({ group: null, sku: "SSD-1TB", options: {}, storeGroups: [], siblings: [], ...ek });
  const GRUP = { id: "g1", name: "Samsung SSD", axes: ["Kapasite", "Renk"] };
  const gruplu = (ek = {}) => ({
    group: GRUP,
    sku: "SSD-1TB",
    options: { Kapasite: "1 TB", Renk: "Siyah" },
    storeGroups: [],
    siblings: [
      { id: "p1", sku: "SSD-1TB", stock: 5, status: "active", price: para(300000), options: { Kapasite: "1 TB", Renk: "Siyah" } },
      { id: "p2", sku: "SSD-2TB", stock: 0, status: "draft", price: para(500000), options: { Kapasite: "2 TB" } }
    ],
    ...ek
  });
  const goster = (veri) => {
    api.get.mockResolvedValue(veri);
    return ac(VaryantYonetimi, { props: PROPS });
  };
  const girdi = (w, etiket) => w.findAll("label").find((l) => l.text().startsWith(etiket)).find("input");
  const dugme = (w, metin) => w.findAll("button").find((b) => b.text() === metin);
  const gonder = async (w, baslik) => {
    await w.findAll("form").find((f) => f.find("h3").text() === baslik).trigger("submit");
    await flushPromises();
  };

  it("stok kodu olmayan ürüne önce stok kodu girmesi söylenir; varyant formu çıkmaz", async () => {
    const { w } = await goster(grupsuz({ sku: null }));
    expect(api.get).toHaveBeenCalledWith(`${YOL}/variants`);
    expect(w.text()).toContain("önce bu ürüne bir stok kodu girip kaydedin");
    expect(w.text()).not.toContain("Bu ürünü varyantlı yap");
  });

  it("grup adı ürün adıyla dolar; seçenek türleri virgülle ayrılır, boşluklar toparlanır, en çok 3 alınır", async () => {
    const { w } = await goster(grupsuz());
    expect(girdi(w, "Grup adı").element.value).toBe("SSD 1 TB");
    expect(dugme(w, "Varyant grubu oluştur").attributes("disabled")).toBeDefined();
    await girdi(w, "Seçenek türleri").setValue(" Kapasite ,  Ana   Renk, ,Boyut, Fazla");
    const etiketler = w.findAll("label").filter((l) => l.text().startsWith("Bu ürünün")).map((l) => l.text());
    expect(etiketler).toEqual(["Bu ürünün Kapasite değeri", "Bu ürünün Ana Renk değeri", "Bu ürünün Boyut değeri"]);
    expect(dugme(w, "Varyant grubu oluştur").attributes("disabled")).toBeUndefined();
  });

  it("varyant grubu oluşturulur; sunucu mesajı gösterilir, yeniden yüklenir ve 'degisti' yayılır", async () => {
    api.post.mockResolvedValue({ message: "Varyant grubu oluşturuldu." });
    const { w, pinia } = await goster(grupsuz());
    await girdi(w, "Seçenek türleri").setValue("Kapasite, Renk");
    await girdi(w, "Bu ürünün Kapasite").setValue("1 TB");
    api.get.mockResolvedValue(gruplu());
    await gonder(w, "Bu ürünü varyantlı yap");
    expect(api.post).toHaveBeenCalledWith(`${YOL}/variant-group`, {
      name: "SSD 1 TB",
      axes: ["Kapasite", "Renk"],
      options: { Kapasite: "1 TB", Renk: "" }
    });
    expect(useToastStore(pinia).items.at(-1).message).toBe("Varyant grubu oluşturuldu.");
    expect(w.emitted("degisti")).toHaveLength(1);
    expect(w.text()).toContain("Grup: Samsung SSD");
  });

  it("var olan gruba eklerken o grubun seçenek türleri sorulur", async () => {
    api.put.mockResolvedValue({ message: "Gruba eklendi." });
    const { w } = await goster(grupsuz({ storeGroups: [{ id: "g1", name: "Samsung SSD", size: 2, axes: ["Kapasite"] }] }));
    expect(dugme(w, "Gruba ekle").attributes("disabled")).toBeDefined();
    await w.find("select").setValue("g1");
    await girdi(w, "Kapasite").setValue("4 TB");
    await gonder(w, "Ya da var olan bir gruba ekle");
    expect(api.put).toHaveBeenCalledWith(`${YOL}/variant`, { groupId: "g1", options: { Kapasite: "4 TB" } });
  });

  it("gruptaki ürünler listelenir: bu ürün işaretli ve bağlantısız, ötekiler düzenleme sayfasına bağlı; eksik seçenek tire olur", async () => {
    const { w } = await goster(gruplu());
    const satirlar = w.findAll("li");
    expect(satirlar[0].text()).toContain("Kapasite: 1 TB · Renk: Siyah (bu ürün)");
    expect(satirlar[0].find("a").exists()).toBe(false);
    expect(satirlar[1].find("a").text()).toBe("Kapasite: 2 TB · Renk: —");
    expect(satirlar[1].text()).toContain("SSD-2TB · stok 0 · draft");
    expect(satirlar[1].text()).toContain("₺5.000,00");
    expect(satirlar[0].text()).not.toContain("active");
  });

  it("bu ürünün seçenekleri mevcut değerlerle dolar ve kaydedilir; 'Gruptan çıkar' grubu boşaltır", async () => {
    api.put.mockResolvedValue({ message: "Kaydedildi." });
    const { w } = await goster(gruplu());
    const secenekFormu = w.findAll("form").find((f) => f.find("h3").text() === "Bu ürünün seçenekleri");
    const [kapasite] = secenekFormu.findAll("input");
    expect(kapasite.element.value).toBe("1 TB");
    await kapasite.setValue("1,5 TB");
    await gonder(w, "Bu ürünün seçenekleri");
    expect(api.put).toHaveBeenCalledWith(`${YOL}/variant`, { groupId: "g1", options: { Kapasite: "1,5 TB", Renk: "Siyah" } });
    await dugme(w, "Gruptan çıkar").trigger("click");
    await flushPromises();
    expect(api.put).toHaveBeenLastCalledWith(`${YOL}/variant`, { groupId: null });
  });

  it("yeni varyant: boş fiyat gönderilmez (bu ürünün fiyatı kullanılır), stok sayıya çevrilir, başarıda form temizlenir", async () => {
    api.post.mockResolvedValue({ message: "Varyant eklendi." });
    const { w } = await goster(gruplu());
    const form = w.findAll("form").find((f) => f.find("h3").text() === "Yeni varyant ekle");
    const [kapasite, renk] = form.findAll("input");
    await kapasite.setValue("4 TB");
    await renk.setValue("Mavi");
    await girdi(w, "Stok kodu").setValue("SSD-4TB");
    await girdi(w, "Başlangıç stoğu").setValue("7");
    await gonder(w, "Yeni varyant ekle");
    expect(api.post).toHaveBeenCalledWith(`${YOL}/variants`, {
      options: { Kapasite: "4 TB", Renk: "Mavi" },
      sku: "SSD-4TB",
      price: undefined,
      stock: 7
    });
    expect(girdi(w, "Stok kodu").element.value).toBe("");
  });

  it("başlangıç stoğu boş bırakılırsa 0 gönderilir", async () => {
    api.post.mockResolvedValue({ message: "Varyant eklendi." });
    const { w } = await goster(gruplu());
    await girdi(w, "Stok kodu").setValue("SSD-8TB");
    await girdi(w, "Başlangıç stoğu").setValue("");
    await gonder(w, "Yeni varyant ekle");
    expect(api.post.mock.calls[0][1].stock).toBe(0);
  });

  it("varyant eklenemezse hata gösterilir ve yazılanlar kaybolmaz; 'degisti' yayılmaz", async () => {
    api.post.mockRejectedValue(hata("Bu stok kodu kullanılıyor."));
    const { w } = await goster(gruplu());
    await girdi(w, "Stok kodu").setValue("SSD-1TB");
    await girdi(w, "Fiyat").setValue("4999,90");
    await gonder(w, "Yeni varyant ekle");
    expect(api.post.mock.calls[0][1].price).toBe("4999,90");
    expect(w.text()).toContain("Bu stok kodu kullanılıyor.");
    expect(girdi(w, "Stok kodu").element.value).toBe("SSD-1TB");
    expect(w.emitted("degisti")).toBeUndefined();
  });

  it("yükleme hatası gösterilir; başka ürüne geçilince yeniden yüklenir", async () => {
    api.get.mockRejectedValueOnce(hata("Yetkiniz yok.")).mockResolvedValue(grupsuz());
    const { w } = await ac(VaryantYonetimi, { props: PROPS });
    expect(w.text()).toContain("Yetkiniz yok.");
    await w.setProps({ productId: "p9" });
    await flushPromises();
    expect(api.get).toHaveBeenLastCalledWith("/stores/m1/products/p9/variants");
    expect(w.text()).not.toContain("Yetkiniz yok.");
  });
});

describe("QR ile giriş", () => {
  const BASLANGIC = new Date("2026-03-10T10:00:00Z");
  const istek = (ek = {}) => ({
    pairingId: "e1",
    pollToken: "t1",
    code: "4821",
    scanUrl: "https://donanex.test/qr/e1",
    expiresAt: new Date(BASLANGIC.getTime() + 120000).toISOString(),
    ...ek
  });
  const qr = async ({ basla = istek(), props = { authRequestId: "ar1" } } = {}) => {
    vi.useFakeTimers({ toFake: ["setInterval", "clearInterval", "Date"] });
    vi.setSystemTime(BASLANGIC);
    api.post.mockImplementation((yol) => {
      if (yol === "/auth/qr/start") return basla instanceof Error ? Promise.reject(basla) : Promise.resolve(basla);
      return Promise.resolve({ status: "pending" });
    });
    return ac(QrGiris, { props });
  };
  const sorgula = (yanit) =>
    api.post.mockImplementation((yol) => {
      if (yol === "/auth/qr/start") return Promise.resolve(istek());
      return yanit instanceof Error ? Promise.reject(yanit) : Promise.resolve(yanit);
    });
  const ilerle = async (ms) => {
    vi.advanceTimersByTime(ms);
    await flushPromises();
  };
  const sorguSayisi = () => api.post.mock.calls.filter(([y]) => y === "/auth/qr/poll").length;

  it("açılınca QR, tek kullanımlık kod ve kalan süre gösterilir", async () => {
    const { w } = await qr();
    expect(api.post).toHaveBeenCalledWith("/auth/qr/start", {});
    expect(w.find("img").attributes("src")).toBe("data:image/png;base64,https://donanex.test/qr/e1");
    expect(w.text()).toContain("4821");
    expect(w.text()).toContain("Kod 120 saniye geçerli");
  });

  it("2 saniyede bir eşleştirme bilgisi ve giriş isteğiyle sorar; beklemedeyken sürer", async () => {
    const { w } = await qr();
    await ilerle(2000);
    expect(api.post).toHaveBeenCalledWith("/auth/qr/poll", { pairingId: "e1", pollToken: "t1", authRequestId: "ar1" });
    await ilerle(4000);
    expect(sorguSayisi()).toBe(3);
    expect(w.text()).toContain("Kod 114 saniye");
  });

  it("telefondan onaylanınca 'tamam' yayılır ve sorgu durur", async () => {
    const { w } = await qr();
    sorgula({ status: "approved", accessToken: "x" });
    await ilerle(2000);
    expect(w.emitted("tamam")[0][0]).toMatchObject({ status: "approved" });
    expect(w.text()).toContain("Onaylandı, giriş yapılıyor…");
    await ilerle(10000);
    expect(sorguSayisi()).toBe(1);
  });

  it("telefondan reddedilirse bildirilir; 'Yeni QR oluştur' yeniden başlatır", async () => {
    const { w } = await qr();
    sorgula({ status: "denied" });
    await ilerle(2000);
    expect(w.text()).toContain("Giriş isteği telefondan reddedildi.");
    expect(w.emitted("tamam")).toBeUndefined();
    await w.findAll("button").find((b) => b.text() === "Yeni QR oluştur").trigger("click");
    await flushPromises();
    expect(api.post.mock.calls.filter(([y]) => y === "/auth/qr/start")).toHaveLength(2);
    expect(w.text()).toContain("4821");
  });

  it("sunucu süresi doldu derse ya da sayaç sıfırlanırsa kod geçersiz sayılır ve sorgu durur", async () => {
    const a = await qr();
    sorgula({ status: "expired" });
    await ilerle(2000);
    expect(a.w.text()).toContain("QR kodunun süresi doldu.");
    temizle();
    const b = await qr({ basla: istek({ expiresAt: new Date(BASLANGIC.getTime() + 3000).toISOString() }) });
    await ilerle(3000);
    expect(b.w.text()).toContain("QR kodunun süresi doldu.");
    const once = sorguSayisi();
    await ilerle(10000);
    expect(sorguSayisi()).toBe(once);
  });

  it("parolalı giriş isteğinin süresi dolduysa 'sure-doldu' yayılır ve hata gösterilir", async () => {
    const { w } = await qr();
    api.post.mockImplementation((yol) =>
      yol === "/auth/qr/start"
        ? Promise.resolve(istek())
        : Promise.reject(Object.assign(new Error("Giriş isteğinin süresi doldu."), { details: { reason: "auth_request_expired" } }))
    );
    await ilerle(2000);
    expect(w.emitted("sure-doldu")).toHaveLength(1);
    expect(w.text()).toContain("Giriş isteğinin süresi doldu.");
  });

  it("başka bir sorgu hatasında 'sure-doldu' yayılmaz", async () => {
    const { w } = await qr();
    sorgula(hata("Ağ hatası"));
    await ilerle(2000);
    expect(w.emitted("sure-doldu")).toBeUndefined();
    expect(w.text()).toContain("Ağ hatası");
  });

  it("QR başlatılamazsa hata ve yeniden deneme düğmesi çıkar", async () => {
    const { w } = await qr({ basla: hata("Çok fazla deneme.") });
    expect(w.text()).toContain("Çok fazla deneme.");
    expect(w.findAll("button").some((b) => b.text() === "Yeni QR oluştur")).toBe(true);
  });

  it("'Parolayla giriş' kapatma olayı yayar; bileşen kalkınca zamanlayıcılar durur", async () => {
    const { w } = await qr();
    await w.findAll("button").find((b) => b.text().includes("Parolayla giriş")).trigger("click");
    expect(w.emitted("kapat")).toHaveLength(1);
    expect(vi.getTimerCount()).toBe(2);
    temizle();
    expect(vi.getTimerCount()).toBe(0);
  });
});
