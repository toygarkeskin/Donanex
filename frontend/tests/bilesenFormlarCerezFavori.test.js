// @vitest-environment jsdom
import { describe, it, expect, beforeEach, afterEach, vi } from "vitest";
import { mount, flushPromises } from "@vue/test-utils";

vi.mock("../src/lib/api", async (orijinal) => {
  const gercek = await orijinal();
  const cagri = vi.fn();
  const api = Object.assign(cagri, { get: vi.fn(), post: vi.fn(), put: vi.fn(), patch: vi.fn(), delete: vi.fn() });
  return { ...gercek, api, refreshAccessToken: vi.fn(() => Promise.resolve(null)), oturumIziVar: () => false };
});

import { api } from "../src/lib/api";
import IadeTalebiFormu from "../src/components/IadeTalebiFormu.vue";
import GarantiTalebiFormu from "../src/components/GarantiTalebiFormu.vue";
import FavoriDugmesi from "../src/components/FavoriDugmesi.vue";
import ThemeToggle from "../src/components/ThemeToggle.vue";
import FiltreBolumu from "../src/components/FiltreBolumu.vue";
import { ac, para, hata, temizle } from "./destek.js";

const UYE = { id: "u1", fullName: "Ada", email: "a@x.test", roles: ["CUSTOMER"], isSystemAdmin: false, stores: [] };

const kalem = (productId, quantity, ek = {}) => ({
  productId,
  name: `Ürün ${productId}`,
  quantity,
  unitPrice: para(250000),
  imageUrl: null,
  ...ek
});
const paket = (ek = {}) => ({
  id: "pk1",
  storeName: "Mağaza Bir",
  returnableUntil: new Date(Date.now() + 5 * 86400000).toISOString(),
  warrantyUntil: new Date(Date.now() + 300 * 86400000).toISOString(),
  items: [kalem("p1", 3)],
  returns: [],
  warrantyClaims: [],
  ...ek
});

beforeEach(() => {
  vi.clearAllMocks();
  localStorage.clear();
  vi.spyOn(console, "warn").mockImplementation(() => {});
});
afterEach(() => {
  temizle();
  vi.unstubAllEnvs();
  document.documentElement.removeAttribute("data-theme");
  document.documentElement.style.colorScheme = "";
  vi.restoreAllMocks();
});

describe("İade talebi formu", () => {
  const form = (p = paket()) => ac(IadeTalebiFormu, { props: { paket: p } });
  const gonder = async (w) => {
    await w.find("form").trigger("submit");
    await flushPromises();
  };

  it("paket yoksa hiçbir şey çizilmez", async () => {
    const { w } = await ac(IadeTalebiFormu, { props: { paket: null } });
    expect(w.find("form").exists()).toBe(false);
  });

  it("tek iade edilebilir kalemde adet 1 hazır seçilidir ve tutar yazılır", async () => {
    const { w } = await form(paket({ items: [kalem("p1", 3)] }));
    expect(w.find("#adet-p1").element.value).toBe("1");
    expect(w.text()).toContain("₺2.500,00");
    expect(w.find("button[type=submit]").attributes("disabled")).toBeUndefined();
  });

  it("birden çok kalemde hiçbiri seçili gelmez; gönder düğmesi kapalıdır; seçtikçe tutar toplanır", async () => {
    const { w } = await form(paket({ items: [kalem("p1", 2), kalem("p2", 2)] }));
    expect(w.find("button[type=submit]").attributes("disabled")).toBeDefined();
    expect(w.text()).toContain("₺0,00");
    await w.find("#adet-p1").setValue("2");
    await w.find("#adet-p2").setValue("1");
    expect(w.text()).toContain("₺7.500,00");
    expect(w.find("button[type=submit]").attributes("disabled")).toBeUndefined();
  });

  it("daha önce istenen adetler düşülür; tamamı istenen kalem listede çıkmaz; reddedilen talep adedi geri açar", async () => {
    const p = paket({
      items: [kalem("p1", 3), kalem("p2", 1)],
      returns: [
        { status: "requested", items: [{ productId: "p1", quantity: 2 }] },
        { status: "requested", items: [{ productId: "p2", quantity: 1 }] },
        { status: "rejected", items: [{ productId: "p1", quantity: 1 }] }
      ]
    });
    const { w } = await form(p);
    expect(w.find("#adet-p2").exists()).toBe(false);
    expect(w.text()).toContain("en fazla 1");
    expect(w.findAll("#adet-p1 option").length).toBe(2);
  });

  it("sebep seçilmeden gönderilmez; istek atılmaz", async () => {
    const { w } = await form();
    await gonder(w);
    expect(w.text()).toContain("İade sebebini seçin.");
    expect(api.post).not.toHaveBeenCalled();
  });

  it("'Diğer' seçilip açıklama boşsa uyarı verir; yazılınca gönderilir", async () => {
    const { w } = await form();
    await w.find("#iade-sebep").setValue("other");
    await gonder(w);
    expect(w.text()).toContain("kısa bir açıklama yazın");
    expect(api.post).not.toHaveBeenCalled();
    api.post.mockResolvedValue({ id: "r1" });
    await w.find("#iade-aciklama").setValue("  Kutusu ezik  ");
    await gonder(w);
    expect(api.post).toHaveBeenCalledWith("/me/returns", {
      packageId: "pk1",
      reason: "other",
      note: "Kutusu ezik",
      items: [{ productId: "p1", quantity: 1 }]
    });
  });

  it("başarılı gönderimde yalnızca seçilen kalemler gider, açıklama boşsa note null olur ve 'gonderildi' yayılır", async () => {
    api.post.mockResolvedValue({ id: "r9" });
    const { w } = await form(paket({ items: [kalem("p1", 2), kalem("p2", 2)] }));
    await w.find("#adet-p2").setValue("2");
    await w.find("#iade-sebep").setValue("defective");
    await gonder(w);
    expect(api.post).toHaveBeenCalledWith("/me/returns", {
      packageId: "pk1",
      reason: "defective",
      note: null,
      items: [{ productId: "p2", quantity: 2 }]
    });
    expect(w.emitted("gonderildi")[0][0]).toEqual({ id: "r9" });
  });

  it("sunucu hatası ekranda gösterilir, form açık kalır ve düğme yeniden kullanılabilir", async () => {
    api.post.mockRejectedValue(hata("İade süresi dolmuş."));
    const { w } = await form();
    await w.find("#iade-sebep").setValue("defective");
    await gonder(w);
    expect(w.text()).toContain("İade süresi dolmuş.");
    expect(w.emitted("gonderildi")).toBeUndefined();
    expect(w.find("button[type=submit]").attributes("disabled")).toBeUndefined();
  });

  it("Vazgeç ve arka plana tıklama 'kapat' yayar; form içi tıklama yaymaz", async () => {
    const { w } = await form();
    await w.find("button.btn-secondary").trigger("click");
    expect(w.emitted("kapat")).toHaveLength(1);
    await w.find("[role=dialog]").trigger("click");
    expect(w.emitted("kapat")).toHaveLength(2);
    await w.find("form").trigger("click");
    expect(w.emitted("kapat")).toHaveLength(2);
  });

  it("paket değişince seçimler ve hata sıfırlanır", async () => {
    const { w } = await form(paket({ items: [kalem("p1", 2), kalem("p2", 2)] }));
    await w.find("#adet-p1").setValue("2");
    await gonder(w);
    expect(w.text()).toContain("İade sebebini seçin.");
    await w.setProps({ paket: paket({ id: "pk2", items: [kalem("p5", 2), kalem("p6", 2)] }) });
    expect(w.text()).not.toContain("İade sebebini seçin.");
    expect(w.find("#adet-p5").element.value).toBe("0");
  });
});

describe("Garanti talebi formu", () => {
  const form = (p = paket()) => ac(GarantiTalebiFormu, { props: { paket: p } });
  const gonder = async (w) => {
    await w.find("form").trigger("submit");
    await flushPromises();
  };

  it("tek kalemde ürün hazır seçilidir; çok kalemde seçilmeden düğme kapalıdır", async () => {
    const a = await form(paket({ items: [kalem("p1", 1)] }));
    expect(a.w.find("input[type=radio]").element.checked).toBe(true);
    expect(a.w.find("button[type=submit]").attributes("disabled")).toBeUndefined();
    temizle();
    const b = await form(paket({ items: [kalem("p1", 1), kalem("p2", 1)] }));
    expect(b.w.findAll("input[type=radio]").every((r) => !r.element.checked)).toBe(true);
    expect(b.w.find("button[type=submit]").attributes("disabled")).toBeDefined();
  });

  it("tamamlanmış iade ile açık/onaylı garanti talepleri adetten düşer; reddedilen ve kapanan düşmez", async () => {
    const p = paket({
      items: [kalem("p1", 3), kalem("p2", 2), kalem("p3", 1)],
      returns: [
        { status: "completed", items: [{ productId: "p1", quantity: 1 }] },
        { status: "requested", items: [{ productId: "p3", quantity: 1 }] }
      ],
      warrantyClaims: [
        { productId: "p2", status: "approved", quantity: 1 },
        { productId: "p2", status: "rejected", quantity: 1 },
        { productId: "p3", status: "closed", quantity: 1 }
      ]
    });
    const { w } = await form(p);
    expect(w.findAll("input[type=radio]").length).toBe(3);
    await w.findAll("input[type=radio]")[0].setValue(true);
    expect(w.findAll("#garanti-adet option").length).toBe(2);
    await w.findAll("input[type=radio]")[1].setValue(true);
    expect(w.find("#garanti-adet").exists()).toBe(false);
  });

  it("tamamı kapsanmış kalem hiç listelenmez", async () => {
    const p = paket({
      items: [kalem("p1", 1), kalem("p2", 1)],
      warrantyClaims: [{ productId: "p1", status: "requested", quantity: 1 }]
    });
    const { w } = await form(p);
    expect(w.findAll("input[type=radio]").length).toBe(1);
  });

  it("ürün seçilmeden ve 10 karakterden kısa açıklamayla gönderilmez", async () => {
    const { w } = await form(paket({ items: [kalem("p1", 1), kalem("p2", 1)] }));
    await gonder(w);
    expect(w.text()).toContain("Arızalı ürünü seçin.");
    await w.findAll("input[type=radio]")[0].setValue(true);
    await w.find("#garanti-aciklama").setValue("  kısa  ");
    await gonder(w);
    expect(w.text()).toContain("en az 10 karakterle");
    expect(api.post).not.toHaveBeenCalled();
  });

  it("başarılı gönderimde ürün, adet ve kırpılmış açıklama gider; 'gonderildi' yayılır", async () => {
    api.post.mockResolvedValue({ id: "g1" });
    const { w } = await form(paket({ items: [kalem("p1", 3)] }));
    await w.find("#garanti-adet").setValue("2");
    await w.find("#garanti-aciklama").setValue("  Açılışta ekran gelmiyor.  ");
    await gonder(w);
    expect(api.post).toHaveBeenCalledWith("/me/warranty-claims", {
      packageId: "pk1",
      productId: "p1",
      quantity: 2,
      description: "Açılışta ekran gelmiyor."
    });
    expect(w.emitted("gonderildi")[0][0]).toEqual({ id: "g1" });
  });

  it("sunucu hatası gösterilir; Vazgeç 'kapat' yayar", async () => {
    api.post.mockRejectedValue(hata("Garanti süresi dolmuş."));
    const { w } = await form();
    await w.find("#garanti-aciklama").setValue("Ekran titriyor ve kapanıyor.");
    await gonder(w);
    expect(w.text()).toContain("Garanti süresi dolmuş.");
    await w.find("button.btn-secondary").trigger("click");
    expect(w.emitted("kapat")).toHaveLength(1);
  });
});

describe("Çerez bandı", () => {
  async function taze(alan) {
    vi.resetModules();
    vi.stubEnv("VITE_ANALITIK_ALAN", alan);
    const destek = await import("./destek.js");
    const Bant = (await import("../src/components/CerezBandi.vue")).default;
    const tercih = await import("../src/lib/cerezTercihi");
    const acilan = await destek.ac(Bant);
    sonTemizle = destek.temizle;
    return { ...acilan, tercih };
  }
  let sonTemizle = null;
  afterEach(() => sonTemizle?.());

  it("ölçüm alanı tanımlı değilse bant da tercih düğmesi de hiç çizilmez", async () => {
    const { w } = await taze("");
    expect(w.find("section").exists()).toBe(false);
    expect(w.find("button").exists()).toBe(false);
  });

  it("alan tanımlı ve karar yokken bant çıkar; 'Kabul et' kaydı yazar, bandı kapatır, tercih düğmesini açar", async () => {
    const { w, tercih } = await taze("analitik.test");
    expect(w.find("section").exists()).toBe(true);
    expect(tercih.analitikIzni.value).toBe(false);
    await w.findAll("button").find((b) => b.text() === "Kabul et").trigger("click");
    const kayit = JSON.parse(localStorage.getItem("donanex-cerez-tercihi"));
    expect(kayit).toMatchObject({ surum: 1, analitik: true });
    expect(tercih.analitikIzni.value).toBe(true);
    expect(w.find("section").exists()).toBe(false);
    expect(w.text()).toContain("Çerez tercihleri");
  });

  it("'Reddet' ölçüme izin vermez ve tercihi kapalı olarak saklar", async () => {
    const { w, tercih } = await taze("analitik.test");
    await w.findAll("button").find((b) => b.text() === "Reddet").trigger("click");
    expect(JSON.parse(localStorage.getItem("donanex-cerez-tercihi")).analitik).toBe(false);
    expect(tercih.analitikIzni.value).toBe(false);
    expect(tercih.kararVerildi.value).toBe(true);
  });

  it("'Çerez tercihleri' düğmesi paneli yeniden açar ve mevcut tercihi gösterir", async () => {
    localStorage.setItem("donanex-cerez-tercihi", JSON.stringify({ surum: 1, analitik: true, tarih: "2026-01-01" }));
    const { w } = await taze("analitik.test");
    expect(w.find("section").exists()).toBe(false);
    await w.find("button").trigger("click");
    expect(w.find("section").exists()).toBe(true);
    expect(w.text()).toContain("ölçüm açık");
  });

  it("eski sürüm ya da bozuk kayıt yok sayılır; bant yeniden sorar", async () => {
    localStorage.setItem("donanex-cerez-tercihi", JSON.stringify({ surum: 0, analitik: true }));
    const a = await taze("analitik.test");
    expect(a.w.find("section").exists()).toBe(true);
    sonTemizle();
    localStorage.setItem("donanex-cerez-tercihi", "{bozuk");
    const b = await taze("analitik.test");
    expect(b.w.find("section").exists()).toBe(true);
    expect(b.tercih.analitikIzni.value).toBe(false);
  });
});

describe("Favori düğmesi", () => {
  const dugme = (kullanici = UYE, once = null) => ac(FavoriDugmesi, { props: { productId: "p1" }, kullanici, once });

  it("oturum yokken giriş ekranına yollar; istek atmaz", async () => {
    let giris;
    const { w } = await ac(FavoriDugmesi, {
      props: { productId: "p1" },
      once: async () => {
        const { useAuthStore } = await import("../src/stores/auth.js");
        giris = vi.fn();
        useAuthStore().login = giris;
      }
    });
    await w.find("button").trigger("click");
    expect(giris).toHaveBeenCalledWith("/");
    expect(api.put).not.toHaveBeenCalled();
  });

  it("ekler ve çıkarır; etiket ve aria-pressed durumu izler", async () => {
    api.put.mockResolvedValue({});
    api.delete.mockResolvedValue({});
    const { w } = await dugme();
    const b = w.find("button");
    expect(b.attributes("aria-pressed")).toBe("false");
    expect(b.attributes("aria-label")).toBe("Favorilere ekle");
    await b.trigger("click");
    await flushPromises();
    expect(api.put).toHaveBeenCalledWith("/me/favorites/p1", {});
    expect(b.attributes("aria-pressed")).toBe("true");
    expect(b.attributes("aria-label")).toBe("Favorilerden çıkar");
    await b.trigger("click");
    await flushPromises();
    expect(api.delete).toHaveBeenCalledWith("/me/favorites/p1");
    expect(b.attributes("aria-pressed")).toBe("false");
  });

  it("istek başarısızsa durum değişmez", async () => {
    api.put.mockRejectedValue(hata("Sunucu hatası"));
    const { w } = await dugme();
    await w.find("button").trigger("click");
    await flushPromises();
    expect(w.find("button").attributes("aria-pressed")).toBe("false");
  });

  it("istek sürerken ikinci tıklama yok sayılır (çift istek yok)", async () => {
    let bitir;
    api.put.mockImplementation(() => new Promise((r) => (bitir = r)));
    const { w } = await dugme();
    await w.find("button").trigger("click");
    await w.find("button").trigger("click");
    expect(api.put).toHaveBeenCalledTimes(1);
    bitir({});
    await flushPromises();
  });

  it("tıklama üstteki bağlantıya/karta yayılmaz ve varsayılan davranış engellenir", async () => {
    api.put.mockResolvedValue({});
    const { w } = await dugme();
    const ustte = vi.fn();
    w.element.parentElement.addEventListener("click", ustte);
    const olay = new MouseEvent("click", { bubbles: true, cancelable: true });
    w.find("button").element.dispatchEvent(olay);
    await flushPromises();
    expect(olay.defaultPrevented).toBe(true);
    expect(ustte).not.toHaveBeenCalled();
  });
});

describe("Tema düğmesi", () => {
  it("varsayılan açık temadır; tıklayınca koyuya geçer, kaydeder ve belgeye uygular; tekrar tıklayınca döner", async () => {
    const { w } = await ac(ThemeToggle);
    const b = w.find("button");
    expect(b.attributes("aria-pressed")).toBe("false");
    expect(b.attributes("title")).toBe("Koyu temaya geç");
    await b.trigger("click");
    expect(b.attributes("aria-pressed")).toBe("true");
    expect(b.attributes("title")).toBe("Açık temaya geç");
    expect(localStorage.getItem("tema")).toBe("koyu");
    expect(document.documentElement.getAttribute("data-theme")).toBe("dark");
    expect(document.documentElement.style.colorScheme).toBe("dark");
    await b.trigger("click");
    expect(localStorage.getItem("tema")).toBe("acik");
    expect(document.documentElement.getAttribute("data-theme")).toBe("light");
  });

  it("kayıtlı koyu tercih sayfa açılışında korunur", async () => {
    localStorage.setItem("tema", "koyu");
    const { w } = await ac(ThemeToggle);
    expect(w.find("button").attributes("aria-pressed")).toBe("true");
    expect(w.find(".sr-only").text()).toBe("Açık temaya geç");
  });
});

describe("Filtre bölümü", () => {
  const bolum = (props) =>
    mount(FiltreBolumu, { props: { baslik: "Marka", ...props }, slots: { default: "<p class='ic'>Asus</p>" }, attachTo: document.body });
  const gorunur = (w) => w.find(".pt-1").element.style.display !== "none";

  it("varsayılan kapalıdır; başlığa tıklayınca açılır ve kapanır; aria-expanded izler", async () => {
    const w = bolum();
    expect(gorunur(w)).toBe(false);
    expect(w.find("button").attributes("aria-expanded")).toBe("false");
    await w.find("button").trigger("click");
    expect(gorunur(w)).toBe(true);
    expect(w.find("button").attributes("aria-expanded")).toBe("true");
    await w.find("button").trigger("click");
    expect(gorunur(w)).toBe(false);
    w.unmount();
  });

  it("seçili filtre varsa açık başlar ve seçili sayısı rozetle yazılır; sıfırsa rozet yoktur", async () => {
    const w = bolum({ secili: 2 });
    expect(gorunur(w)).toBe(true);
    expect(w.find("button span.rounded-full").text()).toBe("2");
    w.unmount();
    const k = bolum();
    expect(k.find("button span.rounded-full").exists()).toBe(false);
    k.unmount();
  });

  it("kapalıyken dışarıdan filtre seçilirse kendiliğinden açılır; seçim kalkınca kullanıcı kapatmadıkça açık kalır", async () => {
    const w = bolum();
    expect(gorunur(w)).toBe(false);
    await w.setProps({ secili: 1 });
    expect(gorunur(w)).toBe(true);
    await w.setProps({ secili: 0 });
    expect(gorunur(w)).toBe(true);
    w.unmount();
  });

  it("varsayilanAcik ile seçimsiz de açık başlar", async () => {
    const w = bolum({ varsayilanAcik: true });
    expect(gorunur(w)).toBe(true);
    w.unmount();
  });
});
