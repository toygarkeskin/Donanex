// @vitest-environment jsdom
import { describe, it, expect, beforeEach, vi } from "vitest";
import { flushPromises } from "@vue/test-utils";

vi.mock("../src/lib/api", async (orijinal) => ({ ...(await orijinal()), api: { post: vi.fn() } }));
vi.mock("qrcode", () => ({ default: { toDataURL: vi.fn(() => Promise.resolve("data:image/png;base64,AA")) } }));

import { api } from "../src/lib/api";
import QRCode from "qrcode";
import DogrulamaUygulamasi from "../src/components/DogrulamaUygulamasi.vue";
import { ac } from "./destek.js";

beforeEach(() => vi.clearAllMocks());

describe("Doğrulama uygulaması", () => {
  it("parola → QR → kod ile açılır; parola ve kod ekranda kalmaz", async () => {
    const { w } = await ac(DogrulamaUygulamasi, { props: { acik: false } });
    api.post.mockResolvedValueOnce({ secret: "ABCDEFGH", uri: "otpauth://totp/x" });
    await w.find("#uygulama-parola").setValue("Parola123!");
    await w.find("form").trigger("submit");
    await flushPromises();
    expect(api.post).toHaveBeenCalledWith("/me/totp/setup", { currentPassword: "Parola123!" });
    expect(QRCode.toDataURL.mock.calls[0][0]).toBe("otpauth://totp/x");
    expect(w.text()).toContain("ABCDEFGH");

    api.post.mockRejectedValueOnce(new Error("Kod hatalı."));
    await w.find("#uygulama-kodu").setValue("111111");
    await w.find("form").trigger("submit");
    await flushPromises();
    expect(w.text()).toContain("Kod hatalı.");
    expect(w.find("#uygulama-kodu").element.value).toBe("");

    api.post.mockResolvedValueOnce({ message: "Açıldı." });
    await w.find("#uygulama-kodu").setValue("123456");
    await w.find("form").trigger("submit");
    await flushPromises();
    expect(api.post).toHaveBeenLastCalledWith("/me/totp/enable", { code: "123456" });
    expect(w.text()).not.toContain("ABCDEFGH");
  });

  it("açıkken yalnızca parolayla kapatılır", async () => {
    const { w } = await ac(DogrulamaUygulamasi, { props: { acik: true } });
    api.post.mockResolvedValueOnce({ message: "Kapatıldı." });
    await w.find("#uygulama-parola").setValue("Parola123!");
    await w.find("form").trigger("submit");
    await flushPromises();
    expect(api.post).toHaveBeenCalledWith("/me/totp/disable", { currentPassword: "Parola123!" });
  });
});
