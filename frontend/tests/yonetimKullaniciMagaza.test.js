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

  it("yönetici yapma onay ister: kim kime hangi yetkiyi veriyor yazar, onaylanmadan rol çağrısı gitmez", async () => {
    const { w } = await kullanicilar([KULLANICI({ id: "a" })]);
    api.post.mockResolvedValue({ message: "Rol güncellendi." });
    await satirDugme(w, 0, "Yönetici yap").trigger("click");
    await flushPromises();
    expect(api.post).not.toHaveBeenCalled();
    expect(document.body.textContent).toContain("Sistem yöneticisi yapılsın mı?");
    expect(document.body.textContent).toContain("Yönetici olarak Ali Veli (ali@x.test) kullanıcısına sistem yöneticisi yetkisi veriyorsunuz");
    onayDugmesi("Yönetici yap").click();
    await flushPromises();
    expect(api.post).toHaveBeenCalledTimes(1);
    expect(api.post).toHaveBeenCalledWith("/admin/users/a/roles", { roleCode: "SYSTEM_ADMIN", revoke: false });
    expect(toasts()).toContain("Rol güncellendi.");
    expect(document.body.textContent).not.toContain("Sistem yöneticisi yapılsın mı?");
  });

  it("yöneticiliği alma da onay ister; vazgeçilirse rol çağrısı gitmez", async () => {
    const { w } = await kullanicilar([KULLANICI({ id: "b", roles: [{ roleCode: "SYSTEM_ADMIN" }] })]);
    api.post.mockResolvedValue({ message: "Rol güncellendi." });
    await satirDugme(w, 0, "Yöneticiliği al").trigger("click");
    await flushPromises();
    expect(api.post).not.toHaveBeenCalled();
    expect(document.body.textContent).toContain("Sistem yöneticiliği alınsın mı?");
    expect(document.body.textContent).toContain("Yönetici olarak Ali Veli (ali@x.test) kullanıcısının sistem yöneticisi yetkisini alıyorsunuz");
    onayDugmesi("Vazgeç").click();
    await flushPromises();
    expect(api.post).not.toHaveBeenCalled();
    expect(document.body.textContent).not.toContain("Sistem yöneticiliği alınsın mı?");

    await satirDugme(w, 0, "Yöneticiliği al").trigger("click");
    await flushPromises();
    onayDugmesi("Yetkiyi al").click();
    await flushPromises();
    expect(api.post).toHaveBeenCalledWith("/admin/users/b/roles", { roleCode: "SYSTEM_ADMIN", revoke: true });
  });

  it("yetki değişikliği sunucuda reddedilirse bildirim çıkar", async () => {
    const { w } = await kullanicilar([KULLANICI({ id: "a" })]);
    api.post.mockRejectedValue(new Error("Yetkiniz yok."));
    await satirDugme(w, 0, "Yönetici yap").trigger("click");
    await flushPromises();
    onayDugmesi("Yönetici yap").click();
    await flushPromises();
    expect(toasts()).toContain("Yetkiniz yok.");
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

describe("Yönetici kullanıcılar: çift tıklama", () => {
  it("yönetici yetkisi onayında art arda iki tıklama tek rol isteği yollar", async () => {
    const { w } = await kullanicilar([KULLANICI({ id: "a" })]);
    let bitir;
    api.post.mockImplementation(() => new Promise((r) => { bitir = () => r({ message: "Rol güncellendi." }); }));
    await satirDugme(w, 0, "Yönetici yap").trigger("click");
    await flushPromises();
    const d = onayDugmesi("Yönetici yap");
    d.click();
    d.click();
    await flushPromises();
    expect(api.post).toHaveBeenCalledTimes(1);
    bitir();
    await flushPromises();
    expect(toasts()).toContain("Rol güncellendi.");
  });
});
