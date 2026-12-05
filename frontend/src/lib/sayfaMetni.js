/*
 * Panelden yazılan bilgi sayfası metni <-> bölüm yapısı.
 *
 * Biçim (düz yazı, HTML değil): boş satır paragrafı ayırır; "## " ile başlayan
 * satır ara başlık açar; "- " ile başlayan ardışık satırlar madde listesidir.
 * Çıktı koddaki varsayılan sayfalarla aynı bölüm yapısıdır, böylece tek şablon
 * ikisini de çizer; metin şablonda kaçışlanarak yazılır (etiket çalışmaz).
 */
export function metniBolumlereCevir(metin) {
  const bolumler = [];
  let bolum = null;
  const yeni = (baslik = "") => {
    bolum = { baslik, paragraflar: [], liste: [] };
    bolumler.push(bolum);
  };
  let paragraf = [];
  const paragrafiKapat = () => {
    if (paragraf.length) {
      if (!bolum) yeni();
      bolum.paragraflar.push(paragraf.join(" "));
      paragraf = [];
    }
  };
  for (const satir of String(metin ?? "").replace(/\r\n/g, "\n").split("\n")) {
    const s = satir.trim();
    if (!s) {
      paragrafiKapat();
    } else if (s.startsWith("## ")) {
      paragrafiKapat();
      yeni(s.slice(3).trim());
    } else if (s.startsWith("- ")) {
      paragrafiKapat();
      if (!bolum) yeni();
      bolum.liste.push(s.slice(2).trim());
    } else {
      paragraf.push(s);
    }
  }
  paragrafiKapat();
  return bolumler.map((b) => ({ baslik: b.baslik, paragraflar: b.paragraflar, liste: b.liste.length ? b.liste : null }));
}

/** Koddaki varsayılan bölümleri panel metnine çevirir: düzenlemeye hazır başlangıç. */
export function bolumleriMetneCevir(bolumler) {
  return (bolumler ?? [])
    .map((b) => {
      const parcalar = [];
      if (b.baslik) parcalar.push(`## ${b.baslik}`);
      for (const p of b.paragraflar ?? []) parcalar.push(p);
      if (b.liste?.length) parcalar.push(b.liste.map((m) => `- ${m}`).join("\n"));
      return parcalar.join("\n\n");
    })
    .join("\n\n");
}
