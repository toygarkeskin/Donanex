// @vitest-environment jsdom
import { describe, expect, it } from "vitest";

import { guvenliDonus } from "../src/lib/oauth";

describe("girişten sonra dönüş adresi", () => {
  it("site içindeki yol sorgu ve çıpasıyla korunur", () => {
    expect(guvenliDonus("/sepet?adim=2#ozet")).toBe("/sepet?adim=2#ozet");
  });

  it.each([
    "//kotu.example",
    "/\\kotu.example",
    "https://kotu.example",
    "javascript:alert(1)",
    "/.//kotu.example",
    "/..//kotu.example",
    "/%2e//kotu.example",
    "/a/..//kotu.example",
    "/.\\/kotu.example",
    "/\t/kotu.example"
  ])("başka siteye götüren %j ana sayfaya çevrilir", (adres) => {
    expect(guvenliDonus(adres)).toBe("/");
  });
});
