import { ref } from "vue";
import { api } from "./api";
import { BILGI_ROTALARI, BILGI_SAYFALARI } from "../content/bilgiSayfalari";
import { sirketDegeri } from "../content/sirketBilgisi";

/*
 * Footer, güven şeridi, iletişim ve sosyal medya: tek kaynak.
 *
 * Panelde yayınlanmış bir ayar varsa (GET /site-settings/footer) o gösterilir;
 * yoksa, taslaksa ya da sunucuya ulaşılamazsa AŞAĞIDAKİ varsayılan. Böylece
 * panel boşken site bozulmaz ve görünüm bugünküyle aynı kalır. Bağlantılar
 * burada ve sunucuda doğrulanır (site içi yol ya da izinli https).
 */
const bilgi = (anahtar) => {
  const rota = BILGI_ROTALARI.find((r) => r.anahtar === anahtar);
  return { label: BILGI_SAYFALARI[anahtar].baslik, href: `/${rota.yol}` };
};

export function varsayilanFooter() {
  return {
    tagline: "Çok satıcılı teknoloji mağazası. Birden çok mağaza, tek sepet.",
    // Şirket bilgisi uydurulmaz: content/sirketBilgisi.js boşsa iletişim alanı da boştur ve footer'da görünmez.
    contact: {
      phone: sirketDegeri("telefon") ?? "",
      email: sirketDegeri("eposta") ?? "",
      hours: sirketDegeri("calismaSaatleri") ?? ""
    },
    trust: [
      { icon: "sepet", title: "Tek sepet, tek ödeme", text: "Farklı mağazalardan al, bir kez öde." },
      { icon: "onay", title: "Üretici garantisi", text: "Ürünler üretici ya da distribütör garantili." },
      { icon: "kargo", title: "Sipariş takibi", text: "Her paketi ayrı ayrı izleyin." },
      { icon: "magaza", title: "Birden çok mağaza", text: "Aynı ürünü farklı satıcıdan karşılaştır." }
    ],
    groups: [
      {
        title: "Alışveriş",
        links: [
          { label: "Tüm ürünler", href: "/urunler" },
          { label: "Mağazalar", href: "/magazalar" },
          { label: "Sepetim", href: "/sepet" },
          { label: "Mağaza aç", href: "/hesabim/magaza-basvurusu" }
        ]
      },
      {
        title: "Destek",
        links: [{ label: "Sipariş takibi", href: "/siparis-takip" }, { label: "Destek talebi", href: "/destek" }, bilgi("sss")]
      },
      { title: "Kurumsal", links: ["hakkimizda", "garanti", "odeme-guvenlik"].map(bilgi) },
      { title: "Yasal", links: ["kvkk", "gizlilik", "cerez-politikasi", "mesafeli-satis", "iptal-iade"].map(bilgi) }
    ],
    social: []
  };
}

/** Bütün sayfalar aynı nesneyi paylaşır; yüklenene kadar varsayılan görünür. */
export const footerAyari = ref(varsayilanFooter());
let yuklendi = false;

export async function footerYukle(zorla = false) {
  if (yuklendi && !zorla) return;
  yuklendi = true;
  try {
    const { data } = await api.get("/site-settings/footer"); // gövde: { key, data, updatedAt }
    if (data && Array.isArray(data.groups) && data.contact) footerAyari.value = data;
  } catch {
    // 404 = panelde yayın yok: varsayılan kalır.
  }
}

/*
 * Üst menü: aynı kalıp (GET /site-settings/header). Yayında kayıt yoksa koddaki
 * varsayılan görünür. Bağlantılar yalnız site içi yoldur.
 */
export const varsayilanMenu = () => ({
  links: [
    { label: "Ürünler", href: "/urunler", icon: "urunler" },
    { label: "Mağazalar", href: "/magazalar", icon: "magaza" },
    { label: "Sipariş Takibi", href: "/siparis-takip", icon: "kargo" }
  ]
});

export const menuAyari = ref(varsayilanMenu());
let menuYuklendi = false;

export async function menuYukle(zorla = false) {
  if (menuYuklendi && !zorla) return;
  menuYuklendi = true;
  try {
    const { data } = await api.get("/site-settings/header"); // gövde: { key, data, updatedAt }
    if (data && Array.isArray(data.links) && data.links.length) menuAyari.value = data;
  } catch {
    // 404 = panelde yayın yok: varsayılan kalır.
  }
}

/*
 * Bakım modu: yayındaki "maintenance" ayarı varsa vitrinde şerit gösterilir
 * (sunucu o sırada sepet ve sipariş gibi yazma isteklerini 503 ile durdurur).
 * Ayar yoksa ya da taslaksa 404 gelir ve şerit görünmez.
 */
export const bakimMesaji = ref("");

export async function bakimYukle() {
  try {
    const { data } = await api.get("/site-settings/maintenance");
    bakimMesaji.value = typeof data?.message === "string" ? data.message : "";
  } catch {
    bakimMesaji.value = "";
  }
}
