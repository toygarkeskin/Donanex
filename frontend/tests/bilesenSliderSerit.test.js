// @vitest-environment jsdom
import { describe, it, expect, beforeEach, afterEach, vi } from "vitest";
import { mount } from "@vue/test-utils";
import AnaSlider from "../src/components/AnaSlider.vue";
import YataySerit from "../src/components/YataySerit.vue";

const BAGLANTI = { props: ["to"], template: "<a :data-to='JSON.stringify(to)'><slot /></a>" };
const acilanlar = [];
const tak = (bilesen, secenek) => {
  const w = mount(bilesen, { attachTo: document.body, global: { stubs: { RouterLink: BAGLANTI } }, ...secenek });
  acilanlar.push(w);
  return w;
};

beforeEach(() => {
  vi.spyOn(console, "warn").mockImplementation(() => {});
});
afterEach(() => {
  while (acilanlar.length) acilanlar.pop().unmount();
  vi.useRealTimers();
  delete document.hidden;
  vi.restoreAllMocks();
});

describe("Ana sayfa kaydırıcısı", () => {
  const kategori = (slug, name, productCount, imageUrl = `/${slug}.png`) => ({ slug, name, productCount, imageUrl });
  const slider = (props = {}) => tak(AnaSlider, { props });
  const slaytlar = (w) => w.findAll("[role=group]");
  const aktifIndeks = (w) => slaytlar(w).findIndex((s) => s.attributes("aria-hidden") === "false");
  const dugme = (w, etiket) => w.find(`button[aria-label='${etiket}']`);

  it("afiş yoksa ilk slayt genel tanıtımdır; mağaza ve ürün sayısı varsa yazılır", () => {
    const a = slider({ urunSayisi: 120, magazaSayisi: 7 });
    expect(slaytlar(a)).toHaveLength(1);
    expect(a.text()).toContain("7 mağazadan 120 ürün.");
    expect(a.find("a").attributes("data-to")).toBe(JSON.stringify({ name: "products" }));
    const b = slider();
    expect(b.text()).toContain("üye olmanıza gerek yok");
  });

  it("tek slaytta gezinme düğmeleri çıkmaz", () => {
    const w = slider();
    expect(dugme(w, "Sonraki").exists()).toBe(false);
    expect(dugme(w, "1. slayt").exists()).toBe(false);
  });

  it("kategori slaytları: yalnızca görseli ve ürünü olanlar, ürün sayısına göre, en çok 4 tane", () => {
    const w = slider({
      kategoriler: [
        kategori("mouse", "Mouse", 5),
        kategori("bos", "Boş", 0),
        kategori("gorselsiz", "Görselsiz", 50, null),
        kategori("laptop", "Laptop", 40),
        kategori("klavye", "Klavye", 30),
        kategori("monitor", "Monitör", 20),
        kategori("kablo", "Kablo", 10)
      ]
    });
    const ustler = slaytlar(w).map((s) => s.find("p").text());
    expect(ustler).toEqual(["Donanex", "Laptop", "Klavye", "Monitör", "Kablo"]);
  });

  it("bilinen kategoride özel başlık, bilinmeyende ad ve ürün sayısından üretilmiş metin; düğme kategoriye süzer", () => {
    const w = slider({ kategoriler: [kategori("laptop", "Laptop", 40), kategori("kasa", "Kasa", 3)] });
    expect(w.text()).toContain("Her işe bir dizüstü");
    expect(w.text()).toContain("Kasa seçkisi");
    expect(w.text()).toContain("3 ürün, farklı mağazalardan.");
    const hedefler = w.findAll("a").map((a) => a.attributes("data-to"));
    expect(hedefler).toContain(JSON.stringify({ name: "products", query: { kategori: "kasa" } }));
    expect(w.text()).toContain("Kasa ürünleri");
  });

  it("panelden afiş varsa kategori slaytlarının yerini alır; düğme metni yoksa 'İncele' olur; mobil görsel yalnızca verilince çizilir", () => {
    const w = slider({
      kategoriler: [kategori("laptop", "Laptop", 40)],
      bannerlar: [
        { id: "b1", eyebrow: "Kampanya", title: "Yaz indirimi", subtitle: "Seçili ürünlerde", imageUrl: "/b1.jpg", imageMobileUrl: "/b1m.jpg", imageAlt: "Yaz", targetPath: "/urunler?indirim=1", ctaLabel: "Fırsatları gör" },
        { id: "b2", title: "Yeni mağazalar", imageUrl: "/b2.jpg", imageAlt: "Mağaza", targetPath: "/magazalar", ctaLabel: "" }
      ]
    });
    expect(slaytlar(w)).toHaveLength(2);
    expect(w.text()).not.toContain("Her işe bir dizüstü");
    expect(w.text()).not.toContain("Birden çok mağaza, tek sepet");
    expect(w.text()).toContain("Fırsatları gör");
    expect(w.text()).toContain("İncele");
    expect(slaytlar(w)[0].findAll("img")).toHaveLength(2);
    expect(slaytlar(w)[1].findAll("img")).toHaveLength(1);
    expect(slaytlar(w)[0].find("img").attributes("alt")).toBe("Yaz");
  });

  it("önceki/sonraki ve noktalar slayt değiştirir; baştan geri sona, sondan ileri başa döner", async () => {
    const w = slider({ kategoriler: [kategori("laptop", "Laptop", 40), kategori("klavye", "Klavye", 30)] });
    expect(aktifIndeks(w)).toBe(0);
    await dugme(w, "Önceki").trigger("click");
    expect(aktifIndeks(w)).toBe(2);
    await dugme(w, "Sonraki").trigger("click");
    expect(aktifIndeks(w)).toBe(0);
    await dugme(w, "2. slayt").trigger("click");
    expect(aktifIndeks(w)).toBe(1);
    expect(dugme(w, "2. slayt").attributes("aria-current")).toBe("true");
    expect(dugme(w, "1. slayt").attributes("aria-current")).toBe("false");
  });

  it("görünmeyen slaytların bağlantısı klavyeyle odaklanamaz", async () => {
    const w = slider({ kategoriler: [kategori("laptop", "Laptop", 40)] });
    const baglantilar = w.findAll("a");
    expect(baglantilar[0].attributes("tabindex")).toBe("0");
    expect(baglantilar[1].attributes("tabindex")).toBe("-1");
    await dugme(w, "Sonraki").trigger("click");
    expect(baglantilar[0].attributes("tabindex")).toBe("-1");
    expect(baglantilar[1].attributes("tabindex")).toBe("0");
  });

  it("6 saniyede bir kendiliğinden ilerler; fare üstündeyken ya da odak içindeyken durur", async () => {
    vi.useFakeTimers({ toFake: ["setInterval", "clearInterval"] });
    const w = slider({ kategoriler: [kategori("laptop", "Laptop", 40), kategori("klavye", "Klavye", 30)] });
    vi.advanceTimersByTime(5900);
    await w.vm.$nextTick();
    expect(aktifIndeks(w)).toBe(0);
    vi.advanceTimersByTime(100);
    await w.vm.$nextTick();
    expect(aktifIndeks(w)).toBe(1);
    await w.find("section").trigger("mouseenter");
    vi.advanceTimersByTime(12000);
    await w.vm.$nextTick();
    expect(aktifIndeks(w)).toBe(1);
    await w.find("section").trigger("mouseleave");
    vi.advanceTimersByTime(6000);
    await w.vm.$nextTick();
    expect(aktifIndeks(w)).toBe(2);
    await w.find("section").trigger("focusin");
    vi.advanceTimersByTime(6000);
    await w.vm.$nextTick();
    expect(aktifIndeks(w)).toBe(2);
  });

  it("sekme arka plandayken ilerlemez; bileşen kalkınca zamanlayıcı durur", async () => {
    vi.useFakeTimers({ toFake: ["setInterval", "clearInterval"] });
    const w = slider({ kategoriler: [kategori("laptop", "Laptop", 40)] });
    Object.defineProperty(document, "hidden", { value: true, configurable: true });
    vi.advanceTimersByTime(6000);
    await w.vm.$nextTick();
    expect(aktifIndeks(w)).toBe(0);
    expect(vi.getTimerCount()).toBe(1);
    acilanlar.pop().unmount();
    expect(vi.getTimerCount()).toBe(0);
  });

  it("dokunarak 40 pikselden fazla kaydırınca slayt değişir; az kaydırma ve fare sürükleme değiştirmez", async () => {
    const w = slider({ kategoriler: [kategori("laptop", "Laptop", 40), kategori("klavye", "Klavye", 30)] });
    const bolum = w.find("section");
    await bolum.trigger("pointerdown", { pointerType: "touch", clientX: 200 });
    await bolum.trigger("pointerup", { clientX: 170 });
    expect(aktifIndeks(w)).toBe(0);
    await bolum.trigger("pointerdown", { pointerType: "touch", clientX: 200 });
    await bolum.trigger("pointerup", { clientX: 100 });
    expect(aktifIndeks(w)).toBe(1);
    await bolum.trigger("pointerdown", { pointerType: "touch", clientX: 100 });
    await bolum.trigger("pointerup", { clientX: 200 });
    expect(aktifIndeks(w)).toBe(0);
    await bolum.trigger("pointerdown", { pointerType: "mouse", clientX: 200 });
    await bolum.trigger("pointerup", { clientX: 50 });
    expect(aktifIndeks(w)).toBe(0);
  });

  it("işletim sistemi 'hareketi azalt' istiyorsa kendiliğinden ilerlemez", async () => {
    vi.resetModules();
    const eski = window.matchMedia;
    window.matchMedia = vi.fn((sorgu) => ({ matches: sorgu.includes("reduce"), media: sorgu }));
    try {
      const Taze = (await import("../src/components/AnaSlider.vue")).default;
      vi.useFakeTimers({ toFake: ["setInterval", "clearInterval"] });
      const { mount: tazeMount } = await import("@vue/test-utils");
      const w = tazeMount(Taze, {
        props: { kategoriler: [kategori("laptop", "Laptop", 40)] },
        global: { stubs: { RouterLink: BAGLANTI } }
      });
      expect(vi.getTimerCount()).toBe(0);
      w.unmount();
    } finally {
      window.matchMedia = eski;
    }
  });
});

describe("Yatay şerit", () => {
  const serit = (props = {}) =>
    tak(YataySerit, { props: { etiket: "Markalar", ...props }, slots: { default: "<span>A</span><span>B</span>" } });
  const olc = async (w, { scrollLeft = 0, clientWidth = 300, scrollWidth = 1000 } = {}) => {
    const el = w.find(".snap-x").element;
    Object.defineProperty(el, "scrollLeft", { value: scrollLeft, configurable: true });
    Object.defineProperty(el, "clientWidth", { value: clientWidth, configurable: true });
    Object.defineProperty(el, "scrollWidth", { value: scrollWidth, configurable: true });
    await w.find(".snap-x").trigger("scroll");
    return el;
  };
  const dugme = (w, yon) => w.find(`button[aria-label='Markalar: ${yon} kaydır']`);

  it("taşma yoksa ok düğmesi ve kenar solması çıkmaz", async () => {
    const w = serit({ baslik: "Markalar" });
    await olc(w, { clientWidth: 1000, scrollWidth: 1000 });
    expect(w.find("h2").text()).toBe("Markalar");
    expect(w.findAll("button")).toHaveLength(0);
    expect(w.findAll("[aria-hidden=true]")).toHaveLength(0);
  });

  it("başta: sağ ok etkin, sol ok kapalı; sağ kenarda solma var", async () => {
    const w = serit({ baslik: "Markalar" });
    await olc(w);
    expect(dugme(w, "sola").attributes("disabled")).toBeDefined();
    expect(dugme(w, "sağa").attributes("disabled")).toBeUndefined();
    expect(w.find(".bg-gradient-to-l").exists()).toBe(true);
    expect(w.find(".bg-gradient-to-r").exists()).toBe(false);
  });

  it("sonda: sağ ok kapalı, sol ok etkin (2 piksellik yuvarlama payı ile)", async () => {
    const w = serit({ baslik: "Markalar" });
    await olc(w, { scrollLeft: 699 });
    expect(dugme(w, "sağa").attributes("disabled")).toBeDefined();
    expect(dugme(w, "sola").attributes("disabled")).toBeUndefined();
  });

  it("ok, görünen genişliğin %80'i kadar kaydırır", async () => {
    const w = serit({ baslik: "Markalar" });
    const el = await olc(w, { scrollLeft: 300 });
    el.scrollBy = vi.fn();
    await dugme(w, "sağa").trigger("click");
    expect(el.scrollBy).toHaveBeenCalledWith({ left: 240, behavior: "smooth" });
    await dugme(w, "sola").trigger("click");
    expect(el.scrollBy).toHaveBeenLastCalledWith({ left: -240, behavior: "smooth" });
  });

  it("başlıksız şeritte oklar şeridin kenarında, yalnızca o yönde taşma varken çıkar", async () => {
    const w = serit();
    expect(w.find("h2").exists()).toBe(false);
    await olc(w);
    expect(dugme(w, "sağa").exists()).toBe(true);
    expect(dugme(w, "sola").exists()).toBe(false);
  });

  it("pencere boyutu değişince yeniden ölçer; bileşen kalkınca dinleyici kaldırılır", async () => {
    const w = serit({ baslik: "Markalar" });
    const el = await olc(w, { clientWidth: 1000, scrollWidth: 1000 });
    expect(w.findAll("button")).toHaveLength(0);
    Object.defineProperty(el, "clientWidth", { value: 300, configurable: true });
    window.dispatchEvent(new Event("resize"));
    await w.vm.$nextTick();
    expect(w.findAll("button")).toHaveLength(2);
    const kaldir = vi.spyOn(window, "removeEventListener");
    acilanlar.pop().unmount();
    expect(kaldir).toHaveBeenCalledWith("resize", expect.any(Function));
  });
});
