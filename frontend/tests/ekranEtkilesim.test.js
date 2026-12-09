// @vitest-environment jsdom
import { describe, it, expect, beforeEach, afterEach, vi } from "vitest";
import { mount, flushPromises } from "@vue/test-utils";
import { createPinia, setActivePinia } from "pinia";
import { reactive } from "vue";
import { routerKey, routeLocationKey } from "vue-router";

vi.mock("../src/lib/api", async (orijinal) => {
  const gercek = await orijinal();
  const cagri = vi.fn();
  const api = Object.assign(cagri, { get: vi.fn(), post: vi.fn(), put: vi.fn(), patch: vi.fn(), delete: vi.fn() });
  return { ...gercek, api, refreshAccessToken: vi.fn(() => Promise.resolve(null)), oturumIziVar: () => false };
});

import { api } from "../src/lib/api";
import { useCartStore } from "../src/stores/cart.js";
import { useToastStore } from "../src/stores/toast.js";
import CartView from "../src/views/shop/CartView.vue";
import RegisterView from "../src/views/auth/RegisterView.vue";

function baglam() {
  const rota = reactive({ path: "/", fullPath: "/", name: "t", hash: "", query: {}, matched: [], meta: {}, params: {} });
  const yonlendirici = {
    currentRoute: { value: rota }, push: vi.fn(() => Promise.resolve()), replace: vi.fn(() => Promise.resolve()),
    resolve: vi.fn(() => ({ href: "/x", fullPath: "/x", path: "/x" })), hasRoute: () => true,
    beforeEach: vi.fn(), afterEach: vi.fn(), options: { history: { state: {} } }
  };
  return { rota, yonlendirici };
}

let pinia;
async function ac(bilesen) {
  const { rota, yonlendirici } = baglam();
  const w = mount(bilesen, {
    global: {
      plugins: [pinia],
      provide: { [routerKey]: yonlendirici, [routeLocationKey]: rota },
      stubs: { RouterLink: { props: ["to"], template: "<a><slot /></a>" }, OneriSeridi: true, Teleport: true }
    }
  });
  await flushPromises();
  return w;
}

const URUN = {
  productId: "p1", name: "RTX Ekran Kartı", slug: "rtx", storeSlug: "m", storeName: "Mağaza", available: true,
  quantity: 2, stock: 5, unitPrice: { cents: 100000 }, lineTotal: { cents: 200000 }
};
const SEPET = { items: [URUN], itemCount: 2, subtotal: { cents: 200000 }, canCheckout: true, hasIssues: false };

beforeEach(() => {
  pinia = createPinia();
  setActivePinia(pinia);
  vi.clearAllMocks();
  vi.spyOn(console, "warn").mockImplementation(() => {});
  window.scrollTo = () => {};
});
afterEach(() => vi.restoreAllMocks());

describe("CartView (sepet)", () => {
  it("yüklenirken yalnızca iskelet görünür; boş sipariş özeti çizilmez", async () => {
    api.get.mockReturnValue(new Promise(() => {}));
    const w = await ac(CartView);
    expect(w.text()).not.toContain("Sipariş özeti");
    expect(w.text()).not.toContain("Sepetiniz boş");
  });

  it("boş sepette boş durum çizilir, özet çizilmez", async () => {
    api.get.mockResolvedValue({ items: [], itemCount: 0 });
    const w = await ac(CartView);
    expect(w.text()).toContain("Sepetiniz boş");
    expect(w.text()).not.toContain("Sipariş özeti");
  });

  it("dolu sepette ürün, adet ve özet çizilir", async () => {
    api.get.mockResolvedValue(SEPET);
    const w = await ac(CartView);
    expect(w.text()).toContain("RTX Ekran Kartı");
    expect(w.text()).toContain("Sipariş özeti");
    expect(w.text()).not.toContain("Sepetiniz boş");
  });

  it("artır ve azalt adedi sunucuya gönderir; stok sınırında artır kapanır", async () => {
    api.get.mockResolvedValue(SEPET);
    api.put.mockResolvedValue({ ...SEPET, items: [{ ...URUN, quantity: 3 }] });
    const w = await ac(CartView);
    await w.find("button[aria-label=Artır]").trigger("click");
    await flushPromises();
    expect(api.put).toHaveBeenCalledWith("/cart/items/p1", { quantity: 3 });

    api.get.mockResolvedValue({ ...SEPET, items: [{ ...URUN, quantity: 5 }] });
    const ucta = await ac(CartView);
    expect(ucta.find("button[aria-label=Artır]").attributes("disabled")).toBeDefined();
  });

  it("kaldır sunucuya gider; hata olursa bildirim gösterilir", async () => {
    api.get.mockResolvedValue(SEPET);
    api.delete.mockRejectedValue(new Error("Sepet kilitli"));
    const w = await ac(CartView);
    const kaldir = w.findAll("button").find((b) => b.text() === "Kaldır");
    await kaldir.trigger("click");
    await flushPromises();
    expect(api.delete).toHaveBeenCalledWith("/cart/items/p1");
    expect(useToastStore().items.map((i) => i.message)).toContain("Sepet kilitli");
    expect(useCartStore().items).toHaveLength(1);
  });

  it("stokta olmayan ürün için uyarı ve engel çizilir", async () => {
    api.get.mockResolvedValue({
      ...SEPET, hasIssues: true, canCheckout: false,
      items: [{ ...URUN, available: false, issue: "unavailable" }]
    });
    const w = await ac(CartView);
    expect(w.text()).toContain("Bu ürün şu anda satışta değil.");
    expect(w.text()).toContain("dikkat etmeniz gereken");
  });
});

describe("RegisterView (kayıt)", () => {
  it("sunucu hatası forma yazılır ve gönder düğmesi yeniden açılır", async () => {
    api.get.mockResolvedValue({ items: [], itemCount: 0 });
    api.post.mockRejectedValue(new Error("Bu e-posta zaten kayıtlı."));
    const w = await ac(RegisterView);
    await w.find("#fullName").setValue("Ada Lovelace");
    await w.find("#email").setValue("ada@donanex.test");
    await w.find("form").trigger("submit");
    await flushPromises();
    expect(api.post).toHaveBeenCalledWith("/auth/register", expect.objectContaining({ email: "ada@donanex.test", fullName: "Ada Lovelace" }));
    expect(w.text()).toContain("Bu e-posta zaten kayıtlı.");
    expect(w.find("button[type=submit]").attributes("disabled")).toBeUndefined();
  });
});
