import { describe, it, expect } from "vitest";
import {
  money, toAmount, formatDate, gecenSure, safeUrl, describe as durum,
  iadeEdilebilirAdet, iadeAcilabilir, garantiAdet, garantiAcilabilir, ORDER_STATUS
} from "../src/lib/format.js";

const GUN = 24 * 60 * 60 * 1000;

describe("para ve tarih", () => {
  it("money kuruşu TL'ye çevirir, boş değerde tire verir", () => {
    expect(money({ cents: 19990 })).toMatch(/199,90/);
    expect(money(100)).toMatch(/1,00/);
    expect(money(null)).toBe("—");
    expect(money(undefined)).toBe("—");
  });

  it("toAmount form için iki ondalıklı düz sayı verir", () => {
    expect(toAmount({ cents: 19990 })).toBe("199.90");
    expect(toAmount(null)).toBe("");
  });

  it("formatDate geçersiz tarihte tire verir", () => {
    expect(formatDate("saçma")).toBe("—");
    expect(formatDate("2026-11-12T14:03:00Z", false)).toMatch(/2026/);
  });

  it("gecenSure büyükten küçüğe doğru birim seçer", () => {
    expect(gecenSure(Date.now() - 10 * 1000)).toBe("az önce");
    expect(gecenSure(Date.now() - 2 * GUN)).not.toMatch(/saat/);
    expect(gecenSure(Date.now() - 3 * 60 * 60 * 1000)).toMatch(/saat/);
    expect(gecenSure("bozuk")).toBe("—");
  });
});

describe("safeUrl", () => {
  it("yalnızca http ve https adresini kabul eder", () => {
    expect(safeUrl("https://donanex.test/a")).toBe("https://donanex.test/a");
    expect(safeUrl("javascript:alert(1)")).toBe("");
    expect(safeUrl("data:text/html,x")).toBe("");
    expect(safeUrl("adres değil")).toBe("");
  });
});

describe("durum etiketleri", () => {
  it("bilinen anahtarı etiketler, bilinmeyeni olduğu gibi gösterir", () => {
    expect(durum(ORDER_STATUS, "paid").label).toBe("Ödendi");
    expect(durum(ORDER_STATUS, "yeni_durum")).toEqual({ label: "yeni_durum", tone: "neutral" });
    expect(durum(ORDER_STATUS, undefined).label).toBe("—");
  });
});

const paket = (ekle = {}) => ({
  status: "delivered",
  returnableUntil: new Date(Date.now() + 5 * GUN).toISOString(),
  warrantyUntil: new Date(Date.now() + 300 * GUN).toISOString(),
  items: [{ productId: "p1", quantity: 3 }],
  returns: [],
  warrantyClaims: [],
  ...ekle
});

describe("iade kuralları", () => {
  it("reddedilmeyen taleplerdeki adetler düşülür", () => {
    const p = paket({ returns: [
      { status: "rejected", items: [{ productId: "p1", quantity: 2 }] },
      { status: "completed", items: [{ productId: "p1", quantity: 1 }] }
    ] });
    expect(iadeEdilebilirAdet(p, "p1")).toBe(2);
    expect(iadeEdilebilirAdet(p, "yok")).toBe(0);
  });

  it("teslim edilmiş, süresi dolmamış ve açık talebi olmayan pakette açılabilir", () => {
    expect(iadeAcilabilir(paket())).toBe(true);
    expect(iadeAcilabilir(paket({ status: "shipped" }))).toBe(false);
    expect(iadeAcilabilir(paket({ returnableUntil: new Date(Date.now() - GUN).toISOString() }))).toBe(false);
    expect(iadeAcilabilir(paket({ returns: [{ status: "requested", items: [] }] }))).toBe(false);
  });

  it("tüm adet iade istendiyse yeni talep açılamaz", () => {
    const p = paket({ returns: [{ status: "completed", items: [{ productId: "p1", quantity: 3 }] }] });
    expect(iadeAcilabilir(p)).toBe(false);
  });
});

describe("garanti kuralları", () => {
  it("tamamlanan iade ve açık garanti talepleri adetten düşülür", () => {
    const p = paket({
      returns: [{ status: "completed", items: [{ productId: "p1", quantity: 1 }] }],
      warrantyClaims: [
        { productId: "p1", quantity: 1, status: "requested" },
        { productId: "p1", quantity: 1, status: "rejected" }
      ]
    });
    expect(garantiAdet(p, "p1")).toBe(1);
  });

  it("süre bitince garanti talebi açılamaz", () => {
    expect(garantiAcilabilir(paket())).toBe(true);
    expect(garantiAcilabilir(paket({ warrantyUntil: new Date(Date.now() - GUN).toISOString() }))).toBe(false);
  });
});
