/*
 * SSS soru-cevap listesi <-> sayfa metni.
 *
 * SSS ayrı bir tablo değil, "sss" bilgi sayfasıdır: panelde soru/cevap listesi
 * olarak düzenlenir, kayıtta mevcut sayfa biçimine ("## soru" + cevap
 * paragrafları) çevrilir. Böylece sürüm kilidi, geçmiş, yayın, vitrin çizimi
 * ve FAQPage verisi (BilgiView, soru = bölüm başlığı) aynen çalışır.
 */

/** Metni soru listesine çevirir; ilk "## " satırından önce metin varsa liste biçimi uygun değildir (ok: false). */
export function sssAyristir(metin) {
  const satirlar = String(metin ?? "").replace(/\r\n/g, "\n").split("\n");
  const sorular = [];
  let onsoz = false;
  let guncel = null;
  for (const satir of satirlar) {
    if (satir.trim().startsWith("## ")) {
      guncel = { soru: satir.trim().slice(3).trim(), govde: [] };
      sorular.push(guncel);
    } else if (guncel) {
      guncel.govde.push(satir);
    } else if (satir.trim()) {
      onsoz = true;
    }
  }
  return {
    ok: !onsoz,
    sorular: sorular.map((s) => ({ soru: s.soru, cevap: s.govde.join("\n").trim() }))
  };
}

/** Listeyi sayfa metnine çevirir. Cevap içinde "## " ile başlayan satır yeni soru açmasın diye başlık işareti atılır. */
export function sssMetneCevir(sorular) {
  return sorular
    .map((s) => {
      const soru = String(s.soru).replace(/\s+/g, " ").trim();
      const cevap = String(s.cevap)
        .replace(/\r\n/g, "\n")
        .split("\n")
        .map((l) => l.replace(/^\s*##\s*/, ""))
        .join("\n")
        .trim();
      return `## ${soru}\n\n${cevap}`;
    })
    .join("\n\n");
}
