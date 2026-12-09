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
import UsersView from "../src/views/admin/UsersView.vue";
import StoresView from "../src/views/admin/StoresView.vue";
import { ac, yanitla, temizle } from "./destek.js";

const BEN = { id: "ben", fullName: "Yönetici", email: "a@donanex.test", roles: ["ADMIN"], isSystemAdmin: true, stores: [] };
const toasts = () => useToastStore().items.map((i) => i.message);
const satirDugme = (w, satir, ad) => w.findAll("tbody tr")[satir].findAll("button").find((b) => b.text() === ad);
const onayDugmesi = (ad) => [...document.body.querySelectorAll("button")].filter((b) => b.textContent.trim() === ad).at(-1);

beforeEach(() => {
  vi.clearAllMocks();
  vi.spyOn(console, "warn").mockImplementation(() => {});
  window.scrollTo = () => {};
});
afterEach(() => {
  vi.useRealTimers();
  temizle();
  vi.restoreAllMocks();
});

/* ------------------------------------------------------------ kullanıcılar */

const KULLANICI = (ek) => ({
  id: "u1", fullName: "Ali Veli", email: "ali@x.test", emailVerified: true, status: "active",
  createdAt: "2026-01-01T10:00:00Z", lastLoginAt: null, roles: [{ roleCode: "CUSTOMER", storeId: null }], ...ek
});
function kullanicilar(items) {
  yanitla(api, { "/admin/users": { items, total: items.length, page: 1, pages: 1 } });
  return ac(UsersView, { kullanici: BEN });
}

describe("Yönetici: kullanıcılar", () => {
  it("doğrulanmamış e-posta ve hiç giriş yapmamış durumu işaretlenir; kendi satırında '(siz)' yazar", async () => {
    const { w } = await kullanicilar([KULLANICI({ emailVerified: false }), KULLANICI({ id: "ben", fullName: "Yönetici" })]);
    expect(w.text()).toContain("doğrulanmadı");
    expect(w.text()).toContain("(siz)");
    expect(w.text()).toContain("—");
  });

  it("kullanıcı yoksa boş durum çıkar", async () => {
    expect((await kullanicilar([])).w.text()).toContain("Kullanıcı bulunamadı");
  });

  it("kendini askıya alamaz ve kendi yöneticiliğini alamaz", async () => {
    const { w } = await kullanicilar([KULLANICI({ id: "ben", roles: [{ roleCode: "SYSTEM_ADMIN" }] })]);
    expect(satirDugme(w, 0, "Askıya al")).toBeUndefined();
    expect(satirDugme(w, 0, "Yöneticiliği al")).toBeUndefined();
  });

  it("başkasında duruma göre doğru düğmeler çıkar", async () => {
    const { w } = await kullanicilar([
      KULLANICI({ id: "a" }),
      KULLANICI({ id: "b", status: "suspended", roles: [{ roleCode: "SYSTEM_ADMIN" }] })
    ]);
    expect(satirDugme(w, 0, "Yönetici yap")).toBeDefined();
    expect(satirDugme(w, 0, "Askıya al")).toBeDefined();
    expect(satirDugme(w, 0, "Aktifleştir")).toBeUndefined();
    expect(satirDugme(w, 1, "Yöneticiliği al")).toBeDefined();
    expect(satirDugme(w, 1, "Aktifleştir")).toBeDefined();
    expect(satirDugme(w, 1, "Askıya al")).toBeUndefined();
  });

  it("yönetici yapma ve alma SYSTEM_ADMIN rolüyle revoke bayrağını doğru yollar", async () => {
    const { w } = await kullanicilar([KULLANICI({ id: "a" }), KULLANICI({ id: "b", roles: [{ roleCode: "SYSTEM_ADMIN" }] })]);
    api.post.mockResolvedValue({ message: "Rol güncellendi." });
    await satirDugme(w, 0, "Yönetici yap").trigger("click");
    await flushPromises();
    expect(api.post).toHaveBeenLastCalledWith("/admin/users/a/roles", { roleCode: "SYSTEM_ADMIN", revoke: false });
    await satirDugme(w, 1, "Yöneticiliği al").trigger("click");
    await flushPromises();
    expect(api.post).toHaveBeenLastCalledWith("/admin/users/b/roles", { roleCode: "SYSTEM_ADMIN", revoke: true });
    expect(toasts()).toContain("Rol güncellendi.");
  });

  it("askıya alma önce onay ister; onaylanınca PATCH gider, vazgeçilince gitmez", async () => {
    const { w } = await kullanicilar([KULLANICI()]);
    await satirDugme(w, 0, "Askıya al").trigger("click");
    expect(api.patch).not.toHaveBeenCalled();
    expect(document.body.textContent).toContain("Hesap askıya alınsın mı?");
    expect(document.body.textContent).toContain("Ali Veli giriş yapamayacak");
    api.patch.mockResolvedValue({ message: "Hesap askıya alındı." });
    await flushPromises();
    onayDugmesi("Onayla").click();
    await flushPromises();
    expect(api.patch).toHaveBeenCalledWith("/admin/users/u1/status", { status: "suspended" });
    expect(toasts()).toContain("Hesap askıya alındı.");
  });

  it("aktifleştirme onay metni yeniden giriş yapabileceğini söyler; sunucu hatası bildirim olur", async () => {
    const { w } = await kullanicilar([KULLANICI({ status: "suspended" })]);
    await satirDugme(w, 0, "Aktifleştir").trigger("click");
    expect(document.body.textContent).toContain("yeniden giriş yapabilecek");
    api.patch.mockRejectedValue(new Error("Yetkiniz yok."));
    await flushPromises();
    onayDugmesi("Onayla").click();
    await flushPromises();
    expect(api.patch).toHaveBeenCalledWith("/admin/users/u1/status", { status: "active" });
    expect(toasts()).toContain("Yetkiniz yok.");
  });

  it("arama 350 ms bekletilir; rol süzgeci sorguya yazılır", async () => {
    const { w } = await kullanicilar([KULLANICI()]);
    vi.useFakeTimers({ toFake: ["setTimeout", "clearTimeout"] });
    const onceki = api.get.mock.calls.length;
    await w.find("input[type=search], input[type=text]").setValue("ali");
    vi.advanceTimersByTime(300);
    expect(api.get.mock.calls.length).toBe(onceki);
    vi.advanceTimersByTime(60);
    await flushPromises();
    expect(api.get.mock.calls.at(-1)[0]).toContain("q=ali");
    await w.find("select[aria-label='Durum']").setValue("suspended");
    await flushPromises();
    expect(api.get.mock.calls.at(-1)[0]).toContain("status=suspended");
  });
});

/* ---------------------------------------------------------------- mağazalar */

const MAGAZA = (ek) => ({
  id: "m1", name: "Teknoloji Evi", contactEmail: "iletisim@t.test", ownerName: "Sahip", ownerEmail: "s@t.test",
  productCount: 12, orderCount: 34, createdAt: "2026-02-01T10:00:00Z", status: "pending", ...ek
});
function magazalar(items, query = {}) {
  yanitla(api, { "/admin/stores": { items, total: items.length, page: 1, pages: 1 } });
  return ac(StoresView, { kullanici: BEN, query });
}

describe("Yönetici: mağazalar", () => {
  it("mağaza, sahip ve sayılar gösterilir; yoksa boş durum çıkar", async () => {
    const { w } = await magazalar([MAGAZA()]);
    for (const p of ["Teknoloji Evi", "iletisim@t.test", "Sahip", "12", "34"]) expect(w.text()).toContain(p);
    expect((await magazalar([])).w.text()).toContain("Mağaza bulunamadı");
  });

  it.each([
    ["pending", ["Onayla", "Askıya al"]],
    ["active", ["Askıya al"]],
    ["suspended", ["Aktifleştir"]]
  ])("%s durumundaki mağazada yalnızca uygun işlemler çıkar", async (durum, beklenen) => {
    const { w } = await magazalar([MAGAZA({ status: durum })]);
    expect(w.findAll("tbody button").map((b) => b.text())).toEqual(beklenen);
  });

  it("bekleyen mağazayı onaylamak 'active' yollar; mesaj satış yetkisini anlatır", async () => {
    const { w } = await magazalar([MAGAZA()]);
    await satirDugme(w, 0, "Onayla").trigger("click");
    expect(api.patch).not.toHaveBeenCalled();
    expect(document.body.textContent).toContain("Mağaza onaylansın mı?");
    expect(document.body.textContent).toContain("satış yapabilecek");
    api.patch.mockResolvedValue({ message: "Mağaza onaylandı." });
    await flushPromises();
    onayDugmesi("Onayla").click();
    await flushPromises();
    expect(api.patch).toHaveBeenCalledWith("/admin/stores/m1/status", { status: "active" });
    expect(toasts()).toContain("Mağaza onaylandı.");
  });

  it("askıya alma 'suspended' yollar; mesaj ürünlerin vitrinden kalkacağını söyler", async () => {
    const { w } = await magazalar([MAGAZA({ status: "active" })]);
    await satirDugme(w, 0, "Askıya al").trigger("click");
    expect(document.body.textContent).toContain("ürünleri vitrinden kaldırılacak");
    api.patch.mockResolvedValue({ message: "Askıya alındı." });
    await flushPromises();
    onayDugmesi("Askıya al").click();
    await flushPromises();
    expect(api.patch).toHaveBeenCalledWith("/admin/stores/m1/status", { status: "suspended" });
  });

  it("sunucu reddederse hata bildirimi çıkar", async () => {
    const { w } = await magazalar([MAGAZA({ status: "active" })]);
    await satirDugme(w, 0, "Askıya al").trigger("click");
    api.patch.mockRejectedValue(new Error("Mağaza bulunamadı."));
    await flushPromises();
    onayDugmesi("Askıya al").click();
    await flushPromises();
    expect(toasts()).toContain("Mağaza bulunamadı.");
  });

  it("adres sorgusundaki ?durum= süzgeci ilk yüklemeye yazılır", async () => {
    await magazalar([MAGAZA()], { durum: "pending" });
    expect(api.get.mock.calls[0][0]).toContain("status=pending");
  });
});
