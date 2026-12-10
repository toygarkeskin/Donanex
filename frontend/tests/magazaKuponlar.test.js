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
import CouponsView from "../src/views/store/CouponsView.vue";
import { ac, yanitla, para } from "./destek.js";

const KULLANICI = {
  fullName: "Sahip", email: "s@donanex.test", roles: ["STORE_OWNER"], isSystemAdmin: false,
  stores: [{ id: "m1", slug: "teknoloji-evi", name: "Teknoloji Evi" }]
};
const GUN = 86400000;
const iso = (gun) => new Date(Date.now() + gun * GUN).toISOString();
const kupon = (ek) => ({
  id: "c1", code: "YAZ10", kind: "percent", value: 10, active: true, startsAt: iso(-5), endsAt: null,
  usageLimit: null, used: 0, perUserLimit: 1, minSubtotal: null, maxDiscount: null, totalDiscount: para(0), ...ek
});
const liste = (...items) => ({ items, total: items.length, page: 1, pages: 1 });
const toasts = () => useToastStore().items.map((i) => i.message);

async function ekran(items) {
  yanitla(api, { "/stores/m1/coupons": liste(...items) });
  return ac(CouponsView, { params: { storeSlug: "teknoloji-evi" }, kullanici: KULLANICI });
}
const dugme = (w, ad) => w.findAll("button").find((b) => b.text() === ad);

beforeEach(() => {
  vi.clearAllMocks();
  vi.spyOn(console, "warn").mockImplementation(() => {});
  window.scrollTo = () => {};
});
afterEach(() => vi.restoreAllMocks());

describe("CouponsView: liste", () => {
  it("kupon yoksa boş durum çizilir", async () => {
    const { w } = await ekran([]);
    expect(w.text()).toContain("Henüz kupon yok");
  });

  it.each([
    ["geçerli kupon", {}, "Geçerli"],
    ["kapalı kupon (öncelik en yüksek)", { active: false, endsAt: iso(-1), used: 99, usageLimit: 1 }, "Kapalı"],
    ["süresi dolmuş kupon", { endsAt: iso(-1) }, "Süresi doldu"],
    ["henüz başlamamış kupon", { startsAt: iso(3) }, "Başlamadı"],
    ["kullanım hakkı dolmuş kupon", { usageLimit: 5, used: 5 }, "Hakkı doldu"],
    ["hakkı dolmamış kupon", { usageLimit: 5, used: 4 }, "Geçerli"]
  ])("%s", async (_ad, ek, durum) => {
    const { w } = await ekran([kupon(ek)]);
    expect(w.text()).toContain(durum);
  });

  it("yüzdeli kuponda üst sınır, sabit kuponda tutar yazılır", async () => {
    const { w } = await ekran([
      kupon({ id: "a", code: "YUZDE", kind: "percent", value: 15, maxDiscount: para(50000) }),
      kupon({ id: "b", code: "SABIT", kind: "fixed", value: 7500, minSubtotal: para(30000) })
    ]);
    const metin = w.text();
    expect(metin).toContain("%15 (en fazla");
    expect(metin).toContain("500,00");
    expect(metin).toContain("75,00");
    expect(metin).toContain("en az");
  });

  it("kullanım sayacı sınır varsa 'kullanılan / sınır' biçimindedir", async () => {
    const { w } = await ekran([kupon({ used: 3, usageLimit: 10 })]);
    expect(w.text()).toContain("3 / 10 kullanım");
  });
});

describe("CouponsView: açma ve kapama", () => {
  it("açık kupon 'Kapat' düğmesiyle kapatılır: active tersine çevrilip PATCH gider, liste yenilenir", async () => {
    const { w } = await ekran([kupon({ active: true })]);
    api.patch.mockResolvedValue({ message: "Kupon kapatıldı." });
    const onceki = api.get.mock.calls.length;
    await dugme(w, "Kapat").trigger("click");
    await flushPromises();
    expect(api.patch).toHaveBeenCalledWith("/stores/m1/coupons/c1", { active: false });
    expect(toasts()).toContain("Kupon kapatıldı.");
    expect(api.get.mock.calls.length).toBe(onceki + 1);
  });

  it("kapalı kupon 'Aç' düğmesiyle açılır", async () => {
    const { w } = await ekran([kupon({ active: false })]);
    api.patch.mockResolvedValue({ message: "Açıldı." });
    await dugme(w, "Aç").trigger("click");
    await flushPromises();
    expect(api.patch).toHaveBeenCalledWith("/stores/m1/coupons/c1", { active: true });
  });

  it("çalışan açmaya çalışınca sunucu reddederse hata bildirimi çıkar", async () => {
    const { w } = await ekran([kupon({ active: false })]);
    api.patch.mockRejectedValue(new Error("Bu işlem için yetkiniz yok."));
    await dugme(w, "Aç").trigger("click");
    await flushPromises();
    expect(toasts()).toContain("Bu işlem için yetkiniz yok.");
  });
});

describe("CouponsView: kupon oluşturma", () => {
  async function formAc(items = []) {
    const o = await ekran(items);
    await dugme(o.w, "Kupon oluştur").trigger("click");
    return o;
  }

  it("düğme formu açar ve kapatır", async () => {
    const { w } = await formAc();
    expect(w.find("form").exists()).toBe(true);
    await dugme(w, "Vazgeç").trigger("click");
    expect(w.find("form").exists()).toBe(false);
  });

  it("yüzdeli kuponda yüzde alanı çıkar, tutar alanı çıkmaz; sabit türde tersi", async () => {
    const { w } = await formAc();
    expect(w.find("#yuzde").exists()).toBe(true);
    expect(w.find("#tutar").exists()).toBe(false);
    expect(w.find("#enFazla").exists()).toBe(true);
    await w.find("#tur").setValue("fixed");
    expect(w.find("#yuzde").exists()).toBe(false);
    expect(w.find("#tutar").exists()).toBe(true);
    expect(w.find("#enFazla").exists()).toBe(false);
    expect(w.find("#enAz").attributes("required")).toBeDefined();
  });

  it("yüzdeli kupon: yalnızca yüzdeli alanlar gönderilir, boş alanlar atlanır, yüzde sayıya çevrilir", async () => {
    const { w } = await formAc();
    api.post.mockResolvedValue({ code: "KIS10" });
    await w.find("#kod").setValue("KIS10");
    await w.find("#yuzde").setValue("15");
    await w.find("form").trigger("submit");
    await flushPromises();
    const [yol, govde] = api.post.mock.calls[0];
    expect(yol).toBe("/stores/m1/coupons");
    expect(govde).toMatchObject({ code: "KIS10", kind: "percent", percent: 15, perUserLimit: 1 });
    expect(govde.amount).toBeUndefined();
    expect(govde.minSubtotal).toBeUndefined();
    expect(govde.endsAt).toBeUndefined();
    expect(govde.usageLimit).toBeUndefined();
  });

  it("sabit kupon: tutar ve en az sepet gider, yüzde ve üst sınır gitmez", async () => {
    const { w } = await formAc();
    api.post.mockResolvedValue({ code: "SABIT50" });
    await w.find("#tur").setValue("fixed");
    await w.find("#kod").setValue("SABIT50");
    await w.find("#tutar").setValue("50.00");
    await w.find("#enAz").setValue("300");
    await w.find("form").trigger("submit");
    await flushPromises();
    const govde = api.post.mock.calls[0][1];
    expect(govde).toMatchObject({ kind: "fixed", amount: "50.00", minSubtotal: "300" });
    expect(govde.percent).toBeUndefined();
    expect(govde.maxDiscount).toBeUndefined();
  });

  it("bitiş günü gün sonuna kadar geçerlidir (23:59:59)", async () => {
    const { w } = await formAc();
    api.post.mockResolvedValue({ code: "X" });
    await w.find("#kod").setValue("BITIS");
    await w.find("#bitis").setValue("2027-03-15");
    await w.find("form").trigger("submit");
    await flushPromises();
    expect(api.post.mock.calls[0][1].endsAt).toBe(new Date("2027-03-15T23:59:59").toISOString());
  });

  it("başarıdan sonra bildirim çıkar, form kapanıp temizlenir ve liste yenilenir", async () => {
    const { w } = await formAc();
    api.post.mockResolvedValue({ code: "KIS10" });
    const onceki = api.get.mock.calls.length;
    await w.find("#kod").setValue("KIS10");
    await w.find("form").trigger("submit");
    await flushPromises();
    expect(toasts()).toContain("KIS10 kuponu oluşturuldu.");
    expect(w.find("form").exists()).toBe(false);
    expect(api.get.mock.calls.length).toBe(onceki + 1);
    await dugme(w, "Kupon oluştur").trigger("click");
    expect(w.find("#kod").element.value).toBe("");
  });

  it("sunucu reddederse mesaj formda görünür, form açık ve değerler korunur", async () => {
    const { w } = await formAc();
    api.post.mockRejectedValue(new Error("Bu kupon kodu zaten var."));
    await w.find("#kod").setValue("VAR");
    await w.find("form").trigger("submit");
    await flushPromises();
    expect(w.text()).toContain("Bu kupon kodu zaten var.");
    expect(w.find("form").exists()).toBe(true);
    expect(w.find("#kod").element.value).toBe("VAR");
    expect(w.find("button[type=submit]").attributes("disabled")).toBeUndefined();
  });
});

describe("CouponsView: çift tıklama", () => {
  it("'Kapat'a art arda iki kez basılınca tek PATCH gider (kupon eski haline dönmez); sürerken düğme kapalı", async () => {
    const { w } = await ekran([kupon({ active: true })]);
    let bitir;
    api.patch.mockImplementation(() => new Promise((r) => { bitir = () => r({ message: "Kupon kapatıldı." }); }));
    const d = dugme(w, "Kapat");
    // İki tıklama Vue düğmeyi kapatmadan önce, aynı senkron adımda: işlevin kendi koruması sınanır.
    d.element.click();
    d.element.click();
    await flushPromises();
    expect(api.patch).toHaveBeenCalledTimes(1);
    expect(dugme(w, "Kapat").element.disabled).toBe(true);
    bitir();
    await flushPromises();
    expect(dugme(w, "Kapat").element.disabled).toBe(false);
  });
});
