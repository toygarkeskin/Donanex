// @vitest-environment jsdom
import { describe, it, expect, beforeEach, afterEach, vi } from "vitest";
import { flushPromises } from "@vue/test-utils";

vi.mock("../src/lib/api", async (orijinal) => {
  const gercek = await orijinal();
  const cagri = vi.fn();
  const api = Object.assign(cagri, { get: vi.fn(), post: vi.fn(), put: vi.fn(), patch: vi.fn(), delete: vi.fn() });
  return { ...gercek, api, refreshAccessToken: vi.fn(() => Promise.resolve(null)), oturumIziVar: () => false, setAccessToken: vi.fn() };
});

import { api } from "../src/lib/api";
import { useToastStore } from "../src/stores/toast.js";
import { susDurdu, yilbasiAyari, yilbasiYukle } from "../src/lib/yilbasi";
import ShopLayout from "../src/layouts/ShopLayout.vue";
import YilbasiSusu from "../src/components/YilbasiSusu.vue";
import NewYearView from "../src/views/admin/NewYearView.vue";
import { ac, yanitla, temizle } from "./destek.js";

const YONETICI = { fullName: "Y", email: "y@x.test", roles: ["SYSTEM_ADMIN"], isSystemAdmin: true, stores: [] };
const toasts = () => useToastStore().items.map((i) => i.message);
const kalem = { clearRect: vi.fn(), beginPath: vi.fn(), arc: vi.fn(), fill: vi.fn(), stroke: vi.fn() };

beforeEach(() => {
  vi.clearAllMocks();
  vi.spyOn(console, "warn").mockImplementation(() => {});
  vi.spyOn(HTMLCanvasElement.prototype, "getContext").mockReturnValue(kalem);
  yilbasiAyari.value = null;
  susDurdu.value = false;
});
afterEach(() => {
  temizle();
  vi.useRealTimers();
  vi.unstubAllGlobals();
  vi.restoreAllMocks();
});

describe("Yılbaşı görünümü: vitrin", () => {
  const vitrin = (data) => {
    yanitla(api, {
      "/categories": { items: [] }, "/cart": { items: [], itemCount: 0, packages: [] }, "/me/favorites": { items: [] },
      "/site-settings/newyear": data instanceof Error ? data : { data }, "/site-settings": { data: null }
    });
    return ac(ShopLayout, { stubs: { RouterView: true } });
  };

  it("kapalıyken vitrinde hiçbir iz yoktur", async () => {
    const { w } = await vitrin(null);
    expect(w.classes()).not.toContain("yilbasi");
    expect(w.html()).not.toContain("yilbasi");
    expect(w.find("canvas").exists()).toBe(false);
  });

  it("açıkken mesaj, renk sınıfı, ışıklar, şapka ve kar gelir; süsler ekran okuyucudan gizlidir", async () => {
    const { w } = await vitrin({ message: "Mutlu yıllar!", snow: true, endsOn: null });
    expect(w.classes()).toContain("yilbasi");
    expect(w.text()).toContain("Mutlu yıllar!");
    for (const s of [".yilbasi-isiklar", ".yilbasi-sapka", "canvas"]) expect(w.find(s).attributes("aria-hidden")).toBe("true");
  });

  it("panelden kapatılınca açık sayfa bir dakika içinde eski hâline döner; bağlantı hatası görünümü değiştirmez", async () => {
    vi.useFakeTimers({ toFake: ["setInterval", "clearInterval"] });
    const { w } = await vitrin({ message: "Mutlu yıllar!", snow: true });
    api.get.mockRejectedValue(new Error("kesinti"));
    vi.advanceTimersByTime(60000);
    await flushPromises();
    expect(w.classes()).toContain("yilbasi");
    api.get.mockResolvedValue({ data: null });
    vi.advanceTimersByTime(60000);
    await flushPromises();
    expect(w.html()).not.toContain("yilbasi");
  });

  it("bozuk yanıt görünümü açmaz", async () => {
    api.get.mockResolvedValueOnce({ data: { message: 42 } });
    await yilbasiYukle();
    expect(yilbasiAyari.value).toBeNull();
  });
});

describe("Yılbaşı görünümü: kar", () => {
  const sus = (props = {}) => ac(YilbasiSusu, { props: { mesaj: "Mutlu yıllar", ...props } });

  it("'Kar yağsın' kapalıysa kar çizilmez, mesaj kalır", async () => {
    const { w } = await sus({ kar: false });
    expect(w.find("canvas").exists()).toBe(false);
    expect(w.text()).toContain("Mutlu yıllar");
  });

  it("'hareketi azalt' seçiliyse kar ve durdurma düğmesi yoktur", async () => {
    vi.stubGlobal("matchMedia", () => ({ matches: true }));
    const { w } = await sus();
    expect(w.find("canvas").exists()).toBe(false);
    expect(w.find("button").exists()).toBe(false);
  });

  it("ziyaretçi süsleri durdurup yeniden oynatabilir", async () => {
    const { w } = await sus();
    expect(w.find("canvas").exists()).toBe(true);
    await w.find("button").trigger("click");
    expect(w.find("canvas").exists()).toBe(false);
    expect(w.attributes("data-sus-durdu")).toBe("true");
    await w.find("button").trigger("click");
    expect(w.find("canvas").exists()).toBe(true);
  });

  it("çizim sürer; bileşen kalkınca ve sekme gizlenince durur", async () => {
    const kareler = [];
    vi.stubGlobal("requestAnimationFrame", (f) => kareler.push(f));
    const iptal = vi.fn();
    vi.stubGlobal("cancelAnimationFrame", iptal);
    await sus();
    kareler.at(-1)(performance.now() + 16);
    expect(kalem.arc).toHaveBeenCalled();
    expect(kareler.length).toBe(2);
    const gizli = vi.spyOn(document, "hidden", "get").mockReturnValue(true);
    document.dispatchEvent(new Event("visibilitychange"));
    expect(iptal).toHaveBeenLastCalledWith(2);
    expect(kareler.length).toBe(2);
    gizli.mockReturnValue(false);
    document.dispatchEvent(new Event("visibilitychange"));
    expect(kareler.length).toBe(3);
    temizle();
    expect(iptal).toHaveBeenLastCalledWith(3);
  });
});

describe("Yönetici: yılbaşı görünümü", () => {
  const YOL = "/admin/site-settings/newyear";
  const ekran = ({ version = 0, status = "draft", data = { message: "İyi seneler", snow: false, endsOn: null }, revisions = [] } = {}) => {
    yanitla(api, { [YOL]: { setting: { version, status, data: version ? data : null }, revisions }, "/site-settings/newyear": { data: null } });
    api.put.mockResolvedValue({});
    return ac(NewYearView, { kullanici: YONETICI });
  };
  const gonder = async (w) => { await w.find("form").trigger("submit"); await flushPromises(); };

  it("kayıt yokken kapalı ve varsayılan mesajla gelir; açınca yayınlanır, tarih boşsa süresizdir", async () => {
    const { w } = await ekran();
    expect(w.text()).toContain("Şu an: Kapalı");
    expect(w.find("#yb-acik").element.checked).toBe(false);
    await w.find("#yb-acik").setValue(true);
    await gonder(w);
    expect(api.put).toHaveBeenCalledWith(YOL, {
      version: undefined, status: "published", data: { message: "Mutlu yıllar! Yeni yılınız kutlu olsun.", snow: true, endsOn: null }
    });
    expect(toasts()).toContain("Yılbaşı görünümü AÇIK.");
  });

  it("açık kayıt kapatılabilir: sürümle birlikte taslak gider ve vitrin durumu yenilenir", async () => {
    const { w } = await ekran({ version: 3, status: "published" });
    expect(w.text()).toContain("AÇIK (siz kapatana kadar)");
    expect(w.find("#yb-kar").element.checked).toBe(false);
    await w.find("#yb-acik").setValue(false);
    await gonder(w);
    expect(api.put.mock.calls[0][1]).toMatchObject({ version: 3, status: "draft" });
    expect(toasts()).toContain("Yılbaşı görünümü kapalı.");
    expect(api.get).toHaveBeenCalledWith("/site-settings/newyear");
  });

  it("bitiş tarihi durumda görünür; Türkiye saatiyle süresi dolmuş kayıt kapalı ve tarihsiz gelir", async () => {
    vi.useFakeTimers({ toFake: ["Date"], now: new Date("2027-01-07T20:59:00Z") });
    const veri = { version: 1, status: "published", data: { message: "M", snow: true, endsOn: "2027-01-07" } };
    const a = await ekran(veri);
    expect(a.w.text()).toContain("AÇIK (07.01.2027 gününün sonuna kadar)");
    temizle();
    vi.setSystemTime(new Date("2027-01-07T21:00:00Z"));
    const b = await ekran(veri);
    expect(b.w.text()).toContain("Süresi doldu (07.01.2027)");
    expect(b.w.find("#yb-acik").element.checked).toBe(false);
    expect(b.w.find("#yb-bitis").element.value).toBe("");
  });

  it("başkası değiştirdiyse güncel durum yüklenir; başka hatada yazılanlar korunur", async () => {
    const { w } = await ekran({ version: 1 });
    await w.find("#yb-mesaj").setValue("Yazdığım");
    api.put.mockRejectedValueOnce(Object.assign(new Error("Bitiş tarihi geçmişte olamaz."), { status: 400 }));
    await gonder(w);
    expect(toasts()).toContain("Bitiş tarihi geçmişte olamaz.");
    expect(w.find("#yb-mesaj").element.value).toBe("Yazdığım");
    api.put.mockRejectedValueOnce(Object.assign(new Error("Değiştirildi."), { status: 409 }));
    await gonder(w);
    expect(w.find("#yb-mesaj").element.value).toBe("İyi seneler");
  });
});
