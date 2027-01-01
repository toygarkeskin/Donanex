// @vitest-environment jsdom
import { describe, it, expect, beforeEach, afterEach, vi } from "vitest";
import { flushPromises } from "@vue/test-utils";

vi.mock("../src/lib/api", async (orijinal) => {
  const gercek = await orijinal();
  const api = Object.assign(vi.fn(), { get: vi.fn(), post: vi.fn(), put: vi.fn(), patch: vi.fn(), delete: vi.fn() });
  return { ...gercek, api, refreshAccessToken: vi.fn(() => Promise.resolve(null)), oturumIziVar: () => false };
});
vi.mock("../src/lib/oauth", async (orijinal) => ({
  ...(await orijinal()),
  pendingAuthRequestId: () => "istek-1",
  startLogin: vi.fn(() => Promise.resolve()),
  reloadWhenRestoredFromCache: () => () => {}
}));

import { api } from "../src/lib/api";
import { exchangeCode } from "../src/lib/oauth";
import SignInView from "../src/views/auth/SignInView.vue";
import DemoSeridi from "../src/components/DemoSeridi.vue";
import { ac, hata } from "./destek.js";

const gec = [];
const dugme = (w, metin) => w.findAll("button").find((b) => b.text() === metin);

beforeEach(() => {
  vi.clearAllMocks();
  gec.length = 0;
  sessionStorage.setItem("donanex.oauth", JSON.stringify({ verifier: "v", state: "s", returnTo: "/" }));
  vi.stubGlobal("location", { assign: (u) => gec.push(u), replace: (u) => gec.push(u), href: "http://localhost/", origin: "http://localhost" });
});
afterEach(() => {
  vi.unstubAllGlobals();
  sessionStorage.clear();
});

async function girisEkrani(enabled) {
  api.get.mockResolvedValue({ enabled });
  const { w } = await ac(SignInView);
  await flushPromises();
  return w;
}

describe("demo girişi", () => {
  it("sunucuda kapalıysa düğmeler görünmez", async () => {
    const w = await girisEkrani(false);
    expect(w.text()).not.toContain("olarak gez");
  });

  it("öğrenilemezse normal giriş formu etkilenmez", async () => {
    api.get.mockRejectedValue(hata("ağ hatası"));
    const { w } = await ac(SignInView);
    await flushPromises();
    expect(w.text()).not.toContain("olarak gez");
    expect(w.find("#password").exists()).toBe(true);
  });

  it.each([
    ["Müşteri olarak gez", "customer", "/hesabim/siparisler"],
    ["Mağaza olarak gez", "store", "/magaza/d3300000-0000-4000-8000-000000000003"]
  ])("%s: parola istemez, doğru sayfaya iner", async (metin, account, hedef) => {
    const w = await girisEkrani(true);
    api.post.mockResolvedValue({ redirectTo: "/auth/callback?code=abc" });
    await dugme(w, metin).trigger("click");
    await flushPromises();
    expect(api.post).toHaveBeenCalledWith("/auth/demo", { account, authRequestId: "istek-1" });
    expect(gec).toEqual(["/auth/callback?code=abc"]);

    vi.stubGlobal("fetch", vi.fn(async () => ({ ok: true, json: async () => ({ access_token: "jeton" }) })));
    expect(await exchangeCode({ code: "abc", state: "s" })).toEqual({ accessToken: "jeton", returnTo: hedef });
    expect(sessionStorage.length).toBe(0);
  });

  it("açılamazsa nedeni yazılır, düğmeler yeniden açılır", async () => {
    const w = await girisEkrani(true);
    api.post.mockRejectedValue(hata("Çok fazla demo girişi."));
    await dugme(w, "Müşteri olarak gez").trigger("click");
    await flushPromises();
    expect(w.text()).toContain("Çok fazla demo girişi.");
    expect(dugme(w, "Mağaza olarak gez").attributes("disabled")).toBeUndefined();
  });

  it("şerit değişikliğin kaydedilmediğini söyler", async () => {
    const { w } = await ac(DemoSeridi);
    expect(w.find("[role=status]").text()).toContain("değişiklik kaydedilmez");
  });
});
