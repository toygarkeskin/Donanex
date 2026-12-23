// @vitest-environment jsdom
import { describe, it, expect, beforeEach, afterEach, vi } from "vitest";
import { flushPromises } from "@vue/test-utils";

vi.mock("../src/lib/api", async (orijinal) => {
  const gercek = await orijinal();
  const cagri = vi.fn();
  const api = Object.assign(cagri, {
    get: vi.fn(),
    post: vi.fn(),
    put: vi.fn(),
    patch: vi.fn(),
    delete: vi.fn(),
    upload: vi.fn()
  });
  return { ...gercek, api, refreshAccessToken: vi.fn(() => Promise.resolve(null)), oturumIziVar: () => false };
});

import { api } from "../src/lib/api";
import UrunYorumlari from "../src/components/UrunYorumlari.vue";
import BildirimZili from "../src/components/BildirimZili.vue";
import { useToastStore } from "../src/stores/toast";
import { useBildirimStore } from "../src/stores/bildirim";
import { ac, yanitla, hata, temizle } from "./destek.js";

const UYE = { id: "u1", fullName: "Ada", email: "a@x.test", roles: ["CUSTOMER"], isSystemAdmin: false, stores: [] };
const SATICI = { ...UYE, id: "u2", roles: ["STORE_OWNER"], stores: [{ id: "m1", slug: "m1", name: "Bir" }] };

const sonToast = (pinia) => useToastStore(pinia).items.at(-1);

let createObjectURL;
let revokeObjectURL;
beforeEach(() => {
  vi.clearAllMocks();
  vi.spyOn(console, "warn").mockImplementation(() => {});
  createObjectURL = URL.createObjectURL;
  revokeObjectURL = URL.revokeObjectURL;
  let n = 0;
  URL.createObjectURL = vi.fn(() => `blob:onizleme-${++n}`);
  URL.revokeObjectURL = vi.fn();
});
afterEach(() => {
  vi.useRealTimers();
  temizle();
  URL.createObjectURL = createObjectURL;
  URL.revokeObjectURL = revokeObjectURL;
  vi.restoreAllMocks();
});

describe("Ürün yorumları", () => {
  const URUN = { id: "u1", storeId: "m1" };
  const yorum = (id, ek = {}) => ({
    id,
    rating: 4,
    authorName: "Ayşe Y.",
    body: `Yorum ${id}`,
    createdAt: "2026-01-02T10:00:00Z",
    verifiedPurchase: false,
    storeReply: null,
    photos: [],
    ...ek
  });
  const ozet = { count: 4, average: 4.5, distribution: [2, 1, 1, 0, 0] };
  const sayfa = (items, ek = {}) => ({ items, total: items.length, page: 1, pages: 1, summary: items.length ? ozet : null, ...ek });
  const goster = ({ kullanici = UYE, liste = sayfa([]), hak = { canReview: true, hasReview: false } } = {}) => {
    yanitla(api, { "/urunler/u1/yorum-hakki": hak, "/urunler/u1/yorumlar": liste });
    return ac(UrunYorumlari, { props: { urun: URUN }, kullanici });
  };
  const formuAc = async (w) => {
    await w.findAll("button").find((b) => b.text() === "Yorum yaz").trigger("click");
  };
  const dosya = (ad, tur = "image/png", boyut = 1000) => {
    const d = new File(["x"], ad, { type: tur });
    Object.defineProperty(d, "size", { value: boyut });
    return d;
  };
  const dosyaSec = async (w, dosyalar) => {
    const girdi = w.find("input[type=file]");
    Object.defineProperty(girdi.element, "files", { value: dosyalar, configurable: true });
    await girdi.trigger("change");
  };

  it("yorum yokken boş durum yazılır; özet kutusu çıkmaz; özet olayı yayılır", async () => {
    const { w } = await goster();
    expect(api.get).toHaveBeenCalledWith("/urunler/u1/yorumlar?page=1&pageSize=5");
    expect(w.text()).toContain("henüz yorum yok");
    expect(w.text()).not.toContain("değerlendirme");
    expect(w.emitted("ozet")[0]).toEqual([null]);
  });

  it("özet: ortalama Türkçe biçimde, toplam ve yıldız dağılımı yüzde genişlikle gösterilir", async () => {
    const { w } = await goster({ liste: sayfa([yorum("y1")]) });
    expect(w.text()).toContain("4,5");
    expect(w.text()).toContain("4 değerlendirme");
    const cubuklar = w.findAll("span.bg-amber-400");
    expect(cubuklar.map((c) => c.attributes("style"))).toEqual([
      "width: 50%;",
      "width: 25%;",
      "width: 25%;",
      "width: 0%;",
      "width: 0%;"
    ]);
    expect(w.emitted("ozet")[0][0]).toEqual(ozet);
  });

  const DUZENLE = { canReview: true, hasReview: true, review: { rating: 2, body: "Eski yorum metnim" } };
  const dugme = (w, ad) => w.findAll("button").find((b) => b.text() === ad);
  const seciliYildiz = (w) => w.find("[role=radio][aria-checked=true]");

  it("düzenleme formu kişinin eski puanı ve metniyle dolu açılır", async () => {
    const { w } = await goster({ hak: DUZENLE });
    await dugme(w, "Yorumumu düzenle").trigger("click");
    expect(w.find("#yorum-metni").element.value).toBe("Eski yorum metnim");
    expect(seciliYildiz(w).attributes("aria-label")).toBe("2 yıldız");
  });

  it("vazgeçip yeniden açınca yarım kalan taslağın üstüne yazılmaz", async () => {
    const { w } = await goster({ hak: DUZENLE });
    await dugme(w, "Yorumumu düzenle").trigger("click");
    await w.find("#yorum-metni").setValue("Yeni yazdığım taslak");
    await dugme(w, "Vazgeç").trigger("click");
    await dugme(w, "Yorumumu düzenle").trigger("click");
    expect(w.find("#yorum-metni").element.value).toBe("Yeni yazdığım taslak");
  });

  it("ürün değişince eski yorum yeni ürünün formuna taşınmaz", async () => {
    const { w } = await goster({ hak: DUZENLE });
    await dugme(w, "Yorumumu düzenle").trigger("click");
    yanitla(api, { "/urunler/u2/yorum-hakki": { canReview: true, hasReview: false }, "/urunler/u2/yorumlar": sayfa([]) });
    await w.setProps({ urun: { id: "u2", storeId: "m1" } });
    await flushPromises();
    expect(w.find("#yorum-metni").exists()).toBe(false);
    await dugme(w, "Yorum yaz").trigger("click");
    expect(w.find("#yorum-metni").element.value).toBe("");
    expect(seciliYildiz(w).exists()).toBe(false);
  });

  it("önceki ürünün geç gelen yorum hakkı yanıtı kullanılmaz", async () => {
    let gecYanit;
    api.get.mockImplementation((yol) => {
      if (yol === "/urunler/u1/yorum-hakki") return new Promise((coz) => (gecYanit = coz));
      if (yol === "/urunler/u2/yorum-hakki") return Promise.resolve({ canReview: true, hasReview: false });
      return Promise.resolve(sayfa([]));
    });
    const { w } = await ac(UrunYorumlari, { props: { urun: URUN }, kullanici: UYE });
    await w.setProps({ urun: { id: "u2", storeId: "m1" } });
    await flushPromises();
    gecYanit(DUZENLE);
    await flushPromises();
    expect(dugme(w, "Yorumumu düzenle")).toBeUndefined();
    expect(dugme(w, "Yorum yaz")).toBeTruthy();
  });

  it("yorumda doğrulanmış alım rozeti, mağaza yanıtı ve yeni sekmede güvenli açılan fotoğraflar gösterilir", async () => {
    const { w } = await goster({
      liste: sayfa([
        yorum("y1", {
          verifiedPurchase: true,
          storeReply: { label: "Mağaza yanıtı", storeName: "Mağaza Bir", body: "Teşekkürler" },
          photos: [{ id: "f1", imageUrl: "https://cdn.test/f1.png" }]
        })
      ])
    });
    expect(w.text()).toContain("Satın aldı");
    expect(w.text()).toContain("Mağaza yanıtı · Mağaza Bir");
    expect(w.text()).toContain("Teşekkürler");
    const foto = w.find("a[href='https://cdn.test/f1.png']");
    expect(foto.attributes("target")).toBe("_blank");
    expect(foto.attributes("rel")).toContain("noopener");
  });

  it("ziyaretçiye giriş düğmesi çıkar, yorum hakkı sorulmaz, raporlama görünmez; giriş yorumlar bölümüne döner", async () => {
    let giris;
    yanitla(api, { "/urunler/u1/yorumlar": sayfa([yorum("y1")]) });
    const { w } = await ac(UrunYorumlari, {
      props: { urun: URUN },
      once: async () => {
        const { useAuthStore } = await import("../src/stores/auth.js");
        giris = vi.fn();
        useAuthStore().login = giris;
      }
    });
    expect(api.get).not.toHaveBeenCalledWith("/urunler/u1/yorum-hakki");
    expect(w.text()).not.toContain("Yorumu raporla");
    await w.findAll("button").find((b) => b.text().includes("giriş yapın")).trigger("click");
    expect(giris).toHaveBeenCalledWith("/#yorumlar");
  });

  it("yorum hakkı: yoksa sunucunun gerekçesi yazılır; varsa 'Yorum yaz', önceki yorum varsa 'Yorumumu düzenle'", async () => {
    const a = await goster({ hak: { canReview: false, message: "Yalnızca teslim alan yorum yazabilir." } });
    expect(a.w.find("[role=note]").text()).toBe("Yalnızca teslim alan yorum yazabilir.");
    expect(a.w.text()).not.toContain("Yorum yaz");
    temizle();
    const b = await goster();
    expect(b.w.text()).toContain("Yorum yaz");
    temizle();
    const c = await goster({ hak: { canReview: true, hasReview: true } });
    expect(c.w.text()).toContain("Yorumumu düzenle");
  });

  it("ürünün kendi satıcısına yorum düğmesi çıkmaz ve yorum hakkı sorulmaz", async () => {
    const { w } = await goster({ kullanici: SATICI });
    expect(api.get).not.toHaveBeenCalledWith("/urunler/u1/yorum-hakki");
    expect(w.text()).not.toContain("Yorum yaz");
  });

  it("puan seçilmeden gönderilmez", async () => {
    const { w, pinia } = await goster();
    await formuAc(w);
    await w.find("#yorum-metni").setValue("Gayet güzel bir ürün.");
    await w.find("form").trigger("submit");
    await flushPromises();
    expect(api.post).not.toHaveBeenCalled();
    expect(sonToast(pinia)).toMatchObject({ tone: "error", message: "Lütfen bir puan seçin." });
  });

  it("yıldız seçimi aria-checked ile izlenir; yorum gönderilir, form kapanır, liste ve hak yeniden okunur", async () => {
    api.post.mockResolvedValue({ id: "yeni", created: true });
    const { w, pinia } = await goster();
    await formuAc(w);
    await w.find("[aria-label='4 yıldız']").trigger("click");
    expect(w.find("[aria-label='4 yıldız']").attributes("aria-checked")).toBe("true");
    expect(w.find("[aria-label='5 yıldız']").attributes("aria-checked")).toBe("false");
    await w.find("#yorum-metni").setValue("Gayet güzel bir ürün.");
    const onceki = api.get.mock.calls.length;
    await w.find("form").trigger("submit");
    await flushPromises();
    expect(api.post).toHaveBeenCalledWith("/urunler/u1/yorumlar", { rating: 4, body: "Gayet güzel bir ürün." });
    expect(sonToast(pinia)).toMatchObject({ tone: "success", message: "Yorumunuz yayınlandı. Teşekkürler!" });
    expect(w.find("form").exists()).toBe(false);
    const yeniIstekler = api.get.mock.calls.slice(onceki).map(([y]) => y);
    expect(yeniIstekler).toEqual(["/urunler/u1/yorumlar?page=1&pageSize=5", "/urunler/u1/yorum-hakki"]);
  });

  it("var olan yorum güncellenince 'güncellendi' denir", async () => {
    api.post.mockResolvedValue({ id: "y1", created: false });
    const { w, pinia } = await goster();
    await formuAc(w);
    await w.find("[aria-label='5 yıldız']").trigger("click");
    await w.find("#yorum-metni").setValue("Fikrim değişti, harika.");
    await w.find("form").trigger("submit");
    await flushPromises();
    expect(sonToast(pinia).message).toBe("Yorumunuz güncellendi.");
  });

  it("fotoğraf: yalnızca PNG/JPEG/WebP, en çok 2 MB, en çok 3 adet; fazlası ve geçersizi uyarıyla reddedilir", async () => {
    const { w, pinia } = await goster();
    await formuAc(w);
    await dosyaSec(w, [dosya("a.gif", "image/gif"), dosya("b.png", "image/png", 3 * 1024 * 1024)]);
    expect(w.findAll("img[src^='blob:']")).toHaveLength(0);
    expect(sonToast(pinia).message).toBe("b.png: en fazla 2 MB olabilir.");
    expect(useToastStore(pinia).items.some((t) => t.message === "a.gif: yalnızca PNG, JPEG ve WebP.")).toBe(true);
    await dosyaSec(w, [dosya("1.png"), dosya("2.jpg", "image/jpeg"), dosya("3.webp", "image/webp"), dosya("4.png")]);
    expect(w.findAll("img[src^='blob:']")).toHaveLength(3);
    expect(sonToast(pinia).message).toBe("En fazla 3 fotoğraf eklenebilir.");
    expect(w.findAll("button").some((b) => b.text() === "Ekle")).toBe(false);
  });

  it("eklenen fotoğraf çıkarılınca önizleme belleği bırakılır", async () => {
    const { w } = await goster();
    await formuAc(w);
    await dosyaSec(w, [dosya("1.png")]);
    await w.find("[aria-label='1.png fotoğrafını çıkar']").trigger("click");
    expect(URL.revokeObjectURL).toHaveBeenCalledWith("blob:onizleme-1");
    expect(w.findAll("img[src^='blob:']")).toHaveLength(0);
  });

  it("fotoğraflar yorumdan sonra tek tek yüklenir; yüklenemeyen fotoğraf ayrıca bildirilir", async () => {
    api.post.mockResolvedValue({ id: "y7", created: true });
    api.upload.mockResolvedValueOnce({}).mockRejectedValueOnce(hata("çok büyük"));
    const { w, pinia } = await goster();
    await formuAc(w);
    await dosyaSec(w, [dosya("1.png"), dosya("2.png")]);
    await w.find("[aria-label='3 yıldız']").trigger("click");
    await w.find("#yorum-metni").setValue("Fotoğraflı bir yorum.");
    await w.find("form").trigger("submit");
    await flushPromises();
    expect(api.upload).toHaveBeenCalledTimes(2);
    expect(api.upload.mock.calls[0][0]).toBe("/urunler/u1/yorumlar/y7/fotograflar");
    expect(sonToast(pinia)).toMatchObject({ tone: "error", message: "Bazı fotoğraflar eklenemedi: 2.png (çok büyük)" });
  });

  it("yorum gönderilemezse form açık kalır ve hata bildirilir", async () => {
    api.post.mockRejectedValue(hata("Bu ürünü yorumlayamazsınız."));
    const { w, pinia } = await goster();
    await formuAc(w);
    await w.find("[aria-label='2 yıldız']").trigger("click");
    await w.find("#yorum-metni").setValue("Beklediğim gibi değil.");
    await w.find("form").trigger("submit");
    await flushPromises();
    expect(w.find("#yorum-metni").exists()).toBe(true);
    expect(sonToast(pinia)).toMatchObject({ tone: "error", message: "Bu ürünü yorumlayamazsınız." });
  });

  it("raporlama: gerekçesiz gönderilmez; gerekçeyle sunucuya gider ve liste yenilenir", async () => {
    api.post.mockResolvedValue({});
    const { w, pinia } = await goster({ liste: sayfa([yorum("y1")]) });
    await w.findAll("button").find((b) => b.text() === "Yorumu raporla").trigger("click");
    const raporFormu = w.find("select[aria-label='Rapor gerekçesi']").element.closest("form");
    raporFormu.dispatchEvent(new Event("submit", { cancelable: true }));
    await flushPromises();
    expect(api.post).not.toHaveBeenCalled();
    expect(sonToast(pinia).message).toBe("Bir gerekçe seçin.");
    await w.find("select[aria-label='Rapor gerekçesi']").setValue("spam");
    raporFormu.dispatchEvent(new Event("submit", { cancelable: true }));
    await flushPromises();
    expect(api.post).toHaveBeenCalledWith("/urunler/u1/yorumlar/y1/rapor", { reason: "spam" });
    expect(w.find("select[aria-label='Rapor gerekçesi']").exists()).toBe(false);
  });

  it("'Daha fazla yorum' sonraki sayfayı alıp ekler", async () => {
    api.get.mockImplementation((yol) => {
      if (yol.includes("yorum-hakki")) return Promise.resolve({ canReview: false, message: "x" });
      return Promise.resolve(
        yol.includes("page=2")
          ? { items: [yorum("y6")], total: 6, page: 2, pages: 2, summary: ozet }
          : { items: ["y1", "y2", "y3", "y4", "y5"].map((i) => yorum(i)), total: 6, page: 1, pages: 2, summary: ozet }
      );
    });
    const { w } = await ac(UrunYorumlari, { props: { urun: URUN }, kullanici: UYE });
    const dahaFazla = () => w.findAll("button").find((b) => b.text().startsWith("Daha fazla yorum"));
    expect(dahaFazla().text()).toContain("(1)");
    await dahaFazla().trigger("click");
    await flushPromises();
    expect(w.findAll("li.card")).toHaveLength(6);
    expect(dahaFazla()).toBeUndefined();
  });
});

describe("Bildirim zili", () => {
  const bildirim = (id, ek = {}) => ({
    id,
    kind: "order.package_shipped",
    title: `Bildirim ${id}`,
    body: "Paketiniz yola çıktı.",
    url: "/hesap/siparisler/D-1",
    readAt: null,
    createdAt: new Date(Date.now() - 3600000).toISOString(),
    ...ek
  });
  const zil = ({ items = [], unread = 0, kutu, yol = "/me/notifications" } = {}) => {
    yanitla(api, { [yol]: { items, unread } });
    api.post.mockResolvedValue({});
    return ac(BildirimZili, { props: kutu ? { kutu } : {}, kullanici: UYE });
  };
  const dugme = (w) => w.find("button[aria-expanded]");
  const panel = (w) => w.find("div.absolute");

  it("açılışta kutu yüklenir; okunmamış sayısı rozette ve erişilebilir adda yazılır", async () => {
    const { w } = await zil({ items: [bildirim("n1")], unread: 3 });
    expect(api.get).toHaveBeenCalledWith("/me/notifications");
    expect(dugme(w).text()).toBe("3");
    expect(dugme(w).attributes("aria-label")).toBe("Bildirimler (3 okunmamış)");
  });

  it("99'dan fazla okunmamışta rozet '99+' yazar; okunmamış yoksa rozet çıkmaz", async () => {
    const a = await zil({ unread: 150 });
    expect(dugme(a.w).text()).toBe("99+");
    temizle();
    const b = await zil({ unread: 0 });
    expect(dugme(b.w).text()).toBe("");
    expect(dugme(b.w).attributes("aria-label")).toBe("Bildirimler");
  });

  it("mağaza kutusu kendi adresinden yüklenir", async () => {
    await zil({ kutu: "store:m1", yol: "/stores/m1/notifications" });
    expect(api.get).toHaveBeenCalledWith("/stores/m1/notifications");
  });

  it("tıklayınca panel açılır; bildirim yoksa boş durum yazılır; panel açılınca kutu yeniden istenmez", async () => {
    const { w } = await zil();
    await dugme(w).trigger("click");
    await flushPromises();
    expect(dugme(w).attributes("aria-expanded")).toBe("true");
    expect(w.text()).toContain("Henüz bildiriminiz yok.");
    expect(api.get).toHaveBeenCalledTimes(1);
  });

  it("okunmamış bildirimde 'Okunmadı' işareti vardır; tıklayınca okundu olur, panel kapanır ve iç adrese gidilir", async () => {
    const { w, yonlendirici } = await zil({ items: [bildirim("n1")], unread: 1 });
    await dugme(w).trigger("click");
    expect(w.find("[aria-label='Okunmadı']").exists()).toBe(true);
    await w.findAll("li button")[0].trigger("click");
    await flushPromises();
    expect(api.post).toHaveBeenCalledWith("/me/notifications/n1/read");
    expect(yonlendirici.push).toHaveBeenCalledWith("/hesap/siparisler/D-1");
    expect(panel(w).exists()).toBe(false);
    expect(dugme(w).text()).toBe("");
  });

  it("bildirimdeki dış ya da protokolsüz adrese (açık yönlendirme) gidilmez", async () => {
    const { w, yonlendirici } = await zil({
      items: [
        bildirim("n1", { url: "//kotu.test/giris" }),
        bildirim("n2", { url: "https://kotu.test" }),
        bildirim("n3", { url: "javascript:alert(1)" }),
        bildirim("n4", { url: null })
      ],
      unread: 4
    });
    for (let i = 0; i < 4; i++) {
      await dugme(w).trigger("click");
      await w.findAll("li button")[i].trigger("click");
      await flushPromises();
    }
    expect(yonlendirici.push).not.toHaveBeenCalled();
    expect(api.post).toHaveBeenCalledTimes(4);
  });

  it("'Tümünü okundu işaretle' hepsini okundu yapar ve rozeti kaldırır", async () => {
    const { w } = await zil({ items: [bildirim("n1"), bildirim("n2")], unread: 2 });
    await dugme(w).trigger("click");
    await w.findAll("button").find((b) => b.text() === "Tümünü okundu işaretle").trigger("click");
    await flushPromises();
    expect(api.post).toHaveBeenCalledWith("/me/notifications/read-all");
    expect(w.find("[aria-label='Okunmadı']").exists()).toBe(false);
    expect(w.text()).not.toContain("Tümünü okundu işaretle");
  });

  it("Escape ve dışarı tıklama paneli kapatır; panelin içine tıklamak kapatmaz", async () => {
    const { w } = await zil({ items: [bildirim("n1", { readAt: "2026-01-01" })] });
    await dugme(w).trigger("click");
    await w.find("p.text-sm.font-semibold").trigger("click");
    expect(panel(w).exists()).toBe(true);
    document.body.click();
    await flushPromises();
    expect(panel(w).exists()).toBe(false);
    await dugme(w).trigger("click");
    document.dispatchEvent(new KeyboardEvent("keydown", { key: "Escape" }));
    await flushPromises();
    expect(panel(w).exists()).toBe(false);
  });

  it("sayfa değişince panel kapanır", async () => {
    const { w, yonlendirici } = await zil();
    await dugme(w).trigger("click");
    yonlendirici.currentRoute.value.fullPath = "/baska";
    await flushPromises();
    expect(panel(w).exists()).toBe(false);
  });

  it("fare panelden çıkınca kısa süre sonra kapanır, geri gelirse kapanmaz; dokunmatik çıkış kapatmaz", async () => {
    const { w } = await zil();
    vi.useFakeTimers();
    await dugme(w).trigger("click");
    const sarma = w.find("div");
    await sarma.trigger("pointerleave", { pointerType: "mouse" });
    await sarma.trigger("pointerenter", { pointerType: "mouse" });
    await vi.advanceTimersByTimeAsync(400);
    expect(panel(w).exists()).toBe(true);
    await sarma.trigger("pointerleave", { pointerType: "touch" });
    await vi.advanceTimersByTimeAsync(400);
    expect(panel(w).exists()).toBe(true);
    await sarma.trigger("pointerleave", { pointerType: "mouse" });
    await vi.advanceTimersByTimeAsync(400);
    expect(panel(w).exists()).toBe(false);
  });

  it("anlık bağlantı yoksa panel bildirimlerin dakikada bir yenilendiğini söyler", async () => {
    const { w, pinia } = await zil();
    useBildirimStore(pinia).akis = "yoklama";
    await dugme(w).trigger("click");
    expect(w.text()).toContain("dakikada bir yenileniyor");
  });
});
