import { describe, it, expect } from "vitest";
import { sssAyristir, sssMetneCevir } from "../src/lib/sssMetni.js";
import { metniBolumlereCevir, bolumleriMetneCevir } from "../src/lib/sayfaMetni.js";

describe("SSS metni", () => {
  it("gidiş dönüş aynı listeyi verir", () => {
    const liste = [{ soru: "İade var mı?", cevap: "Evet.\n14 gün." }, { soru: "Kargo?", cevap: "Ücretsiz." }];
    const { ok, sorular } = sssAyristir(sssMetneCevir(liste));
    expect(ok).toBe(true);
    expect(sorular).toEqual(liste);
  });

  it("ilk başlıktan önce metin varsa liste biçimi uygun değildir", () => {
    expect(sssAyristir("giriş yazısı\n## Soru\ncevap").ok).toBe(false);
    expect(sssAyristir("").sorular).toEqual([]);
  });

  it("cevap içindeki '## ' satırı yeni soru açmaz", () => {
    const metin = sssMetneCevir([{ soru: "S", cevap: "satır\n## sahte soru" }]);
    expect(sssAyristir(metin).sorular).toHaveLength(1);
  });
});

describe("sayfa metni", () => {
  it("başlık, paragraf ve madde listesini bölümlere ayırır", () => {
    const b = metniBolumlereCevir("Giriş\nsürüyor\n\n## Başlık\nbir\n- a\n- b\n\nson");
    expect(b[0]).toEqual({ baslik: "", paragraflar: ["Giriş sürüyor"], liste: null });
    expect(b[1]).toEqual({ baslik: "Başlık", paragraflar: ["bir", "son"], liste: ["a", "b"] });
  });

  it("bölümler metne çevrilip geri okununca korunur", () => {
    const bolumler = [{ baslik: "A", paragraflar: ["p1", "p2"], liste: ["x", "y"] }];
    expect(metniBolumlereCevir(bolumleriMetneCevir(bolumler))).toEqual(bolumler);
  });

  it("boş girdide boş liste döner", () => {
    expect(metniBolumlereCevir(null)).toEqual([]);
    expect(bolumleriMetneCevir(undefined)).toBe("");
  });
});
