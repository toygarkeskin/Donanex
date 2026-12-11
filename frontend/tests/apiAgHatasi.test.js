import { describe, it, expect, afterEach, vi } from "vitest";
import { api, ApiError } from "../src/lib/api";

afterEach(() => vi.unstubAllGlobals());

describe("api: ağ hatası", () => {
  it("sunucuya ulaşılamazsa tarayıcının İngilizce metni değil, anlaşılır Türkçe ApiError döner", async () => {
    vi.stubGlobal("fetch", vi.fn(() => Promise.reject(new TypeError("Failed to fetch"))));
    const hata = await api.get("/products").catch((e) => e);
    expect(hata).toBeInstanceOf(ApiError);
    expect(hata.message).toContain("Bağlantı kurulamadı");
    expect(hata.message).not.toContain("Failed to fetch");
    expect(hata.status).toBe(0);
    expect(hata.code).toBe("network_error");
  });

  it("ağ hatası oturumu kapatmaz: 401 gibi davranmaz, yenileme denenmez", async () => {
    const fetchMock = vi.fn(() => Promise.reject(new TypeError("Failed to fetch")));
    vi.stubGlobal("fetch", fetchMock);
    await api.get("/me/orders").catch(() => {});
    expect(fetchMock).toHaveBeenCalledTimes(1);
  });

  it("sunucu yanıtı hata ise (ağ değil) sunucunun mesajı ve durum kodu aynen korunur", async () => {
    vi.stubGlobal(
      "fetch",
      vi.fn(() =>
        Promise.resolve({ ok: false, status: 422, json: () => Promise.resolve({ message: "Geçersiz istek.", error: "validation_error" }) })
      )
    );
    const hata = await api.post("/cart", {}).catch((e) => e);
    expect(hata.message).toBe("Geçersiz istek.");
    expect(hata.status).toBe(422);
    expect(hata.code).toBe("validation_error");
  });
});
