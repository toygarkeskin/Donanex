/**
 * Sayfa başlığı ve meta açıklaması.
 *
 * Her sayfanın başlığı "Donanex" idi; sekmelerde, yer imlerinde, tarayıcı
 * geçmişinde ve arama sonuçlarında hepsi aynı görünüyordu. Burası başlığı
 * ve açıklamayı gezinme sırasında güncelliyor.
 *
 * SINIR: Bu uygulama bir SPA, yani etiketler sunucudan hazır gelmiyor,
 * tarayıcıda JavaScript ile yazılıyor. Google sayfayı çalıştırıp okuyabilir,
 * ama sosyal medya önizlemeleri (WhatsApp, X, LinkedIn) JavaScript
 * çalıştırmaz — onlar yalnızca index.html'deki SABİT etiketleri görür.
 * Yani paylaşım önizlemesi her bağlantıda aynı kalır; sayfa başına farklı
 * önizleme istenirse sunucu tarafı render gerekir.
 */

const SITE_ADI = "Donanex";

/** Başlık verilmeyen sayfalarda kullanılan tanıtım cümlesi. */
const VARSAYILAN_ACIKLAMA =
  "Donanex — çok satıcılı teknoloji mağazası. Birden çok mağaza, tek sepet, tek ödeme.";

/**
 * Sekme başlığını yazar.
 *
 * Boş geçilirse yalnızca site adı kalır; "undefined — Donanex" gibi bir
 * başlık görünmesin diye değer temizlenip denetleniyor.
 */
export function basligiAyarla(baslik) {
  const temiz = typeof baslik === "string" ? baslik.trim() : "";
  document.title = temiz ? `${temiz} — ${SITE_ADI}` : SITE_ADI;
}

/** Meta açıklamasını yazar; etiket yoksa oluşturur. */
export function aciklamayiAyarla(aciklama) {
  const temiz = typeof aciklama === "string" && aciklama.trim() ? aciklama.trim() : VARSAYILAN_ACIKLAMA;
  let etiket = document.querySelector('meta[name="description"]');
  if (!etiket) {
    etiket = document.createElement("meta");
    etiket.setAttribute("name", "description");
    document.head.appendChild(etiket);
  }
  // Açıklama uzunsa arama sonucunda kırpılır; 160 karakter yaygın sınır.
  etiket.setAttribute("content", temiz.slice(0, 160));
}

/** Router her gezinmede yazar: bu sayfa dizine girebilir mi? Görünümler aynı sayfada başlığı sonradan değiştirince bu değer korunur. */
let dizinde = true;
export function dizinDurumunuAyarla(deger) {
  dizinde = Boolean(deger);
}

/**
 * Başlık, açıklama, canonical ve sosyal etiketleri birlikte yazar.
 * `secenek.gorsel`: paylaşım önizleme görseli (ürün fotoğrafı gibi).
 * `secenek.indeksle: false`: bulunamayan kayıt gibi sayfalar dizine girmesin.
 */
export function sayfayiTanimla(baslik, aciklama, secenek = {}) {
  if (secenek.indeksle === false) dizinde = false;
  basligiAyarla(baslik);
  aciklamayiAyarla(aciklama);
  sayfaKimliginiYaz({ ...secenek, indeksle: dizinde });
}

/* ------------------------------------------------------------------ *
 * Kanonik adres, sosyal etiketler, dizin durumu ve yapılandırılmış veri
 * ------------------------------------------------------------------ */

/**
 * Sitenin mutlak kökü. Canonical ve og:url mutlak olmak ZORUNDA. Derleme
 * zamanında VITE_SITE_URL verilirse o, yoksa sayfanın kendi kökü kullanılır
 * (backend'deki sitemap PUBLIC_URL'den üretiliyor; ikisi aynı olmalı).
 */
function siteKoku() {
  const ayar = import.meta.env.VITE_SITE_URL;
  return String(ayar || window.location.origin).replace(/\/+$/, "");
}

/**
 * Adresi sadeleştirir: sonundaki "/" atılır ve yalnızca içeriği GERÇEKTEN
 * değiştiren parametreler kalır. Aksi hâlde "?ara=x&sayfa=3&siralama=..."
 * gibi sonsuz türev adresin hepsi ayrı sayfa sayılır.
 */
export function kanonikAdres(pathname, search = "") {
  const yol = pathname.length > 1 ? pathname.replace(/\/+$/, "") : pathname;
  const kalacak = new URLSearchParams();
  if (yol === "/urunler") {
    const kategori = new URLSearchParams(search).get("kategori");
    if (kategori) kalacak.set("kategori", kategori);
  }
  const sorgu = kalacak.toString();
  return siteKoku() + yol + (sorgu ? "?" + sorgu : "");
}

/** Adres çubuğundaki parametrelere göre bu sayfa dizine girmeli mi? */
export function aramaSonucuMu(search) {
  const q = new URLSearchParams(search);
  return ["ara", "q", "sayfa", "siralama", "sort", "page"].some((anahtar) => q.has(anahtar));
}

function etiketBul(secici, olustur) {
  let etiket = document.head.querySelector(secici);
  if (!etiket && olustur) {
    etiket = olustur();
    document.head.appendChild(etiket);
  }
  return etiket;
}

function metaYaz(oznitelik, ad, deger) {
  const secici = `meta[${oznitelik}="${ad}"]`;
  if (deger === null || deger === undefined || deger === "") {
    etiketBul(secici)?.remove();
    return;
  }
  const etiket = etiketBul(secici, () => {
    const yeni = document.createElement("meta");
    yeni.setAttribute(oznitelik, ad);
    return yeni;
  });
  etiket.setAttribute("content", String(deger));
}

/** Göreli görsel adresini mutlağa çevirir; sosyal önizleme mutlak ister. */
function mutlakAdres(adres) {
  if (!adres) return null;
  try {
    return new URL(adres, siteKoku() + "/").href;
  } catch {
    return null;
  }
}

/**
 * Sayfanın kimliğini yazar: <link rel="canonical">, Open Graph ve X etiketleri,
 * robots. Başlık ve açıklama `sayfayiTanimla` ile gelir; burada onlardan
 * türetilir.
 *
 * Not: Bu etiketleri JavaScript çalıştıran arama motorları (Google) görür;
 * çalıştırmayan sosyal önizleme robotları index.html'deki sabit etiketlere
 * bakar (bkz. dosya başı).
 *
 * @param {{ gorsel?: string|null, tur?: string, indeksle?: boolean }} secenek
 */
export function sayfaKimliginiYaz({ gorsel = null, tur = "website", indeksle = dizinde } = {}) {
  const adres = kanonikAdres(window.location.pathname, window.location.search);
  const link = etiketBul('link[rel="canonical"]', () => {
    const yeni = document.createElement("link");
    yeni.setAttribute("rel", "canonical");
    return yeni;
  });
  link.setAttribute("href", adres);

  const baslik = document.title;
  const aciklama = document.head.querySelector('meta[name="description"]')?.getAttribute("content") ?? "";
  // Sayfanın kendi görseli yoksa marka görseli (kurumsal kimlik, 1200×630).
  const resim = mutlakAdres(gorsel || "/images/paylasim.png");

  metaYaz("property", "og:title", baslik);
  metaYaz("property", "og:description", aciklama);
  metaYaz("property", "og:url", adres);
  metaYaz("property", "og:type", tur);
  metaYaz("property", "og:locale", "tr_TR");
  metaYaz("property", "og:image", resim);
  metaYaz("name", "twitter:title", baslik);
  metaYaz("name", "twitter:description", aciklama);
  metaYaz("name", "twitter:card", resim ? "summary_large_image" : "summary");
  metaYaz("name", "twitter:image", resim);

  metaYaz("name", "robots", indeksle ? null : "noindex, nofollow");
}

/**
 * Yapılandırılmış veri (JSON-LD). Aynı `kimlik` ile tekrar çağrılırsa blok
 * yenilenir; `veri` null ise silinir. Sayfa değişince eski sayfanın verisi
 * kalmasın diye router her gezinmede `yapilandirilmisVeriyiTemizle` çağırır.
 *
 * "\\u003c" karakteri kaçışlanır: JSON içindeki "</script>" bloğu erken kapatamaz.
 */
export function yapilandirilmisVeri(kimlik, veri) {
  const secici = `script[type="application/ld+json"][data-sayfa="${kimlik}"]`;
  if (!veri) {
    etiketBul(secici)?.remove();
    return;
  }
  const etiket = etiketBul(secici, () => {
    const yeni = document.createElement("script");
    yeni.setAttribute("type", "application/ld+json");
    yeni.setAttribute("data-sayfa", kimlik);
    return yeni;
  });
  etiket.textContent = JSON.stringify(veri).replace(/</g, "\\u003c");
}

export function yapilandirilmisVeriyiTemizle() {
  document.head.querySelectorAll('script[type="application/ld+json"][data-sayfa]').forEach((e) => e.remove());
}

/** Kurum ve site verisi (ana sayfa). Yalnızca bilinen alanlar: ad, adres, logo. */
export function kurumVerisi() {
  const kok = siteKoku();
  return [
    { "@context": "https://schema.org", "@type": "Organization", name: SITE_ADI, url: kok + "/", logo: kok + "/icon.svg" },
    {
      "@context": "https://schema.org",
      "@type": "WebSite",
      name: SITE_ADI,
      url: kok + "/",
      inLanguage: "tr-TR",
      potentialAction: {
        "@type": "SearchAction",
        target: { "@type": "EntryPoint", urlTemplate: kok + "/urunler?ara={search_term_string}" },
        "query-input": "required name=search_term_string"
      }
    }
  ];
}
