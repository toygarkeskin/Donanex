// @vitest-environment jsdom
import { describe, it, expect, beforeEach, afterEach, vi } from "vitest";
import { mount } from "@vue/test-utils";
import { createPinia, setActivePinia } from "pinia";

vi.mock("../src/lib/api", () => ({
  api: { get: vi.fn(), post: vi.fn(), put: vi.fn(), delete: vi.fn() }
}));

import { api } from "../src/lib/api";
import { useToastStore } from "../src/stores/toast.js";
import { useCartStore } from "../src/stores/cart.js";
import ToastHost from "../src/components/ToastHost.vue";

beforeEach(() => {
  setActivePinia(createPinia());
  vi.useFakeTimers();
  vi.clearAllMocks();
});
afterEach(() => vi.useRealTimers());

describe("toast store", () => {
  it("bildirim ekler ve süre dolunca kaldırır; hata daha uzun kalır", () => {
    const t = useToastStore();
    t.success("tamam");
    t.error("hata");
    expect(t.items.map((i) => i.tone)).toEqual(["success", "error"]);
    vi.advanceTimersByTime(4600);
    expect(t.items.map((i) => i.tone)).toEqual(["error"]);
    vi.advanceTimersByTime(2500);
    expect(t.items).toEqual([]);
  });

  it("dismiss yalnızca verilen kimliği siler", () => {
    const t = useToastStore();
    const a = t.info("a");
    t.info("b");
    t.dismiss(a);
    expect(t.items.map((i) => i.message)).toEqual(["b"]);
  });

  it("ToastHost bildirimleri çizer ve kapat düğmesi siler", async () => {
    const pinia = createPinia();
    setActivePinia(pinia);
    const w = mount(ToastHost, { global: { plugins: [pinia], stubs: { TransitionGroup: false } } });
    useToastStore().error("Bir şey ters gitti");
    await w.vm.$nextTick();
    expect(w.text()).toContain("Bir şey ters gitti");
    await w.find("button[aria-label=Kapat]").trigger("click");
    expect(useToastStore().items).toEqual([]);
  });
});

describe("cart store", () => {
  it("add sunucu yanıtını sepete uygular", async () => {
    api.post.mockResolvedValue({ items: [{ productId: "p1", quantity: 2 }], itemCount: 2, canCheckout: true });
    const c = useCartStore();
    await c.add("p1", 2);
    expect(api.post).toHaveBeenCalledWith("/cart/items", { productId: "p1", quantity: 2 });
    expect(c.itemCount).toBe(2);
    expect(c.canCheckout).toBe(true);
    expect(c.loaded).toBe(true);
  });

  it("eksik alanlar güvenli varsayılana düşer", async () => {
    api.get.mockResolvedValue({});
    const c = useCartStore();
    await c.load();
    expect(c.items).toEqual([]);
    expect(c.subtotal).toBeNull();
    expect(c.hasIssues).toBe(false);
  });

  it("yükleme hatası olsa bile loading kapanır", async () => {
    api.get.mockRejectedValue(new Error("ağ"));
    const c = useCartStore();
    await expect(c.load()).rejects.toThrow("ağ");
    expect(c.loading).toBe(false);
  });
});
