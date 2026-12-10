// @vitest-environment jsdom
// Tarayıcı hata bildirimi, gizlilik dostu analitik, tema, kaydırma animasyonu ve service worker.
import { describe, it, expect, beforeEach, afterEach, vi } from "vitest";
import { readFileSync } from "node:fs";
import { fileURLToPath } from "node:url";
import { createPinia, setActivePinia } from "pinia";
import { nextTick } from "vue";

const kaynak = (yol) => readFileSync(fileURLToPath(new URL(yol, import.meta.url)), "utf8");

afterEach(() => {
  vi.unstubAllGlobals();
  vi.unstubAllEnvs();
  vi.useRealTimers();
  vi.restoreAllMocks();
  localStorage.clear();
  document.head.querySelectorAll("#analitik-betigi").forEach((b) => b.remove());
});

describe("Tarayıcı hata bildirimi", () => {
  let fetchSahte;
  const taze = async () => {
    vi.resetModules();
    fetchSahte = vi.fn(() => Promise.resolve({ ok: true }));
    vi.stubGlobal("fetch", fetchSahte);
    return import("../src/lib/hataBildirimi.js");
  };
  const govde = (i = 0) => JSON.parse(fetchSahte.mock.calls[i][1].body);

  beforeEach(() => {
    window.history.replaceState(null, "", "/giris?kod=GIZLI-BELIRTEC#erisim=abc");
  });

  it("yalnızca mesaj ve sayfa YOLU gider; sorgu dizesi ve # kısmındaki belirteç gönderilmez", async () => {
    const { hataBildir } = await taze();
    hataBildir(new Error("Patladı"), "window");
    expect(fetchSahte).toHaveBeenCalledTimes(1);
    const [adres, secenek] = fetchSahte.mock.calls[0];
    expect(adres).toBe("/api/telemetry/errors");
    expect(secenek).toMatchObject({ method: "POST", keepalive: true, credentials: "same-origin" });
    expect(govde()).toEqual({ message: "window: Patladı", path: "/giris" });
    expect(secenek.body).not.toContain("GIZLI-BELIRTEC");
    expect(secenek.body).not.toContain("erisim");
  });

  it("aynı hata bir kez gönderilir; kaynak farklıysa ayrı sayılır", async () => {
    const { hataBildir } = await taze();
    hataBildir(new Error("Aynı"));
    hataBildir(new Error("Aynı"));
    hataBildir(new Error("Aynı"), "promise");
    expect(fetchSahte).toHaveBeenCalledTimes(2);
    expect(govde(0).message).toBe("Aynı");
  });

  it("bir sayfa yüklemesinde en çok 10 bildirim gider", async () => {
    const { hataBildir } = await taze();
    for (let i = 0; i < 15; i++) hataBildir(new Error(`Hata ${i}`));
    expect(fetchSahte).toHaveBeenCalledTimes(10);
  });

  it("dış betik ve ResizeObserver gürültüsü ile boş mesaj gönderilmez; mesaj 500 karakterle kesilir", async () => {
    const { hataBildir } = await taze();
    hataBildir("Script error.");
    hataBildir(new Error("ResizeObserver loop completed with undelivered notifications."));
    hataBildir("");
    hataBildir(null);
    expect(fetchSahte).not.toHaveBeenCalled();
    hataBildir("x".repeat(800));
    expect(govde().message).toHaveLength(500);
  });

  it("gönderim başarısız olsa da ya da fetch hata fırlatsa da yeni hata üretmez", async () => {
    const { hataBildir } = await taze();
    // Başarısız gönderimin sözü yakalanmalı: yoksa "yakalanmamış söz" olarak yeni bir hata döngüsü başlar.
    const yakala = vi.fn();
    fetchSahte.mockReturnValueOnce({ catch: yakala });
    expect(() => hataBildir(new Error("Bir"))).not.toThrow();
    expect(yakala).toHaveBeenCalledWith(expect.any(Function));
    expect(() => yakala.mock.calls[0][0](new Error("ağ yok"))).not.toThrow();
    fetchSahte.mockImplementationOnce(() => {
      throw new Error("fetch yok");
    });
    expect(() => hataBildir(new Error("İki"))).not.toThrow();
    await Promise.resolve();
  });

  it("başlatınca pencere hataları, 5xx ve beklenmeyen söz hataları bildirilir; 4xx API hataları bildirilmez", async () => {
    const { hataBildiriminiBaslat } = await taze();
    const ekle = vi.spyOn(window, "addEventListener");
    const app = { config: { errorHandler: undefined } };
    hataBildiriminiBaslat(app);
    const dinleyici = (ad) => ekle.mock.calls.find(([o]) => o === ad)[1];
    dinleyici("error")({ error: new Error("Pencere hatası") });
    dinleyici("unhandledrejection")({ reason: Object.assign(new Error("Bulunamadı"), { status: 404 }) });
    dinleyici("unhandledrejection")({ reason: Object.assign(new Error("Sunucu çöktü"), { status: 503 }) });
    dinleyici("unhandledrejection")({ reason: new Error("Bilinmeyen") });
    expect(fetchSahte.mock.calls.map((_, i) => govde(i).message)).toEqual([
      "window: Pencere hatası",
      "promise: Sunucu çöktü",
      "promise: Bilinmeyen"
    ]);
  });

  it("Vue hata işleyicisi bildirir ve varsa öncekini, yoksa konsolu çağırır", async () => {
    const { hataBildiriminiBaslat } = await taze();
    vi.spyOn(window, "addEventListener").mockImplementation(() => {});
    const onceki = vi.fn();
    const a = { config: { errorHandler: onceki } };
    hataBildiriminiBaslat(a);
    const hata = new Error("Bileşen hatası");
    a.config.errorHandler(hata, null, "render function");
    expect(govde().message).toBe("vue:render function: Bileşen hatası");
    expect(onceki).toHaveBeenCalledWith(hata, null, "render function");
    const konsol = vi.spyOn(console, "error").mockImplementation(() => {});
    const b = { config: {} };
    hataBildiriminiBaslat(b);
    b.config.errorHandler(new Error("İkinci"), null, "setup function");
    expect(konsol).toHaveBeenCalled();
  });
});

describe("Analitik (yalnızca onayla)", () => {
  const taze = async ({ alan = "donanex.test", betik } = {}) => {
    vi.resetModules();
    vi.stubEnv("VITE_ANALITIK_ALAN", alan);
    if (betik !== undefined) vi.stubEnv("VITE_ANALITIK_BETIK", betik);
    const tercih = await import("../src/lib/cerezTercihi.js");
    const { analitigiBaslat } = await import("../src/lib/analitik.js");
    return { tercih, analitigiBaslat };
  };
  const betik = () => document.getElementById("analitik-betigi");

  it("onay verilmeden betik yüklenmez; kabul edilince alan adıyla ve ertelenmiş yüklenir", async () => {
    const { tercih, analitigiBaslat } = await taze();
    analitigiBaslat();
    expect(betik()).toBeNull();
    tercih.tercihiKaydet(true);
    await nextTick();
    expect(betik().src).toBe("https://plausible.io/js/script.js");
    expect(betik().dataset.domain).toBe("donanex.test");
    expect(betik().defer).toBe(true);
  });

  it("onay geri alınınca betik sayfadan kaldırılır; yeniden kabulde tek betik olur", async () => {
    const { tercih, analitigiBaslat } = await taze();
    tercih.tercihiKaydet(true);
    analitigiBaslat();
    expect(betik()).not.toBeNull();
    tercih.tercihiKaydet(false);
    await nextTick();
    expect(betik()).toBeNull();
    tercih.tercihiKaydet(true);
    await nextTick();
    analitigiBaslat();
    expect(document.querySelectorAll("#analitik-betigi")).toHaveLength(1);
  });

  it("ölçülecek alan yapılandırılmamışsa kabul edilmiş olsa bile hiçbir şey yüklenmez", async () => {
    localStorage.setItem("donanex-cerez-tercihi", JSON.stringify({ surum: 1, analitik: true }));
    const { analitigiBaslat } = await taze({ alan: "  " });
    analitigiBaslat();
    expect(betik()).toBeNull();
  });

  it("çerez onayı yalnızca ölçüm alanı yapılandırılmışsa izin sayılır", async () => {
    localStorage.setItem("donanex-cerez-tercihi", JSON.stringify({ surum: 1, analitik: true }));
    const bos = await taze({ alan: "" });
    expect(bos.tercih.analitikIzni.value).toBe(false);
    const dolu = await taze();
    expect(dolu.tercih.analitikIzni.value).toBe(true);
  });

  it("izin olsa bile ölçüm alanı boşsa betik eklenmez (ikinci savunma)", async () => {
    vi.resetModules();
    vi.stubEnv("VITE_ANALITIK_ALAN", "");
    const { ref: vueRef } = await import("vue");
    vi.doMock("../src/lib/cerezTercihi.js", () => ({ analitikIzni: vueRef(true) }));
    const { analitigiBaslat } = await import("../src/lib/analitik.js");
    analitigiBaslat();
    expect(betik()).toBeNull();
    vi.doUnmock("../src/lib/cerezTercihi.js");
  });

  it("betik adresi yalnızca https ise kullanılır; http ya da bozuk adres yüklenmez", async () => {
    localStorage.setItem("donanex-cerez-tercihi", JSON.stringify({ surum: 1, analitik: true }));
    const a = await taze({ betik: "https://olcum.donanex.test/s.js" });
    a.analitigiBaslat();
    expect(betik().src).toBe("https://olcum.donanex.test/s.js");
    betik().remove();
    const b = await taze({ betik: "http://olcum.donanex.test/s.js" });
    b.analitigiBaslat();
    expect(betik()).toBeNull();
    const c = await taze({ betik: "javascript:alert(1)" });
    c.analitigiBaslat();
    expect(betik()).toBeNull();
    const d = await taze({ betik: "bozuk adres" });
    d.analitigiBaslat();
    expect(betik()).toBeNull();
  });
});

describe("Tema", () => {
  const taze = async () => {
    vi.resetModules();
    const { useThemeStore } = await import("../src/stores/theme.js");
    setActivePinia(createPinia());
    return useThemeStore();
  };

  it("kayıt yoksa açık temadır; kayıtlı koyu tema hatırlanır", async () => {
    expect((await taze()).tema).toBe("acik");
    localStorage.setItem("tema", "koyu");
    const tema = await taze();
    expect(tema.koyuMu).toBe(true);
    expect(tema.etiket).toBe("Açık temaya geç");
  });

  it("değiştirince kaydedilir ve sayfaya uygulanır (data-theme ve color-scheme)", async () => {
    const tema = await taze();
    tema.degistir();
    expect(localStorage.getItem("tema")).toBe("koyu");
    expect(document.documentElement.getAttribute("data-theme")).toBe("dark");
    expect(document.documentElement.style.colorScheme).toBe("dark");
    tema.degistir();
    expect(localStorage.getItem("tema")).toBe("acik");
    expect(document.documentElement.getAttribute("data-theme")).toBe("light");
    expect(tema.etiket).toBe("Koyu temaya geç");
  });

  it("tarayıcı depolaması kapalıysa (gizli pencere) okuma ve yazma hata vermeden açık temada çalışır", async () => {
    vi.spyOn(Storage.prototype, "getItem").mockImplementation(() => {
      throw new Error("SecurityError");
    });
    vi.spyOn(Storage.prototype, "setItem").mockImplementation(() => {
      throw new Error("QuotaExceededError");
    });
    const tema = await taze();
    expect(tema.tema).toBe("acik");
    expect(() => tema.degistir()).not.toThrow();
    expect(document.documentElement.getAttribute("data-theme")).toBe("dark");
  });

  it("açılış betiği (tema.js) temayı Vue'dan önce aynı kurala göre uygular", () => {
    const calistir = () => new Function(kaynak("../public/tema.js"))();
    localStorage.setItem("tema", "koyu");
    calistir();
    expect(document.documentElement.getAttribute("data-theme")).toBe("dark");
    localStorage.setItem("tema", "tanimsiz");
    calistir();
    expect(document.documentElement.getAttribute("data-theme")).toBe("light");
    vi.spyOn(Storage.prototype, "getItem").mockImplementation(() => {
      throw new Error("SecurityError");
    });
    expect(calistir).not.toThrow();
    expect(document.documentElement.style.colorScheme).toBe("light");
  });
});

describe("Kaydırınca belirme (v-reveal)", () => {
  let gozlenen, geriCagri, ayar, birakilan, kurulan;
  class SahteGozlemci {
    constructor(cb, secenek) {
      kurulan += 1;
      geriCagri = cb;
      ayar = secenek;
    }
    observe(el) {
      gozlenen.push(el);
    }
    unobserve(el) {
      birakilan.push(el);
    }
  }
  const taze = async ({ hareketAzalt = false, gozlemciVar = true } = {}) => {
    vi.resetModules();
    gozlenen = [];
    birakilan = [];
    kurulan = 0;
    geriCagri = null;
    if (gozlemciVar) vi.stubGlobal("IntersectionObserver", SahteGozlemci);
    else vi.stubGlobal("IntersectionObserver", undefined);
    vi.stubGlobal("matchMedia", vi.fn(() => ({ matches: hareketAzalt })));
    return (await import("../src/lib/reveal.js")).vReveal;
  };

  it("öğe gizlenir, sırasına göre 60 ms gecikme alır (en çok 8); tek gözlemci paylaşılır", async () => {
    const v = await taze();
    const a = document.createElement("div");
    const b = document.createElement("div");
    const c = document.createElement("div");
    v.mounted(a, { value: undefined });
    v.mounted(b, { value: 3 });
    v.mounted(c, { value: 50 });
    expect(a.classList.contains("rv")).toBe(true);
    expect(a.style.transitionDelay).toBe("");
    expect(b.style.transitionDelay).toBe("180ms");
    expect(c.style.transitionDelay).toBe("480ms");
    expect(gozlenen).toEqual([a, b, c]);
    expect(kurulan).toBe(1);
    expect(ayar).toEqual({ rootMargin: "0px 0px -8% 0px", threshold: 0.08 });
  });

  it("ekrana girince belirir, izleme biter ve animasyon sonrası geçici sınıflar sökülür", async () => {
    const v = await taze();
    vi.useFakeTimers();
    const el = document.createElement("div");
    const disarida = document.createElement("div");
    v.mounted(el, { value: 2 });
    v.mounted(disarida, {});
    geriCagri([
      { isIntersecting: true, target: el },
      { isIntersecting: false, target: disarida }
    ]);
    expect(el.classList.contains("rv-in")).toBe(true);
    expect(birakilan).toEqual([el]);
    expect(disarida.classList.contains("rv-in")).toBe(false);
    vi.advanceTimersByTime(1119);
    expect(el.classList.contains("rv")).toBe(true);
    vi.advanceTimersByTime(1);
    expect(el.classList.contains("rv")).toBe(false);
    expect(el.classList.contains("rv-in")).toBe(false);
    expect(el.style.transitionDelay).toBe("");
  });

  it("yukarı kaydırırken (öğe ekranın üstünden girerken) animasyonsuz gösterilir", async () => {
    const v = await taze();
    const yukari = document.createElement("div");
    const asagi = document.createElement("div");
    v.mounted(yukari, { value: 2 });
    v.mounted(asagi, { value: 2 });
    geriCagri([
      { isIntersecting: true, target: yukari, boundingClientRect: { top: -40 } },
      { isIntersecting: true, target: asagi, boundingClientRect: { top: 300 } }
    ]);
    expect(yukari.classList.contains("rv-aninda")).toBe(true);
    expect(yukari.style.transitionDelay).toBe("");
    expect(asagi.classList.contains("rv-aninda")).toBe(false);
    expect(asagi.classList.contains("rv-in")).toBe(true);
  });

  it("'hareketi azalt' tercihinde ya da gözlemci yoksa öğe hiç gizlenmez", async () => {
    const a = document.createElement("div");
    (await taze({ hareketAzalt: true })).mounted(a, { value: 1 });
    expect(a.className).toBe("");
    expect(gozlenen).toEqual([]);
    const b = document.createElement("div");
    (await taze({ gozlemciVar: false })).mounted(b, {});
    expect(b.className).toBe("");
  });

  it("öğe kalkınca izleme bırakılır", async () => {
    const v = await taze();
    const el = document.createElement("div");
    v.mounted(el, {});
    v.unmounted(el);
    expect(birakilan).toEqual([el]);
  });
});

describe("Service worker (sw.js)", () => {
  const kur = () => {
    const dinleyiciler = {};
    const kutu = { add: vi.fn(() => Promise.resolve()) };
    const caches = {
      open: vi.fn(() => Promise.resolve(kutu)),
      keys: vi.fn(() => Promise.resolve(["donanex-v0", "donanex-v1", "baska"])),
      delete: vi.fn(() => Promise.resolve(true)),
      match: vi.fn(() => Promise.resolve("CEVRIMDISI_SAYFASI"))
    };
    const self = {
      addEventListener: (ad, fn) => (dinleyiciler[ad] = fn),
      skipWaiting: vi.fn(),
      clients: { claim: vi.fn(() => Promise.resolve()) }
    };
    const fetch = vi.fn();
    new Function("self", "caches", "fetch", kaynak("../public/sw.js"))(self, caches, fetch);
    return { dinleyiciler, caches, kutu, self, fetch };
  };
  const olay = (ek) => {
    const o = { bekle: null, yanit: null, waitUntil: (p) => (o.bekle = p), respondWith: (p) => (o.yanit = p), ...ek };
    return o;
  };

  it("kurulumda yalnızca çevrimdışı sayfası önbelleğe alınır ve hemen etkinleşir", async () => {
    const { dinleyiciler, kutu, self } = kur();
    const o = olay();
    dinleyiciler.install(o);
    await o.bekle;
    expect(kutu.add).toHaveBeenCalledWith("/cevrimdisi.html");
    expect(self.skipWaiting).toHaveBeenCalled();
  });

  it("etkinleşince eski sürüm önbellekleri silinir, güncel olan kalır", async () => {
    const { dinleyiciler, caches, self } = kur();
    const o = olay();
    dinleyiciler.activate(o);
    await o.bekle;
    expect(caches.delete.mock.calls.map(([ad]) => ad)).toEqual(["donanex-v0", "baska"]);
    expect(self.clients.claim).toHaveBeenCalled();
  });

  it("sayfa gezintisi her zaman ağdan gelir (eski tasarım önbellekten sunulmaz); ağ yoksa çevrimdışı sayfası", async () => {
    const { dinleyiciler, fetch } = kur();
    fetch.mockResolvedValueOnce("GUNCEL_SAYFA");
    const a = olay({ request: { mode: "navigate", url: "/" } });
    dinleyiciler.fetch(a);
    expect(await a.yanit).toBe("GUNCEL_SAYFA");
    fetch.mockRejectedValueOnce(new TypeError("ağ yok"));
    const b = olay({ request: { mode: "navigate", url: "/urunler" } });
    dinleyiciler.fetch(b);
    expect(await b.yanit).toBe("CEVRIMDISI_SAYFASI");
  });

  it("gezinti dışındaki istekler (API, görsel, betik) service worker'a takılmaz", () => {
    const { dinleyiciler, fetch } = kur();
    const o = olay({ request: { mode: "cors", url: "/api/cart" } });
    dinleyiciler.fetch(o);
    expect(o.yanit).toBeNull();
    expect(fetch).not.toHaveBeenCalled();
  });
});
