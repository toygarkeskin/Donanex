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
import { useToastStore } from "../src/stores/toast.js";
import StoreTicketsView from "../src/views/store/TicketsView.vue";
import StoreSettingsView from "../src/views/store/SettingsView.vue";
import ProductImportView from "../src/views/store/ProductImportView.vue";
import { ac, yanitla, hata, temizle } from "./destek.js";

const SAHIP = {
  fullName: "Sahip", email: "s@donanex.test", roles: ["STORE_OWNER"], isSystemAdmin: false,
  stores: [{ id: "m1", slug: "teknoloji-evi", name: "Teknoloji Evi" }]
};
const P = { storeSlug: "teknoloji-evi" };
const toasts = () => useToastStore().items.map((i) => i.message);

beforeEach(() => {
  vi.clearAllMocks();
  vi.spyOn(console, "warn").mockImplementation(() => {});
  window.scrollTo = () => {};
  Element.prototype.scrollIntoView = () => {};
});
afterEach(() => {
  vi.useRealTimers();
  temizle();
  vi.restoreAllMocks();
});

/* ------------------------------------------------------------------- destek */

const TALEP = (ek) => ({ id: "t1", reference: "DT-1", subject: "Kargom gelmedi", fullName: "Ada", email: "ada@x.test", status: "open", priority: "normal", createdAt: "2026-11-01T10:00:00Z", ...ek });
const AYRINTI = (ek) => ({ ...TALEP(), message: "Üç gündür bekliyorum", messages: [], attachments: [], ...ek });
async function talepler(liste = [TALEP()], ayrinti = AYRINTI()) {
  yanitla(api, { "/stores/m1/tickets/t1": ayrinti, "/stores/m1/tickets": { items: liste, total: liste.length, page: 1, pages: 1 } });
  return ac(StoreTicketsView, { params: P, kullanici: SAHIP });
}
const sonListe = () => api.get.mock.calls.map((c) => c[0]).filter((y) => y.startsWith("/stores/m1/tickets?")).at(-1);
const satiriAc = async (w) => { await w.find("tbody tr").trigger("click"); await flushPromises(); };

describe("Mağaza: destek talepleri", () => {
  it("normal öncelik işaretlenmez (tire); diğer öncelikler rozetle gösterilir", async () => {
    const { w } = await talepler([TALEP(), TALEP({ id: "t2", priority: "urgent" })]);
    const satirlar = w.findAll("tbody tr");
    expect(satirlar[0].findAll("td")[3].text()).toBe("—");
    expect(satirlar[1].findAll("td")[3].text()).toBe("Acil");
  });

  it("talep yoksa boş durum çıkar", async () => {
    expect((await talepler([])).w.text()).toContain("Destek talebi yok");
  });

  it("talebe tıklayınca ayrıntı açılır; yanıt formu açık talepte 'Yanıtlandı' ile başlar, kapalı talepte 'Kapatıldı' ile", async () => {
    const { w } = await talepler();
    await satiriAc(w);
    expect(w.find("aside").text()).toContain("Üç gündür bekliyorum");
    expect(w.find("#status").element.value).toBe("answered");
    const kapali = await talepler([TALEP({ status: "closed" })], AYRINTI({ status: "closed" }));
    await satiriAc(kapali.w);
    expect(kapali.w.find("#status").element.value).toBe("closed");
  });

  it("öncelik formda talebin önceliğiyle başlar; yanıtlar 'Mağaza' ve 'Müşteri' diye ayrışır", async () => {
    const { w } = await talepler([TALEP()], AYRINTI({ priority: "high", messages: [
      { id: "m1", isStaff: true, body: "Bakıyoruz", createdAt: "2026-11-02T10:00:00Z" },
      { id: "m2", isStaff: false, body: "Tamam", createdAt: "2026-11-02T11:00:00Z" }
    ] }));
    await satiriAc(w);
    expect(w.find("#priority").element.value).toBe("high");
    expect(w.find("aside").text()).toContain("Mağaza ·");
    expect(w.find("aside").text()).toContain("Müşteri ·");
  });

  it("yanıt: gövde, durum ve öncelik gider; e-posta kuyruğa alındıysa bunu söyler; ayrıntı ve liste yenilenir", async () => {
    const { w } = await talepler();
    await satiriAc(w);
    await w.find("#reply").setValue("Kargonuz yolda");
    await w.find("#priority").setValue("urgent");
    api.put.mockResolvedValue({ emailQueued: true, message: "Kaydedildi." });
    const once = api.get.mock.calls.length;
    await w.find("aside form").trigger("submit");
    await flushPromises();
    expect(api.put).toHaveBeenCalledWith("/stores/m1/tickets/t1", { body: "Kargonuz yolda", status: "answered", priority: "urgent" });
    expect(toasts()).toContain("Yanıtınız kaydedildi ve müşteriye e-posta gönderiliyor.");
    expect(api.get.mock.calls.length).toBe(once + 2);
    expect(w.find("#reply").element.value).toBe("");
  });

  it("yanıt yazılmadıysa (e-posta yok) sunucu mesajı gösterilir; hata bildirilir", async () => {
    const { w } = await talepler();
    await satiriAc(w);
    api.put.mockResolvedValueOnce({ emailQueued: false, message: "Durum güncellendi." });
    await w.find("aside form").trigger("submit");
    await flushPromises();
    expect(toasts()).toContain("Durum güncellendi.");
    api.put.mockRejectedValueOnce(new Error("Kapalı talebe yanıt verilemez."));
    await w.find("aside form").trigger("submit");
    await flushPromises();
    expect(toasts()).toContain("Kapalı talebe yanıt verilemez.");
  });

  it("durum ve öncelik süzgeçleri sorguya yazılır; 'Temizle' yalnız süzgeç varken görünür ve hepsini sıfırlar", async () => {
    const { w } = await talepler();
    expect(w.findAll("button").some((b) => b.text() === "Temizle")).toBe(false);
    await w.find("select[aria-label='Durum']").setValue("open");
    await flushPromises();
    await w.find("select[aria-label='Öncelik']").setValue("urgent");
    await flushPromises();
    expect(sonListe()).toContain("status=open");
    expect(sonListe()).toContain("priority=urgent");
    await w.findAll("button").find((b) => b.text() === "Temizle").trigger("click");
    await flushPromises();
    expect(sonListe()).not.toContain("status=");
    expect(sonListe()).not.toContain("priority=");
  });

  it("arama 350 ms bekletilir", async () => {
    const { w } = await talepler();
    vi.useFakeTimers({ toFake: ["setTimeout", "clearTimeout"] });
    const once = api.get.mock.calls.length;
    await w.find("input[type=search]").setValue("DT-1");
    vi.advanceTimersByTime(300);
    expect(api.get.mock.calls.length).toBe(once);
    vi.advanceTimersByTime(60);
    vi.useRealTimers();
    await flushPromises();
    expect(sonListe()).toContain("q=DT-1");
  });
});

/* ------------------------------------------------------------------- ayarlar */

const MAGAZA = (ek) => ({
  id: "m1", slug: "teknoloji-evi", name: "Teknoloji Evi", description: "Her şey", contactEmail: "iletisim@x.test",
  phone: "02125550000", status: "active", payoutAccountRegistered: false, payoutIbanLast4: "", ...ek
});
async function ayarlar(magaza = MAGAZA()) {
  yanitla(api, { "/stores/m1": magaza, "/me": SAHIP });
  return ac(StoreSettingsView, { params: P, kullanici: SAHIP });
}
const odemeFormu = (w) => w.find("section[aria-labelledby='payout-title'] form");
async function odemeDoldur(w, alanlar) {
  for (const [id, deger] of Object.entries(alanlar)) await w.find(`#${id}`).setValue(deger);
}

describe("Mağaza: ayarlar", () => {
  it("form mağaza bilgisiyle dolar; adres gösterilir", async () => {
    const { w } = await ayarlar();
    expect(w.find("#name").element.value).toBe("Teknoloji Evi");
    expect(w.find("#contactEmail").element.value).toBe("iletisim@x.test");
    expect(w.text()).toContain("/magazalar/teknoloji-evi");
  });

  it("onay bekleyen mağazada uyarı, askıdakinde hata çıkar; aktifte çıkmaz", async () => {
    expect((await ayarlar(MAGAZA({ status: "pending" }))).w.text()).toContain("Onay bekleniyor");
    expect((await ayarlar(MAGAZA({ status: "suspended" }))).w.text()).toContain("Mağazanız askıya alınmış");
    const aktif = (await ayarlar()).w.text();
    expect(aktif).not.toContain("Onay bekleniyor");
    expect(aktif).not.toContain("askıya alınmış");
  });

  it("bilgi kaydı güncel alanları gönderir; başarıda mağaza ve kullanıcı yenilenir; hata bildirilir", async () => {
    const { w } = await ayarlar();
    await w.find("#name").setValue("Yeni Ad");
    api.put.mockResolvedValue({ message: "Mağaza güncellendi." });
    await w.find("form").trigger("submit");
    await flushPromises();
    expect(api.put).toHaveBeenCalledWith("/stores/m1", { name: "Yeni Ad", description: "Her şey", contactEmail: "iletisim@x.test", phone: "02125550000" });
    expect(toasts()).toContain("Mağaza güncellendi.");
    expect(api.get.mock.calls.filter((c) => c[0] === "/stores/m1")).toHaveLength(2);
    expect(api.get.mock.calls.map((c) => c[0])).toContain("/me");
    api.put.mockRejectedValueOnce(new Error("Telefon geçersiz."));
    await w.find("form").trigger("submit");
    await flushPromises();
    expect(toasts()).toContain("Telefon geçersiz.");
  });

  it("ödeme hesabı kayıtlıysa form yerine kayıtlı IBAN'ın son hanesi gösterilir", async () => {
    const { w } = await ayarlar(MAGAZA({ payoutAccountRegistered: true, payoutIbanLast4: "1234" }));
    expect(w.text()).toContain("TR…1234 kayıtlı");
    expect(odemeFormu(w).exists()).toBe(false);
  });

  it("şahıs: ad/soyad ve TC istenir, vergi alanları yoktur; gövdede vergi alanları gönderilmez", async () => {
    const { w } = await ayarlar();
    expect(w.find("#contactName").exists()).toBe(true);
    expect(w.find("#identityNumber").exists()).toBe(true);
    expect(w.find("#taxOffice").exists()).toBe(false);
    await odemeDoldur(w, { contactName: "Ali", contactSurname: "Veli", identityNumber: "12345678901", iban: "TR000000000000000000000001", payoutEmail: "o@x.test", gsmNumber: "05551112233", payoutAddress: "Adres" });
    api.post.mockResolvedValue({ message: "Ödeme hesabı kaydedildi." });
    await odemeFormu(w).trigger("submit");
    await flushPromises();
    const [yol, govde] = api.post.mock.calls[0];
    expect(yol).toBe("/stores/m1/payout-account");
    expect(govde.subMerchantType).toBe("PERSONAL");
    expect(govde.identityNumber).toBe("12345678901");
    for (const k of ["taxOffice", "taxNumber", "legalCompanyTitle"]) expect(govde).not.toHaveProperty(k);
    expect(toasts()).toContain("Ödeme hesabı kaydedildi.");
  });

  it("şahıs şirketi: unvan, vergi dairesi ve TC var; ad/soyad gönderilmez", async () => {
    const { w } = await ayarlar();
    await w.find("#subMerchantType").setValue("PRIVATE_COMPANY");
    expect(w.find("#legalCompanyTitle").exists()).toBe(true);
    expect(w.find("#identityNumber").exists()).toBe(true);
    expect(w.find("#contactName").exists()).toBe(false);
    await odemeDoldur(w, { legalCompanyTitle: "Ali Ticaret", taxOffice: "Bornova", identityNumber: "12345678901", iban: "TR000000000000000000000001", payoutEmail: "o@x.test", gsmNumber: "05551112233", payoutAddress: "Adres" });
    api.post.mockResolvedValue({ message: "Kaydedildi." });
    await odemeFormu(w).trigger("submit");
    await flushPromises();
    const govde = api.post.mock.calls[0][1];
    expect(govde.legalCompanyTitle).toBe("Ali Ticaret");
    expect(govde.identityNumber).toBe("12345678901");
    for (const k of ["contactName", "contactSurname"]) expect(govde).not.toHaveProperty(k);
  });

  it("limited/anonim şirket: TC alanı hiç yoktur ve gönderilmez; vergi numarası zorunlu olur", async () => {
    const { w } = await ayarlar();
    await w.find("#subMerchantType").setValue("LIMITED_OR_JOINT_STOCK_COMPANY");
    expect(w.find("#identityNumber").exists()).toBe(false);
    expect(w.find("#taxNumber").attributes("required")).toBeDefined();
    await odemeDoldur(w, { legalCompanyTitle: "Acme A.Ş.", taxOffice: "Konak", taxNumber: "1234567890", iban: "TR000000000000000000000001", payoutEmail: "o@x.test", gsmNumber: "05551112233", payoutAddress: "Adres" });
    api.post.mockResolvedValue({ message: "Kaydedildi." });
    await odemeFormu(w).trigger("submit");
    await flushPromises();
    const govde = api.post.mock.calls[0][1];
    expect(govde).not.toHaveProperty("identityNumber");
    expect(govde.taxNumber).toBe("1234567890");
  });

  it("şahıs şirketinde vergi numarası zorunlu değildir", async () => {
    const { w } = await ayarlar();
    await w.find("#subMerchantType").setValue("PRIVATE_COMPANY");
    expect(w.find("#taxNumber").attributes("required")).toBeUndefined();
  });

  it("kayıt başarılı olunca IBAN, kimlik ve vergi numarası formdan silinir; hata olunca korunur", async () => {
    const { w } = await ayarlar();
    await odemeDoldur(w, { contactName: "Ali", contactSurname: "Veli", identityNumber: "12345678901", iban: "TR000000000000000000000001", payoutEmail: "o@x.test", gsmNumber: "05551112233", payoutAddress: "Adres" });
    api.post.mockRejectedValueOnce(new Error("IBAN geçersiz."));
    await odemeFormu(w).trigger("submit");
    await flushPromises();
    expect(toasts()).toContain("IBAN geçersiz.");
    expect(w.find("#iban").element.value).toBe("TR000000000000000000000001");
    api.post.mockResolvedValueOnce({ message: "Kaydedildi." });
    await odemeFormu(w).trigger("submit");
    await flushPromises();
    expect(w.find("#iban").element.value).toBe("");
    expect(w.find("#identityNumber").element.value).toBe("");
    expect(w.find("#contactName").element.value).toBe("Ali");
  });
});

/* ------------------------------------------------------------ ürün içe aktarma */

async function csvSec(w, metin, ad = "urunler.csv") {
  const girdi = w.find("#csv");
  Object.defineProperty(girdi.element, "files", { value: [new File([metin], ad, { type: "text/csv" })], configurable: true });
  await girdi.trigger("change");
  await vi.waitFor(() => expect(w.text()).not.toBe(""));
  await new Promise((r) => setTimeout(r, 30));
  await flushPromises();
}
const ice = () => ac(ProductImportView, { params: P, kullanici: SAHIP });
const aktar = (w) => w.findAll("button").find((b) => /ürünü aktar$/.test(b.text()));

describe("Mağaza: CSV ile ürün aktarma", () => {
  it("Vazgeç dosya girdisini de sıfırlar: aynı dosya yeniden seçilince change tetiklenebilsin", async () => {
    const { w } = await ice();
    await csvSec(w, "ad;fiyat\nA;10");
    const yazilan = [];
    Object.defineProperty(w.find("#csv").element, "value", { get: () => "", set: (v) => { yazilan.push(v); }, configurable: true });
    await w.findAll("button").find((b) => b.text() === "Vazgeç").trigger("click");
    expect(yazilan).toEqual([""]);
    expect(w.text()).not.toContain("Seçilen dosya");
  });

  it("geçerli dosya: satırlar hazır görünür, düğme adedi söyler; gönderimde yalnız dolu alanlar gider ve ürünlere dönülür", async () => {
    const { w, yonlendirici } = await ice();
    await csvSec(w, "ad;fiyat;stok;stok kodu;kategori;marka\nKlavye;1299,90;5;KB-1;Klavye;Logi\nFare;499.5;;;;");
    expect(w.text()).toContain("Seçilen dosya: urunler.csv");
    expect(w.findAll("tbody tr")).toHaveLength(2);
    expect(aktar(w).text()).toBe("2 ürünü aktar");
    api.post.mockResolvedValue({ message: "2 ürün içe aktarıldı." });
    await aktar(w).trigger("click");
    await flushPromises();
    const [yol, govde] = api.post.mock.calls[0];
    expect(yol).toBe("/stores/m1/products/bulk");
    expect(govde.products[0]).toMatchObject({ name: "Klavye", price: "1299.90", stock: "5", sku: "KB-1", category: "Klavye", brand: "Logi" });
    expect(govde.products[1]).toMatchObject({ name: "Fare", price: "499.5", stock: "0" });
    expect(govde.products[1].sku).toBeUndefined();
    expect(govde.products[1].brand).toBeUndefined();
    expect(toasts()).toContain("2 ürün içe aktarıldı.");
    expect(yonlendirici.push).toHaveBeenCalledWith({ name: "store-products", params: P });
  });

  it("hatalı satırlar işaretlenir ve gönderilmez; satır numarası başlık düşülerek 2'den başlar", async () => {
    const { w } = await ice();
    await csvSec(w, "ad;fiyat;stok\nİyi;100;1\n;100;1\nKötü;abc;1\nStoksuz;100;x");
    const satirlar = w.findAll("tbody tr");
    expect(satirlar.map((s) => s.findAll("td")[0].text())).toEqual(["2", "3", "4", "5"]);
    expect(satirlar[0].text()).toContain("Hazır");
    expect(satirlar[1].text()).toContain("Ürün adı boş.");
    expect(satirlar[2].text()).toContain('Fiyat okunamadı: "abc"');
    expect(satirlar[3].text()).toContain('Stok tam sayı olmalı: "x"');
    expect(w.text()).toContain("3 satır atlanacak.");
    api.post.mockResolvedValue({ message: "ok" });
    await aktar(w).trigger("click");
    await flushPromises();
    expect(api.post.mock.calls[0][1].products).toHaveLength(1);
  });

  it("görsel adresi yalnız '/images/' ya da https ile başlayabilir", async () => {
    const { w } = await ice();
    await csvSec(w, "ad;fiyat;gorsel\nA;10;http://x.test/a.png\nB;10;https://x.test/b.png\nC;10;/images/c.png");
    const durumlar = w.findAll("tbody tr").map((s) => s.findAll("td")[7].text());
    expect(durumlar[0]).toContain("Görsel adresi");
    expect(durumlar[1]).toBe("Hazır");
    expect(durumlar[2]).toBe("Hazır");
  });

  it("hepsi hatalıysa aktar düğmesi kapalıdır ve gönderim yapılmaz", async () => {
    const { w } = await ice();
    await csvSec(w, "ad;fiyat\n;10\nX;abc");
    expect(aktar(w).attributes("disabled")).toBeDefined();
    await aktar(w).trigger("click");
    expect(api.post).not.toHaveBeenCalled();
  });

  it("ad ya da fiyat sütunu yoksa; veri yoksa; 500 satırdan fazlaysa açıklayıcı hata çıkar", async () => {
    const { w } = await ice();
    await csvSec(w, "ad;stok\nA;1");
    expect(w.text()).toContain("en az 'ad' ve 'fiyat' sütunları olmalı");
    await csvSec(w, "ad;fiyat");
    expect(w.text()).toContain("Dosyada başlık satırından sonra veri bulunamadı.");
    const cok = "ad;fiyat\n" + Array.from({ length: 501 }, (_, i) => `U${i};10`).join("\n");
    await csvSec(w, cok);
    expect(w.text()).toContain("en fazla 500 ürün aktarılabilir; dosyada 501 satır var.");
    expect(w.findAll("tbody tr")).toHaveLength(0);
  });

  it("'Vazgeç' tabloyu ve dosya adını temizler", async () => {
    const { w } = await ice();
    await csvSec(w, "ad;fiyat\nA;10");
    await w.findAll("button").find((b) => b.text() === "Vazgeç").trigger("click");
    expect(w.findAll("tbody tr")).toHaveLength(0);
    expect(w.text()).not.toContain("Seçilen dosya");
  });

  it("sunucu reddederse (bilinmeyen kategori) hata bildirilir ve sayfada kalınır", async () => {
    const { w, yonlendirici } = await ice();
    await csvSec(w, "ad;fiyat;kategori\nA;10;Yok");
    api.post.mockRejectedValue(hata("Kategori bulunamadı: Yok"));
    await aktar(w).trigger("click");
    await flushPromises();
    expect(toasts()).toContain("Kategori bulunamadı: Yok");
    expect(yonlendirici.push).not.toHaveBeenCalled();
    expect(w.findAll("tbody tr")).toHaveLength(1);
  });
});

describe("Mağaza talepleri: klavye erişimi", () => {
  it("talep konusu gerçek bir düğmedir: tıklamak ayrıntıyı bir kez açar ve satırı işaretler", async () => {
    const { w } = await talepler();
    const konu = w.find("tbody tr button");
    expect(konu.text()).toBe("Kargom gelmedi");
    expect(konu.attributes("aria-current")).toBeUndefined();
    await konu.trigger("click");
    await flushPromises();
    expect(api.get.mock.calls.filter(([y]) => y === "/stores/m1/tickets/t1")).toHaveLength(1);
    expect(w.find("tbody tr button").attributes("aria-current")).toBe("true");
  });
});
