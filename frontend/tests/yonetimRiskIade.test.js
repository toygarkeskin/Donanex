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
import ProviderRefundsView from "../src/views/admin/ProviderRefundsView.vue";
import RiskView from "../src/views/admin/RiskView.vue";
import { ac, yanitla, hata, temizle } from "./destek.js";

const ADMIN = { fullName: "Yönetici", email: "a@donanex.test", roles: ["ADMIN"], isSystemAdmin: true, stores: [] };
const toasts = () => useToastStore().items.map((i) => i.message);
const dugme = (w, ad) => w.findAll("button").find((b) => b.text() === ad);

beforeEach(() => {
  vi.clearAllMocks();
  vi.spyOn(console, "warn").mockImplementation(() => {});
  window.scrollTo = () => {};
});
afterEach(() => {
  temizle();
  vi.restoreAllMocks();
});

/* ---------------------------------------------------- sağlayıcı iadeleri */

const IADE = (ek) => ({
  refundId: "r1", orderNumber: "DX-1", status: "failed", kind: "return", storeName: "Teknoloji Evi",
  amountCents: 150000, doneCents: 50000, attempts: 3, updatedAt: "2026-11-01T10:00:00Z", lastError: null, note: null, ...ek
});
function iadeler(items = [IADE()]) {
  yanitla(api, { "/admin/provider-refunds": { items } });
  return ac(ProviderRefundsView, { kullanici: ADMIN });
}

describe("Sağlayıcı iadeleri", () => {
  it("tutar, iletilen tutar, deneme sayısı, tür ve son hata gösterilir", async () => {
    const { w } = await iadeler([IADE({ lastError: "iyzico zaman aşımı" })]);
    const m = w.text();
    for (const p of ["DX-1", "Başarısız", "Ürün iadesi", "Teknoloji Evi", "1.500,00", "500,00", "3 deneme", "iyzico zaman aşımı"]) expect(m).toContain(p);
  });

  it("fazla ödemenin iadesi mağazasız gösterilir", async () => {
    const m = (await iadeler([IADE({ kind: "surplus", storeName: null })])).w.text();
    expect(m).toContain("Fazla ödeme");
    expect(m).not.toContain("null");
  });

  it("kayıt yoksa boş durum çıkar; yükleme hatası uyarı olur", async () => {
    expect((await iadeler([])).w.text()).toContain("Kayıt yok");
    yanitla(api, { "/admin/provider-refunds": hata("Sağlayıcıya ulaşılamadı") });
    const { w } = await ac(ProviderRefundsView, { kullanici: ADMIN });
    expect(w.text()).toContain("Sağlayıcıya ulaşılamadı");
  });

  it.each([
    ["failed", true, true],
    ["needs_review", false, true],
    ["processing", false, false],
    ["pending", false, false],
    ["succeeded", false, false]
  ])("%s durumunda 'Yeniden dene'=%s, 'Tamamlandı işaretle'=%s", async (durum, dene, tamam) => {
    const { w } = await iadeler([IADE({ status: durum })]);
    expect(!!dugme(w, "Yeniden dene")).toBe(dene);
    expect(!!dugme(w, "Tamamlandı işaretle")).toBe(tamam);
  });

  it("yeniden dene doğru iade kimliğine gider ve listeyi yeniler", async () => {
    const { w } = await iadeler();
    api.post.mockResolvedValue({ message: "Yeniden deneme sıraya alındı." });
    const onceki = api.get.mock.calls.length;
    await dugme(w, "Yeniden dene").trigger("click");
    await flushPromises();
    expect(api.post).toHaveBeenCalledWith("/admin/provider-refunds/r1/retry", {});
    expect(toasts()).toContain("Yeniden deneme sıraya alındı.");
    expect(api.get.mock.calls.length).toBe(onceki + 1);
  });

  it("tamamlandı işaretlenirken yazılan not iade bazında gider; yazılmayan boş metin olur", async () => {
    const { w } = await iadeler([IADE({ refundId: "r1" }), IADE({ refundId: "r2", orderNumber: "DX-2", status: "needs_review" })]);
    api.post.mockResolvedValue({ message: "Tamamlandı." });
    await w.find("input[aria-label='DX-2 için not']").setValue("Panelde iade görüldü");
    const dugmeler = w.findAll("button").filter((b) => b.text() === "Tamamlandı işaretle");
    await dugmeler[1].trigger("click");
    await flushPromises();
    expect(api.post).toHaveBeenLastCalledWith("/admin/provider-refunds/r2/resolve", { note: "Panelde iade görüldü" });
    await dugmeler[0].trigger("click");
    await flushPromises();
    expect(api.post).toHaveBeenLastCalledWith("/admin/provider-refunds/r1/resolve", { note: "" });
  });

  it("sunucu reddederse hata bildirimi çıkar", async () => {
    const { w } = await iadeler();
    api.post.mockRejectedValue(new Error("Not zorunlu."));
    await dugme(w, "Tamamlandı işaretle").trigger("click");
    await flushPromises();
    expect(toasts()).toContain("Not zorunlu.");
  });

  it("durum süzgeci sunucu sorgusuna yazılır", async () => {
    const { w } = await iadeler();
    await w.find("select").setValue("failed");
    await flushPromises();
    expect(api.get.mock.calls.at(-1)[0]).toBe("/admin/provider-refunds?status=failed");
  });
});

/* ------------------------------------------------------------------ risk */

const SIPARIS = (ek) => ({
  orderId: "s1", orderNumber: "DX-9", level: "high", score: 80, totalCents: 4500000, placedAt: "2026-11-02T10:00:00Z",
  contactFullName: "Ali Veli", isGuest: true, status: "paid", review: null,
  reasons: [{ code: "a", label: "Yüksek tutar", weight: 50 }, { code: "b", label: "Eski müşteri", weight: -10 }], ...ek
});
function risk(items = [SIPARIS()]) {
  yanitla(api, { "/admin/risk": { items, scanned: 120, counts: { high: 4, medium: 9, unreviewed: 11 } } });
  return ac(RiskView, { kullanici: ADMIN });
}

describe("Risk incelemesi", () => {
  it("puan, nedenler (+/- ağırlıkla), üyelik ve sayaçlar gösterilir", async () => {
    const { w } = await risk();
    const m = w.text();
    for (const p of ["DX-9", "Yüksek · 80", "+50", "-10", "üyeliksiz", "45.000,00", "120 sipariş tarandı", "yüksek 4", "orta 9", "incelenmemiş 11"]) expect(m).toContain(p);
  });

  it("varsayılan süzgeç: incelenmemiş; sunucuya reviewed=false gider", async () => {
    await risk();
    expect(api.get.mock.calls[0][0]).toContain("reviewed=false");
  });

  it("incelenmiş siparişte karar rozeti ve not görünür", async () => {
    const { w } = await risk([SIPARIS({ review: { decision: "suspicious", reviewerName: "Ayşe", note: "Kart uyuşmuyor" } })]);
    expect(w.text()).toContain("Şüpheli · Ayşe");
    expect(w.text()).toContain("Not: Kart uyuşmuyor");
  });

  it("boş liste boş durum çizer", async () => {
    expect((await risk([])).w.text()).toContain("İncelenecek sipariş yok");
  });

  it("karar paneli açılır; vazgeçilince kapanır", async () => {
    const { w } = await risk();
    expect(w.find("textarea").exists()).toBe(false);
    await w.findAll("button").find((b) => b.text() !== "Meşru" && b.classes().includes("mt-3")).trigger("click");
    expect(w.find("textarea").exists()).toBe(true);
    await dugme(w, "Vazgeç").trigger("click");
    expect(w.find("textarea").exists()).toBe(false);
  });

  it("'Şüpheli' kararı notla gider, panel kapanır, liste yenilenir; 'Meşru' notsuz undefined gönderir", async () => {
    const { w } = await risk();
    const ac_ = () => w.findAll("button").find((b) => b.classes().includes("mt-3"));
    api.post.mockResolvedValue({ message: "İnceleme kaydedildi." });
    await ac_().trigger("click");
    await w.find("textarea").setValue("Kart sahibi farklı");
    const onceki = api.get.mock.calls.length;
    await dugme(w, "Şüpheli").trigger("click");
    await flushPromises();
    expect(api.post).toHaveBeenLastCalledWith("/admin/orders/DX-9/risk-review", { decision: "suspicious", note: "Kart sahibi farklı" });
    expect(toasts()).toContain("İnceleme kaydedildi.");
    expect(api.get.mock.calls.length).toBe(onceki + 1);
    expect(w.find("textarea").exists()).toBe(false);

    await ac_().trigger("click");
    await dugme(w, "Meşru").trigger("click");
    await flushPromises();
    expect(api.post).toHaveBeenLastCalledWith("/admin/orders/DX-9/risk-review", { decision: "legit", note: undefined });
  });

  it("sunucu notsuz şüpheli işaretlemeyi reddederse hata bildirimi çıkar, panel açık kalır", async () => {
    const { w } = await risk();
    api.post.mockRejectedValue(new Error("Şüpheli işaretlemede not zorunlu."));
    await w.findAll("button").find((b) => b.classes().includes("mt-3")).trigger("click");
    await dugme(w, "Şüpheli").trigger("click");
    await flushPromises();
    expect(toasts()).toContain("Şüpheli işaretlemede not zorunlu.");
    expect(w.find("textarea").exists()).toBe(true);
  });
});

describe("Sağlayıcı iadeleri: çift tıklama", () => {
  const bekleyenPost = () => {
    const o = {};
    api.post.mockImplementation(() => new Promise((r) => { o.bitir = () => r({ message: "Tamam." }); }));
    return o;
  };

  it("'Yeniden dene'ye art arda iki kez basılınca sağlayıcıya tek istek gider", async () => {
    const { w } = await iadeler([IADE()]);
    const bekle = bekleyenPost();
    const d = dugme(w, "Yeniden dene");
    d.element.click();
    d.element.click();
    await flushPromises();
    expect(api.post).toHaveBeenCalledTimes(1);
    bekle.bitir();
    await flushPromises();
  });

  it("'Tamamlandı işaretle'ye art arda iki kez basılınca tek istek gider", async () => {
    const { w } = await iadeler([IADE({ status: "needs_review" })]);
    const bekle = bekleyenPost();
    const d = dugme(w, "Tamamlandı işaretle");
    d.element.click();
    d.element.click();
    await flushPromises();
    expect(api.post).toHaveBeenCalledTimes(1);
    bekle.bitir();
    await flushPromises();
  });

  it("bir iadenin işlemi sürerken başka bir iade engellenmez (bayrak iade başına)", async () => {
    const { w } = await iadeler([IADE({ refundId: "r1" }), IADE({ refundId: "r2", orderNumber: "DX-2" })]);
    bekleyenPost();
    const dugmeler = w.findAll("button").filter((b) => b.text() === "Yeniden dene");
    expect(dugmeler).toHaveLength(2);
    dugmeler[0].element.click();
    dugmeler[1].element.click();
    await flushPromises();
    expect(api.post.mock.calls.map(([y]) => y).sort()).toEqual([
      "/admin/provider-refunds/r1/retry",
      "/admin/provider-refunds/r2/retry"
    ]);
  });
});
