// @vitest-environment jsdom
import { describe, it, expect, beforeEach, afterEach, vi } from "vitest";
import { flushPromises } from "@vue/test-utils";

vi.mock("../src/lib/api", async (orijinal) => {
  const gercek = await orijinal();
  const cagri = vi.fn();
  const api = Object.assign(cagri, { get: vi.fn(), post: vi.fn(), put: vi.fn(), patch: vi.fn(), delete: vi.fn(), upload: vi.fn() });
  return { ...gercek, api, refreshAccessToken: vi.fn(() => Promise.resolve(null)), oturumIziVar: () => false };
});

import { api } from "../src/lib/api";
import { useToastStore } from "../src/stores/toast.js";
import ProductFormView from "../src/views/store/ProductFormView.vue";
import { ac, yanitla, para } from "./destek.js";

const KULLANICI = {
  fullName: "Mağaza Sahibi", email: "s@donanex.test", roles: ["STORE_OWNER"], isSystemAdmin: false,
  stores: [{ id: "m1", slug: "teknoloji-evi", name: "Teknoloji Evi" }]
};
const KATEGORILER = { items: [{ id: "k1", name: "Ekran Kartı" }, { id: "k2", name: "Klavye" }] };
const MARKALAR = { items: [{ id: "b1", name: "MSI" }] };
const MEVCUT = {
  id: "p1", name: "RTX 4070", description: "12 GB", price: para(2499990), stock: 7, imageUrl: "/a.png",
  galleryUrls: ["/g1.png"], sku: "EK-1", categoryId: "k1", brandId: "b1", status: "draft"
};

const toasts = () => useToastStore().items.map((i) => i.message);
const bos = { items: [], total: 0, page: 1, pages: 1 };

function yeni() {
  yanitla(api, { "/categories": KATEGORILER, "/brands": MARKALAR, "/": bos });
  return ac(ProductFormView, { params: { storeSlug: "teknoloji-evi" }, kullanici: KULLANICI });
}
function duzenle(urun = MEVCUT) {
  yanitla(api, { "/categories": KATEGORILER, "/brands": MARKALAR, [`/stores/m1/products/${urun.id}`]: (yol) => (yol === `/stores/m1/products/${urun.id}` ? urun : bos), "/": bos });
  return ac(ProductFormView, { params: { storeSlug: "teknoloji-evi", productId: urun.id }, kullanici: KULLANICI });
}
function dosyaSec(alan, dosyalar) {
  Object.defineProperty(alan.element, "files", { value: dosyalar, configurable: true });
  return alan.trigger("change");
}
const dosya = (ad, boyut = 1000) => Object.defineProperty(new File(["x"], ad, { type: "image/png" }), "size", { value: boyut });

beforeEach(() => {
  vi.clearAllMocks();
  vi.spyOn(console, "warn").mockImplementation(() => {});
  window.scrollTo = () => {};
});
afterEach(() => vi.restoreAllMocks());

describe("ProductFormView: yeni ürün", () => {
  it("başlık 'Yeni ürün'; varsayılan durum yayında, kategori ve marka listeleri yüklenir", async () => {
    const { w } = await yeni();
    expect(w.text()).toContain("Yeni ürün");
    expect(w.find("#status").element.value).toBe("active");
    expect(w.findAll("#categoryId option").map((o) => o.text())).toEqual(expect.arrayContaining(["Ekran Kartı", "Klavye"]));
    expect(w.findAll("#brandId option").map((o) => o.text())).toContain("MSI");
  });

  it("kaydedince boş kategori, marka ve stok kodu null gider; başarıdan sonra ürün listesine döner", async () => {
    const { w, yonlendirici } = await yeni();
    api.post.mockResolvedValue({ message: "Ürün eklendi." });
    await w.find("#name").setValue("Yeni Klavye");
    await w.find("#description").setValue("Mekanik");
    await w.find("#price").setValue("899.90");
    await w.find("#stock").setValue(12);
    await w.find("#imageUrl").setValue("/k.png");
    await w.find("form").trigger("submit");
    await flushPromises();
    const [yol, govde] = api.post.mock.calls[0];
    expect(yol).toBe("/stores/m1/products");
    expect(govde).toMatchObject({ name: "Yeni Klavye", price: "899.90", stock: 12, categoryId: null, brandId: null, sku: null, status: "active" });
    expect(toasts()).toContain("Ürün eklendi.");
    expect(yonlendirici.push).toHaveBeenCalledWith({ name: "store-products", params: { storeSlug: "teknoloji-evi" } });
  });

  it("sunucu reddederse mesaj formda görünür, sayfadan çıkılmaz ve düğme tekrar açılır", async () => {
    const { w, yonlendirici } = await yeni();
    api.post.mockRejectedValue(new Error("Fiyat geçersiz."));
    await w.find("form").trigger("submit");
    await flushPromises();
    expect(w.text()).toContain("Fiyat geçersiz.");
    expect(yonlendirici.push).not.toHaveBeenCalled();
    expect(w.find("button[type=submit]").attributes("disabled")).toBeUndefined();
  });
});

describe("ProductFormView: düzenleme", () => {
  it("mevcut ürünün alanları forma dolar (fiyat kuruştan TL'ye çevrilir)", async () => {
    const { w } = await duzenle();
    expect(w.text()).toContain("Ürünü düzenle");
    expect(w.find("#name").element.value).toBe("RTX 4070");
    expect(w.find("#price").element.value).toBe("24999.90");
    expect(w.find("#stock").element.value).toBe("7");
    expect(w.find("#status").element.value).toBe("draft");
    expect(w.find("#categoryId").element.value).toBe("k1");
  });

  it("kaydetme PUT ile ürün adresine gider", async () => {
    const { w } = await duzenle();
    api.put.mockResolvedValue({ message: "Güncellendi." });
    await w.find("#stock").setValue(3);
    await w.find("form").trigger("submit");
    await flushPromises();
    expect(api.put.mock.calls[0][0]).toBe("/stores/m1/products/p1");
    expect(api.put.mock.calls[0][1]).toMatchObject({ stock: 3, categoryId: "k1", brandId: "b1", sku: "EK-1" });
    expect(api.post).not.toHaveBeenCalled();
  });

  it("form açıldığındaki stok da gönderilir; stok arada değiştiyse uyarır ve ikinci kayıt güncel stoğa göre gider", async () => {
    const { w, yonlendirici } = await duzenle();
    const cakisma = Object.assign(new Error("Siz düzenlerken stok değişti: şu an 5."), { status: 409, details: { reason: "stock_changed", currentStock: 5 } });
    api.put.mockRejectedValueOnce(cakisma).mockResolvedValueOnce({ message: "Güncellendi." });
    await w.find("#stock").setValue(20);
    await w.find("form").trigger("submit");
    await flushPromises();
    expect(api.put.mock.calls[0][1]).toMatchObject({ stock: 20, expectedStock: 7 });
    expect(w.text()).toContain("şu an 5");
    expect(yonlendirici.push).not.toHaveBeenCalled();
    await w.find("form").trigger("submit");
    await flushPromises();
    expect(api.put.mock.calls[1][1]).toMatchObject({ stock: 20, expectedStock: 5 });
    expect(yonlendirici.push).toHaveBeenCalled();
  });

  const hatali = (status) => Object.assign(new Error("sunucu yanıtı"), { status });

  it("ürün 404 dönerse 'Ürün bulunamadı' uyarısı çıkar", async () => {
    yanitla(api, { "/categories": KATEGORILER, "/brands": MARKALAR, "/stores/m1/products/yok": (yol) => { if (yol === "/stores/m1/products/yok") throw hatali(404); return bos; }, "/": bos });
    const { w } = await ac(ProductFormView, { params: { storeSlug: "teknoloji-evi", productId: "yok" }, kullanici: KULLANICI });
    expect(w.text()).toContain("Ürün bulunamadı.");
  });

  it("ürün tek uçtan okunur: 100 ürünlük liste sınırına bağlı değildir", async () => {
    await duzenle();
    const yollar = api.get.mock.calls.map(([y]) => y);
    expect(yollar).toContain("/stores/m1/products/p1");
    expect(yollar.some((y) => y.includes("pageSize"))).toBe(false);
  });

  it("404 dışındaki hata 'bulunamadı' diye gizlenmez; yükleme hatası olarak görünür", async () => {
    yanitla(api, { "/categories": KATEGORILER, "/brands": MARKALAR, "/stores/m1/products/p1": (yol) => { if (yol === "/stores/m1/products/p1") throw hatali(500); return bos; }, "/": bos });
    const { w } = await ac(ProductFormView, { params: { storeSlug: "teknoloji-evi", productId: "p1" }, kullanici: KULLANICI });
    expect(w.text()).toContain("sunucu yanıtı");
    expect(w.text()).not.toContain("Ürün bulunamadı.");
    expect(w.find("form").exists()).toBe(false);
  });
});

describe("ProductFormView: kategori ve marka ekleme (bul ya da oluştur)", () => {
  async function kategoriAc(w) {
    await w.findAll("button").find((b) => /kategori/i.test(b.text()) && /ekle|yeni|listede/i.test(b.text())).trigger("click");
  }

  it("yeni kategori eklenir, listeye girer ve seçilir", async () => {
    const { w } = await yeni();
    api.post.mockResolvedValue({ category: { id: "k9", name: "RAM" }, created: true });
    await kategoriAc(w);
    const alan = w.findAll("input[type=text]").find((i) => i.attributes("id") !== "name" && /kategori|ad/i.test(`${i.attributes("placeholder")} ${i.attributes("aria-label")} ${i.attributes("id")}`));
    await alan.setValue("RAM");
    await w.findAll("button").find((b) => b.text() === "Ekle" || /^ekle$/i.test(b.text().trim()))?.trigger("click");
    await flushPromises();
    expect(api.post).toHaveBeenCalledWith("/stores/m1/categories", { name: "RAM" });
    expect(w.find("#categoryId").element.value).toBe("k9");
    expect(toasts()).toContain('"RAM" kategorisi eklendi ve seçildi.');
  });

  it("zaten var olan kategori çoğaltılmaz, mevcut olan seçilir ve söylenir", async () => {
    const { w } = await yeni();
    api.post.mockResolvedValue({ category: { id: "k2", name: "Klavye" }, created: false });
    await kategoriAc(w);
    const alan = w.findAll("input[type=text]").find((i) => i.attributes("id") !== "name" && /kategori|ad/i.test(`${i.attributes("placeholder")} ${i.attributes("aria-label")} ${i.attributes("id")}`));
    await alan.setValue("klavye");
    await w.findAll("button").find((b) => /^ekle$/i.test(b.text().trim()))?.trigger("click");
    await flushPromises();
    expect(w.findAll("#categoryId option").filter((o) => o.text() === "Klavye")).toHaveLength(1);
    expect(w.find("#categoryId").element.value).toBe("k2");
    expect(toasts()).toContain('"Klavye" zaten vardı, o seçildi.');
  });
});

describe("ProductFormView: görseller", () => {
  it("2 MB'tan büyük kapak görseli yüklenmeden reddedilir", async () => {
    const { w } = await yeni();
    await dosyaSec(w.find("#gorselDosya"), [dosya("buyuk.png", 3 * 1024 * 1024)]);
    await flushPromises();
    expect(api.upload).not.toHaveBeenCalled();
    expect(toasts()).toContain("Görsel en fazla 2 MB olabilir.");
  });

  it("kapak görseli yüklenince adres forma yazılır", async () => {
    const { w } = await yeni();
    api.upload.mockResolvedValue({ imageUrl: "/yuklenen/kapak.png" });
    await dosyaSec(w.find("#gorselDosya"), [dosya("kapak.png")]);
    await flushPromises();
    expect(api.upload).toHaveBeenCalledWith("/stores/m1/gorseller", expect.any(File));
    expect(w.find("#imageUrl").element.value).toBe("/yuklenen/kapak.png");
  });

  it("yükleme hatasında bildirim çıkar ve adres değişmez", async () => {
    const { w } = await yeni();
    api.upload.mockRejectedValue(new Error("Desteklenmeyen biçim"));
    await dosyaSec(w.find("#gorselDosya"), [dosya("x.png")]);
    await flushPromises();
    expect(toasts()).toContain("Desteklenmeyen biçim");
    expect(w.find("#imageUrl").element.value).toBe("");
  });

  it("galeri en çok 5 ek görsel alır; fazlası yüklenmez ve kullanıcıya söylenir", async () => {
    const { w } = await yeni();
    let n = 0;
    api.upload.mockImplementation(() => Promise.resolve({ imageUrl: `/g${++n}.png` }));
    await dosyaSec(w.find("#galeriDosya"), Array.from({ length: 7 }, (_, i) => dosya(`g${i}.png`)));
    await flushPromises();
    expect(api.upload).toHaveBeenCalledTimes(5);
    expect(toasts().some((m) => m.includes("Yalnızca 5 görsel daha eklenebilir"))).toBe(true);
  });

  it("galeri doluyken dosya alanı kapanır ve sayaç 5/5 gösterir", async () => {
    const { w } = await duzenle({ ...MEVCUT, galleryUrls: ["/1", "/2", "/3", "/4", "/5"] });
    expect(w.find("#galeriDosya").attributes("disabled")).toBeDefined();
    expect(w.text()).toContain("Ek görseller (5/5)");
    expect(api.upload).not.toHaveBeenCalled();
  });

  it("'Kapak yap' eski kapağı galeriye düşürür, hiçbir görsel kaybolmaz; 'Kaldır' galeriden siler", async () => {
    const { w } = await duzenle();
    await w.findAll("button").find((b) => b.text() === "Kapak yap").trigger("click");
    expect(w.find("#imageUrl").element.value).toBe("/g1.png");
    // Eski kapak (/a.png) galeriye düştü: ikinci bir "Kapak yap" düğmesi onun için var.
    expect(w.findAll("button").filter((b) => b.text() === "Kapak yap")).toHaveLength(1);
    await w.findAll("button").find((b) => b.text() === "Kaldır").trigger("click");
    expect(w.findAll("button").filter((b) => b.text() === "Kapak yap")).toHaveLength(0);
  });
});
