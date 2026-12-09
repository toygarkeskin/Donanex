import { describe, it, expect } from "vitest";
import { csvAyristir, basliklariEsle, fiyatNormalize, ORNEK_CSV } from "../src/lib/csv.js";

describe("csvAyristir", () => {
  it("noktalı virgül ayracını otomatik bulur", () => {
    expect(csvAyristir("a;b;c\n1;2;3")).toEqual([["a", "b", "c"], ["1", "2", "3"]]);
  });

  it("virgül ayracı, BOM ve CRLF ile çalışır", () => {
    expect(csvAyristir("﻿a,b\r\n1,2\r\n")).toEqual([["a", "b"], ["1", "2"]]);
  });

  it("tırnak içinde ayraç, yeni satır ve kaçışlı tırnak korunur", () => {
    const sonuc = csvAyristir('ad;not\n"x;y";"satır1\nsatır2"\n"o ""ö"" o";z');
    expect(sonuc[1]).toEqual(["x;y", "satır1\nsatır2"]);
    expect(sonuc[2]).toEqual(['o "ö" o', "z"]);
  });

  it("tamamen boş satırlar atılır", () => {
    expect(csvAyristir("a;b\n\n;\n1;2\n")).toEqual([["a", "b"], ["1", "2"]]);
  });

  it("örnek şablon ayrıştırılır ve başlıkları eşleşir", () => {
    const satirlar = csvAyristir(ORNEK_CSV);
    expect(satirlar).toHaveLength(4);
    const harita = basliklariEsle(satirlar[0]);
    expect(Object.values(harita)).toEqual(
      expect.arrayContaining(["name", "price", "stock", "sku", "category", "brand", "description", "imageUrl"])
    );
  });
});

describe("basliklariEsle", () => {
  it("Türkçe büyük harf ve eşanlamlıları tanır, ikinci aynı alanı yok sayar", () => {
    const harita = basliklariEsle(["ÜRÜN ADI", "Fiyat", "price", "bilinmeyen"]);
    expect(harita).toEqual({ 0: "name", 1: "price" });
  });
});

describe("fiyatNormalize", () => {
  it.each([
    ["1.299,90", "1299.90"],
    ["1299,9", "1299.9"],
    ["1299.90", "1299.90"],
    ["1,299.90", "1299.90"],
    ["24.999,90 TL", "24999.90"],
    ["₺3100", "3100"],
    ["", ""],
    [null, ""]
  ])("%s -> %s", (girdi, beklenen) => {
    expect(fiyatNormalize(girdi)).toBe(beklenen);
  });
});
