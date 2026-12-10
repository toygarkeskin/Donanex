// @vitest-environment jsdom
// Passkey yönetimi, talep ekleri ve bildirim tercihleri: diğer testlerde hep saplanıyordu, burada gerçekten çalışıyor.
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
    uploadNamed: vi.fn(),
    download: vi.fn()
  });
  return { ...gercek, api, refreshAccessToken: vi.fn(() => Promise.resolve(null)), oturumIziVar: () => false };
});

vi.mock("@simplewebauthn/browser", () => ({
  startRegistration: vi.fn(),
  browserSupportsWebAuthn: vi.fn(() => true)
}));

import { api } from "../src/lib/api";
import { startRegistration, browserSupportsWebAuthn } from "@simplewebauthn/browser";
import PasskeyYonetimi from "../src/components/PasskeyYonetimi.vue";
import TalepEkleri from "../src/components/TalepEkleri.vue";
import BildirimTercihleri from "../src/components/BildirimTercihleri.vue";
import { useToastStore } from "../src/stores/toast";
import { ac, hata, temizle } from "./destek.js";

const IKON = { props: ["name"], template: `<i :data-ikon="name" />` };
const sonToast = (pinia) => useToastStore(pinia).items.at(-1);
const bekleyen = () => {
  let coz, reddet;
  const soz = new Promise((a, b) => {
    coz = a;
    reddet = b;
  });
  return { soz, coz, reddet };
};
const dugme = (w, metin) => w.findAll("button").find((b) => b.text().includes(metin));

beforeEach(() => {
  vi.clearAllMocks();
  browserSupportsWebAuthn.mockReturnValue(true);
  vi.spyOn(console, "warn").mockImplementation(() => {});
});
afterEach(() => {
  temizle();
  vi.restoreAllMocks();
});

describe("Passkey yönetimi", () => {
  const PK = (id, ek = {}) => ({
    id,
    name: `Cihaz ${id}`,
    createdAt: "2026-03-01T10:00:00Z",
    lastUsedAt: null,
    backedUp: false,
    ...ek
  });
  const ac2 = async (liste = [PK("p1")]) => {
    api.get.mockResolvedValue({ items: liste });
    return ac(PasskeyYonetimi);
  };

  it("listeyi gösterir: kullanım durumu ve eşitlenme bilgisi doğru passkey'de", async () => {
    const { w } = await ac2([PK("p1", { lastUsedAt: "2026-03-05T12:00:00Z", backedUp: true }), PK("p2")]);
    expect(api.get).toHaveBeenCalledWith("/me/passkeys");
    const satirlar = w.findAll("li");
    expect(satirlar).toHaveLength(2);
    expect(satirlar[0].text()).toContain("Cihaz p1");
    expect(satirlar[0].text()).toContain("Son kullanım");
    expect(satirlar[0].text()).toContain("Cihazlar arasında eşitleniyor");
    expect(satirlar[1].text()).toContain("Henüz kullanılmadı");
    expect(satirlar[1].text()).not.toContain("eşitleniyor");
    expect(w.text()).not.toContain("Yükleniyor…");
  });

  it("boş listede ve yükleme hatasında ne olduğunu söyler", async () => {
    const { w } = await ac2([]);
    expect(w.text()).toContain("Henüz passkey eklemediniz.");

    api.get.mockRejectedValue(hata("Sunucuya ulaşılamadı."));
    const { w: w2 } = await ac(PasskeyYonetimi);
    expect(w2.text()).toContain("Sunucuya ulaşılamadı.");
    expect(w2.text()).not.toContain("Yükleniyor…");
  });

  it("tarayıcı desteklemiyorsa ekleme düğmesi yok, uyarı var", async () => {
    browserSupportsWebAuthn.mockReturnValue(false);
    const { w } = await ac2();
    expect(dugme(w, "Passkey ekle")).toBeUndefined();
    expect(w.text()).toContain("Bu tarayıcı passkey desteklemiyor.");

    browserSupportsWebAuthn.mockReturnValue(true);
    const { w: w2 } = await ac2();
    expect(dugme(w2, "Passkey ekle")).toBeTruthy();
    expect(w2.text()).not.toContain("desteklemiyor");
  });

  it("ekler: sunucu seçenekleri cihaza, cihaz yanıtı sunucuya gider; liste yenilenir ve üst bileşen haberdar olur", async () => {
    const { w, pinia } = await ac2([]);
    const secenek = { challenge: "abc", rp: { name: "Donanex" } };
    const cihazYaniti = { id: "kimlik", response: {} };
    api.post.mockImplementation((yol) =>
      Promise.resolve(yol === "/me/passkeys/options" ? secenek : { name: "iPhone" })
    );
    const cihaz = bekleyen();
    startRegistration.mockReturnValue(cihaz.soz);

    await dugme(w, "Passkey ekle").trigger("click");
    await flushPromises();
    const bekliyor = dugme(w, "Cihazınızda onaylayın…");
    expect(bekliyor.attributes("disabled")).toBeDefined();
    expect(startRegistration).toHaveBeenCalledWith({ optionsJSON: secenek });

    api.get.mockResolvedValue({ items: [PK("yeni", { name: "iPhone" })] });
    cihaz.coz(cihazYaniti);
    await flushPromises();
    expect(api.post).toHaveBeenLastCalledWith("/me/passkeys", { response: cihazYaniti });
    expect(sonToast(pinia)).toMatchObject({ tone: "success", message: '"iPhone" eklendi. Bu cihazla artık parolasız girebilirsiniz.' });
    expect(api.get).toHaveBeenCalledTimes(2);
    expect(w.text()).toContain("iPhone");
    expect(w.emitted("degisti")).toHaveLength(1);
    expect(dugme(w, "Passkey ekle").attributes("disabled")).toBeUndefined();
  });

  it("cihazda iptal ya da zaten kayıtlı: açıklama gösterilir, sunucuya kayıt gitmez", async () => {
    const { w } = await ac2();
    api.post.mockResolvedValue({ challenge: "abc" });

    startRegistration.mockRejectedValue(Object.assign(new Error("x"), { name: "InvalidStateError" }));
    await dugme(w, "Passkey ekle").trigger("click");
    await flushPromises();
    expect(w.text()).toContain("Bu cihaz için zaten bir passkey kayıtlı.");

    startRegistration.mockRejectedValue(Object.assign(new Error("x"), { name: "NotAllowedError" }));
    await dugme(w, "Passkey ekle").trigger("click");
    await flushPromises();
    expect(w.text()).toContain("Passkey oluşturma iptal edildi ya da zaman aşımına uğradı.");
    expect(w.text()).not.toContain("zaten bir passkey");

    expect(api.post).not.toHaveBeenCalledWith("/me/passkeys", expect.anything());
    expect(w.emitted("degisti")).toBeUndefined();
    expect(dugme(w, "Passkey ekle").attributes("disabled")).toBeUndefined();
  });

  it("sunucu hatası gösterilir; yeni denemede eski hata silinir", async () => {
    const { w } = await ac2();
    api.post.mockRejectedValueOnce(hata("Çok fazla deneme."));
    await dugme(w, "Passkey ekle").trigger("click");
    await flushPromises();
    expect(w.text()).toContain("Çok fazla deneme.");

    api.post.mockResolvedValue({ challenge: "abc" });
    const cihaz = bekleyen();
    startRegistration.mockReturnValue(cihaz.soz);
    await dugme(w, "Passkey ekle").trigger("click");
    await flushPromises();
    expect(w.text()).not.toContain("Çok fazla deneme.");
    cihaz.reddet(new Error("iptal"));
    await flushPromises();
  });

  it("adlandırır: alan mevcut adla açılır, kaydedince sunucuya gider ve liste yenilenir; vazgeç bir şey göndermez", async () => {
    const { w } = await ac2([PK("p1"), PK("p2")]);
    await dugme(w.findAll("li")[0], "Adlandır").trigger("click");
    const alan = w.find('input[aria-label="Passkey adı"]');
    expect(alan.element.value).toBe("Cihaz p1");
    expect(w.findAll("form")).toHaveLength(1);

    await dugme(w, "Vazgeç").trigger("click");
    expect(w.find("form").exists()).toBe(false);
    expect(api.patch).not.toHaveBeenCalled();

    await dugme(w.findAll("li")[1], "Adlandır").trigger("click");
    await w.find('input[aria-label="Passkey adı"]').setValue("İş bilgisayarı");
    api.patch.mockResolvedValue({});
    api.get.mockResolvedValue({ items: [PK("p1"), PK("p2", { name: "İş bilgisayarı" })] });
    await w.find("form").trigger("submit");
    await flushPromises();
    expect(api.patch).toHaveBeenCalledWith("/me/passkeys/p2", { name: "İş bilgisayarı" });
    expect(w.find("form").exists()).toBe(false);
    expect(w.text()).toContain("İş bilgisayarı");
  });

  it("adlandırma hatasında form açık kalır ve hata bildirilir", async () => {
    const { w, pinia } = await ac2();
    await dugme(w, "Adlandır").trigger("click");
    api.patch.mockRejectedValue(hata("Ad en fazla 60 karakter olabilir."));
    await w.find("form").trigger("submit");
    await flushPromises();
    expect(sonToast(pinia)).toMatchObject({ tone: "error", message: "Ad en fazla 60 karakter olabilir." });
    expect(w.find("form").exists()).toBe(true);
  });

  it("siler: önce sorar, onaylanınca siler ve haber verir; vazgeçilirse silmez", async () => {
    const { w, pinia } = await ac2([PK("p1"), PK("p2")]);
    expect(document.body.textContent).not.toContain("silinsin mi?");

    await dugme(w.findAll("li")[1], "Sil").trigger("click");
    expect(document.body.textContent).toContain("“Cihaz p2” silinsin mi?");
    await dugme(w, "Vazgeç").trigger("click");
    expect(document.body.textContent).not.toContain("silinsin mi?");
    expect(api.delete).not.toHaveBeenCalled();

    await dugme(w.findAll("li")[1], "Sil").trigger("click");
    api.delete.mockResolvedValue({});
    api.get.mockResolvedValue({ items: [PK("p1")] });
    const onay = w.findAll('[role="dialog"] button').find((b) => b.text() === "Sil");
    await onay.trigger("click");
    await flushPromises();
    expect(api.delete).toHaveBeenCalledWith("/me/passkeys/p2");
    expect(sonToast(pinia)).toMatchObject({ tone: "success", message: "Passkey silindi." });
    expect(w.emitted("degisti")).toHaveLength(1);
    expect(w.findAll("li")).toHaveLength(1);
    expect(document.body.textContent).not.toContain("silinsin mi?");
  });

  it("silme hatasında hata bildirilir, pencere kapanır, üst bileşen haberdar edilmez", async () => {
    const { w, pinia } = await ac2();
    await dugme(w, "Sil").trigger("click");
    api.delete.mockRejectedValue(hata("Passkey bulunamadı."));
    await w.findAll('[role="dialog"] button').find((b) => b.text() === "Sil").trigger("click");
    await flushPromises();
    expect(sonToast(pinia)).toMatchObject({ tone: "error", message: "Passkey bulunamadı." });
    expect(document.body.textContent).not.toContain("silinsin mi?");
    expect(w.emitted("degisti")).toBeUndefined();
  });
});

describe("Talep ekleri", () => {
  const EK = (id, ek = {}) => ({
    id,
    originalName: `dosya-${id}.png`,
    contentType: "image/png",
    size: 2048,
    isStaff: false,
    createdAt: "2026-03-01T10:00:00Z",
    ...ek
  });
  const indirmeYolu = (id) => `/me/tickets/t1/ekler/${id}`;
  const ac3 = (props) =>
    ac(TalepEkleri, { props: { indirmeYolu, yuklemeYolu: "/me/tickets/t1/ekler", ...props }, stubs: { AppIcon: IKON } });
  const dosyaSec = async (w, dosya) => {
    const girdi = w.find('input[type="file"]');
    let yazilan = null;
    Object.defineProperty(girdi.element, "files", { value: dosya ? [dosya] : [], configurable: true });
    Object.defineProperty(girdi.element, "value", { get: () => "C:\\fakepath\\x", set: (v) => {
        yazilan = v;
      },
      configurable: true });
    await girdi.trigger("change");
    return () => yazilan;
  };
  const dosya = (ad, tur, boyut) => {
    const f = new File(["x"], ad, { type: tur });
    Object.defineProperty(f, "size", { value: boyut });
    return f;
  };

  it("ekleri boyut, kimden ve türüyle listeler; müşteri ve ekip farklı etiket görür", async () => {
    const ekler = [
      EK("a", { size: 1.5 * 1024 * 1024, isStaff: true }),
      EK("b", { size: 2048, contentType: "application/pdf", originalName: "fatura.pdf" }),
      EK("c", { size: 10 })
    ];
    const { w } = await ac3({ ekler });
    const satirlar = w.findAll("li");
    expect(satirlar[0].text()).toContain("dosya-a.png");
    expect(satirlar[0].text()).toContain("1.5 MB · Destek ekibi");
    expect(satirlar[1].text()).toContain("2 KB · Siz");
    expect(satirlar[2].text()).toContain("1 KB", "çok küçük dosya 0 KB görünmez");
    expect(satirlar[0].find("[data-ikon]").attributes("data-ikon")).toBe("gorsel");
    expect(satirlar[1].find("[data-ikon]").attributes("data-ikon")).toBe("belge");

    const { w: ekip } = await ac3({ ekler, bakan: "ekip" });
    expect(ekip.findAll("li")[0].text()).toContain("Ekip");
    expect(ekip.findAll("li")[1].text()).toContain("Müşteri");
    expect(ekip.text()).not.toContain("Destek ekibi");
  });

  it("satıra tıklayınca doğru adresten asıl adıyla indirir; hata bildirilir", async () => {
    const { w, pinia } = await ac3({ ekler: [EK("a"), EK("b", { originalName: "fatura.pdf" })] });
    api.download.mockResolvedValue();
    await w.findAll("li button")[1].trigger("click");
    await flushPromises();
    expect(api.download).toHaveBeenCalledWith("/me/tickets/t1/ekler/b", "fatura.pdf");

    api.download.mockRejectedValue(hata("Ek bulunamadı."));
    await w.findAll("li button")[0].trigger("click");
    await flushPromises();
    expect(sonToast(pinia)).toMatchObject({ tone: "error", message: "Ek bulunamadı." });
  });

  it("yükleme adresi yoksa (ör. kapalı talep) yükleme alanı çizilmez; ek yoksa liste çizilmez", async () => {
    const { w } = await ac3({ ekler: [EK("a")], yuklemeYolu: "" });
    expect(w.find('input[type="file"]').exists()).toBe(false);
    expect(w.text()).not.toContain("Dosya ekle");

    const { w: bos } = await ac3({ ekler: [] });
    expect(bos.find("ul").exists()).toBe(false);
    expect(bos.text()).toContain("5 ek hakkı kaldı");
  });

  it("kalan hakkı sayar; beşinci ekten sonra yükleme kapanır", async () => {
    const { w } = await ac3({ ekler: [EK("a"), EK("b")] });
    expect(w.text()).toContain("3 ek hakkı kaldı");
    expect(dugme(w, "Dosya ekle").attributes("disabled")).toBeUndefined();

    const { w: dolu } = await ac3({ ekler: ["a", "b", "c", "d", "e"].map((id) => EK(id)) });
    expect(dolu.text()).toContain("Bu talebe en fazla 5 ek eklenebilir.");
    expect(dolu.text()).not.toContain("hakkı kaldı");
    expect(dugme(dolu, "Dosya ekle").attributes("disabled")).toBeDefined();
    expect(dolu.find('input[type="file"]').attributes("disabled")).toBeDefined();
  });

  it("izin verilmeyen tür ve 5 MB'tan büyük dosya sunucuya gitmeden reddedilir", async () => {
    const { w, pinia } = await ac3({ ekler: [] });
    await dosyaSec(w, dosya("video.mp4", "video/mp4", 1000));
    expect(sonToast(pinia)).toMatchObject({ tone: "error", message: "Yalnızca PNG, JPEG, WebP görseller ve PDF eklenebilir." });

    await dosyaSec(w, dosya("buyuk.pdf", "application/pdf", 6 * 1024 * 1024));
    expect(sonToast(pinia)).toMatchObject({ tone: "error", message: "Ek en fazla 5 MB olabilir; seçtiğiniz dosya 6.0 MB." });

    await dosyaSec(w, dosya("tam.webp", "image/webp", 5 * 1024 * 1024));
    expect(api.uploadNamed).toHaveBeenCalledTimes(1);
    expect(api.uploadNamed.mock.calls[0][1].name).toBe("tam.webp");
  });

  it("geçerli dosyayı yükler, yüklenirken kilitlenir, bitince haber verir; seçici sıfırlanır", async () => {
    const { w, pinia } = await ac3({ ekler: [] });
    const yukleme = bekleyen();
    api.uploadNamed.mockReturnValue(yukleme.soz);
    const secilen = dosya("ekran.png", "image/png", 300 * 1024);
    const yazilan = await dosyaSec(w, secilen);
    expect(yazilan()).toBe("", "aynı dosya yeniden seçilebilsin diye seçici sıfırlanır");
    expect(api.uploadNamed).toHaveBeenCalledWith("/me/tickets/t1/ekler", secilen);
    expect(dugme(w, "Yükleniyor…").attributes("disabled")).toBeDefined();

    const ek = EK("yeni");
    yukleme.coz(ek);
    await flushPromises();
    expect(sonToast(pinia)).toMatchObject({ tone: "success", message: "Ek yüklendi." });
    expect(w.emitted("eklendi")).toEqual([[ek]]);
    expect(dugme(w, "Dosya ekle").attributes("disabled")).toBeUndefined();
  });

  it("yükleme hatası bildirilir, eklendi olayı çıkmaz; seçim iptal edilirse bir şey olmaz", async () => {
    const { w, pinia } = await ac3({ ekler: [] });
    api.uploadNamed.mockRejectedValue(hata("Dosyanın içeriği türüyle uyuşmuyor."));
    await dosyaSec(w, dosya("sahte.png", "image/png", 100));
    await flushPromises();
    expect(sonToast(pinia)).toMatchObject({ tone: "error", message: "Dosyanın içeriği türüyle uyuşmuyor." });
    expect(w.emitted("eklendi")).toBeUndefined();
    expect(dugme(w, "Dosya ekle").attributes("disabled")).toBeUndefined();

    const toastSayisi = useToastStore(pinia).items.length;
    await dosyaSec(w, null);
    expect(api.uploadNamed).toHaveBeenCalledTimes(1);
    expect(useToastStore(pinia).items).toHaveLength(toastSayisi);
  });
});

describe("Bildirim tercihleri", () => {
  const KONULAR = () => [
    { topic: "shipping", email: true, inApp: true },
    { topic: "support", email: false, inApp: true },
    { topic: "yeni_konu", email: true, inApp: false }
  ];
  const kutular = (w, i) => w.findAll("li")[i].findAll('input[type="checkbox"]');

  it("yüklenirken bekletir, sonra konuları Türkçe adıyla ve mevcut seçimleriyle gösterir", async () => {
    const yukleme = bekleyen();
    api.get.mockReturnValue(yukleme.soz);
    const { w } = await ac(BildirimTercihleri);
    expect(api.get).toHaveBeenCalledWith("/me/notification-preferences");
    expect(w.text()).toContain("Yükleniyor…");
    expect(w.find("form").exists()).toBe(false);

    yukleme.coz({ topics: KONULAR() });
    await flushPromises();
    const satirlar = w.findAll("li");
    expect(satirlar[0].text()).toContain("Kargo adımları");
    expect(satirlar[0].text()).toContain("Paket hazırlanıyor, kargoya verildi, teslim edildi");
    expect(satirlar[1].text()).toContain("Destek yanıtları");
    expect(satirlar[2].find("p.font-medium").text()).toBe("yeni_konu", "bilinmeyen konu kodu yine görünür");
    expect(kutular(w, 0).map((k) => k.element.checked)).toEqual([true, true]);
    expect(kutular(w, 1).map((k) => k.element.checked)).toEqual([false, true]);
    expect(kutular(w, 2).map((k) => k.element.checked)).toEqual([true, false]);
    expect(w.text()).not.toContain("Yükleniyor…");
  });

  it("değiştirilen seçimleri kaydeder ve sunucunun mesajını gösterir; kaydederken düğme kilitlenir", async () => {
    api.get.mockResolvedValue({ topics: KONULAR() });
    const { w, pinia } = await ac(BildirimTercihleri);
    await kutular(w, 0)[0].setValue(false);
    await kutular(w, 1)[0].setValue(true);

    const kayit = bekleyen();
    api.put.mockReturnValue(kayit.soz);
    await w.find("form").trigger("submit");
    expect(api.put).toHaveBeenCalledWith("/me/notification-preferences", {
      topics: [
        { topic: "shipping", email: false, inApp: true },
        { topic: "support", email: true, inApp: true },
        { topic: "yeni_konu", email: true, inApp: false }
      ]
    });
    expect(dugme(w, "Kaydediliyor…").attributes("disabled")).toBeDefined();

    kayit.coz({ message: "Bildirim tercihleriniz kaydedildi." });
    await flushPromises();
    expect(sonToast(pinia)).toMatchObject({ tone: "success", message: "Bildirim tercihleriniz kaydedildi." });
    expect(dugme(w, "Tercihlerimi kaydet").attributes("disabled")).toBeUndefined();
  });

  it("kaydetme hatası bildirilir ve düğme yeniden açılır", async () => {
    api.get.mockResolvedValue({ topics: KONULAR() });
    const { w, pinia } = await ac(BildirimTercihleri);
    api.put.mockRejectedValue(hata("Güvenlik bildirimleri kapatılamaz."));
    await w.find("form").trigger("submit");
    await flushPromises();
    expect(sonToast(pinia)).toMatchObject({ tone: "error", message: "Güvenlik bildirimleri kapatılamaz." });
    expect(dugme(w, "Tercihlerimi kaydet").attributes("disabled")).toBeUndefined();
  });

  it("yükleme hatasında açıklama ve yeniden deneme gösterir; yeniden deneyince form gelir", async () => {
    api.get.mockRejectedValueOnce(hata("Sunucuya ulaşılamadı."));
    const { w } = await ac(BildirimTercihleri);
    expect(w.text()).toContain("Sunucuya ulaşılamadı.");
    expect(w.find("form").exists()).toBe(false);
    expect(w.text()).not.toContain("Yükleniyor…");

    api.get.mockResolvedValue({ topics: KONULAR() });
    await dugme(w, "Yeniden dene").trigger("click");
    await flushPromises();
    expect(w.text()).not.toContain("Sunucuya ulaşılamadı.");
    expect(w.findAll("li")).toHaveLength(3);
  });
});
