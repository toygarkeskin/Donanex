/*
 * Şirkete ait bilgiler ve proje durumu: TEK KAYNAK.
 *
 * Donanex bir okul/portföy projesidir; gerçek bir şirketle satış yapılmaz.
 * Bu yüzden şirkete ait hiçbir alan UYDURMA değerle doldurulmaz: alan
 * boşsa sayfalarda "gerçek satışa geçilirken doldurulacak" notu görünür.
 *
 * Gerçek satışa geçilirken yalnız aşağıdaki SIRKET alanlarını doldurmak
 * yeter: KVKK, gizlilik, mesafeli satış, iletişim ve alt bilgi buradan okur.
 * Geri kalan kontrol listesi: docs/operations/legal-info.md.
 */

/** Sayfalarda görünen proje durumu açıklaması (yasal sayfaların üstü, alt bilgi). */
export const PROJE = {
  baslik: "Bu bir okul/portföy projesidir",
  uyari:
    "Gerçek bir şirket adına satış yapılmaz, ödemeler benzetimdir ve bu sayfadaki metin yasal danışmanlık yerine geçmez. Şirkete ait bilgiler (unvan, MERSİS, vergi numarası, adres, telefon, KVKK başvuru kanalı, ETBİS) gerçek satışa geçilirken doldurulacaktır.",
  altBilgi: "Donanex bir okul/portföy projesidir: gerçek satış yapılmaz, ödemeler benzetimdir."
};

/** Boş alanın yerine gösterilen not. */
export const BOS_NOT = "Gerçek satışa geçilirken doldurulacak.";

/**
 * Şirket alanları. BOŞ BIRAKILMIŞTIR; uydurma değer yazılmaz.
 * Dolduruldukça ilgili sayfalarda değer görünür, not kaybolur.
 */
export const SIRKET = {
  unvan: "",
  mersis: "",
  vergiDairesi: "",
  vergiNo: "",
  adres: "",
  telefon: "",
  eposta: "",
  kvkkKanali: "",
  etbis: "",
  calismaSaatleri: ""
};

/** Yasal sayfalarda gösterilen şirket bilgisi satırları: [etiket, alan]. */
export const SIRKET_SATIRLARI = [
  ["Ticaret unvanı", "unvan"],
  ["MERSİS numarası", "mersis"],
  ["Vergi dairesi", "vergiDairesi"],
  ["Vergi numarası", "vergiNo"],
  ["Adres", "adres"],
  ["Telefon", "telefon"],
  ["E-posta", "eposta"],
  ["KVKK başvuru kanalı", "kvkkKanali"],
  ["ETBİS kaydı", "etbis"]
];

/** Alan doluysa değeri, değilse null. */
export const sirketDegeri = (alan) => (SIRKET[alan] && String(SIRKET[alan]).trim()) || null;

/** Bütün alanlar dolu mu? Doluysa "örnek" notları gerekmez. */
export const sirketTamam = () => SIRKET_SATIRLARI.every(([, alan]) => sirketDegeri(alan));

/** Veri sorumlusu cümlesi: bilgi yoksa uydurmak yerine durumu söyler. */
export function veriSorumlusuMetni() {
  const unvan = sirketDegeri("unvan");
  const kanal = sirketDegeri("kvkkKanali");
  if (!unvan) {
    return "Donanex bir okul/portföy projesidir; gerçek bir veri sorumlusu bulunmaz. Veri sorumlusu bilgileri (ticaret unvanı, MERSİS, adres, KVKK başvuru kanalı) gerçek satışa geçilirken doldurulacaktır.";
  }
  return `${unvan}, 6698 sayılı Kişisel Verilerin Korunması Kanunu kapsamında veri sorumlusudur.${kanal ? ` Başvuru kanalı: ${kanal}` : ""}`;
}

/** "Bize yazın" cümlesi: e-posta tanımlı değilse destek talebine yönlendirir. */
export const iletisimYonlendirmesi = () =>
  sirketDegeri("eposta") ? `${sirketDegeri("eposta")} adresine yazın` : "Destek sayfasından talep oluşturun";
