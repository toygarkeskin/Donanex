# İçerik envanteri (güncel)

Hangi vitrin içeriği panelden yönetiliyor, hangisi hâlâ kodda? Bu belge **kodda doğrulanan** durumu yazar;
kodda sabit kalanlar sabit diye işaretlidir. Eski, dilim dilim not: `ICERIK.md`. Kararlar: DECISIONS.md 66–74.

**Yetki özeti.** Platform içeriğinin tamamı tek izinle yönetilir: `content:manage` (kapsam: yalnız platform, global).
Düzenleme ile yayın aynı izindedir (ayrı "yayın" izni yok; ayırmak gerekirse `content:publish` mevcut Permission kalıbıyla
eklenir). Mağaza sahibi/personeli ve müşteri `403`, oturumsuz `401` alır (rota + handler içinde ikinci kat denetim).
Mağaza içeriği (ürün, mağaza profili) `store:write` / ürün izinleriyle ve yalnız kendi mağazası için yönetilir.

Durum sözlüğü: **Panelden** = yönetim ekranından değişir, kodsuz · **Kodda** = değişmesi için kod değişikliği ve dağıtım gerekir ·
**Yapılmayacak** = bilinçli olarak panele açılmadı.

## Ana sayfa

| Alan | Sahip | Düzenleme / yayın | Veri kaynağı | Görüldüğü yer | Durum |
|---|---|---|---|---|---|
| Slider / hero banner (üst yazı, başlık, açıklama, buton, hedef yol, masaüstü ve mobil görsel, alt metin, hak notu, öncelik, sıra, başlangıç/bitiş) | Platform | `content:manage` | `banners` (`home_hero`) | Ana sayfa `AnaSlider` | **Panelden** (taslak, yayın, zamanlama, duraklatma, arşiv) |
| Slider yedeği: banner yayında yoksa kategori slaytları ve "Birden çok mağaza…" genel slaytı | Platform | — | `AnaSlider.vue` içinde `METINLER` tablosu + canlı kategori/ürün verisi | Ana sayfa | **Kodda** (bilinçli yedek: panel boşken site bozulmasın) |
| Kategori kartları ve görselleri | Platform | `catalog:category:manage` | `categories` | Ana sayfa, ürün listesi | **Panelden** |
| Öne çıkan ürün/mağaza blokları, bölüm başlıkları ("Öne çıkanlar" gibi) | Platform | — | `HomeView.vue` | Ana sayfa | **Kodda** (veri canlı, başlıklar sabit) |
| Banner alanı (`placement`) | — | — | `BANNER_PLACEMENTS = ["home_hero"]` | — | **Kodda** (tek alan; yeni alan = kod değişikliği) |

## Header ve menü

| Alan | Sahip | Düzenleme / yayın | Veri kaynağı | Görüldüğü yer | Durum |
|---|---|---|---|---|---|
| Üst menü bağlantıları (etiket, site içi yol, simge, sıra; 1–8 bağlantı) | Platform | `content:manage` | `site_settings` (`header`), yoksa `lib/footerAyari.js` varsayılanı | Header ve telefon açılır menüsü | **Panelden** — Yönetim → Üst menü. Yalnız site içi yol; yolun var olduğunu sunucu bilmez (uyarı panelde yazılı) |
| Telefon alt gezinme çubuğu (Ana sayfa, Ürünler, Sepetim, Hesabım) | Platform | — | `ShopLayout.vue` | Telefon | **Kodda** — oturuma göre değişen işlev rotaları |
| Site logosu / marka işareti (Donanex çipi) | Platform | — | `BrandLogo.vue` (satır içi SVG) | Header, footer | **Kodda** (kurumsal kimlik; yüklenebilir site logosu yok) |
| Yılbaşı görünümü (renkler, kar, ışıklar, kutlama mesajı, isteğe bağlı son gün) | Platform | `content:manage` | `site_settings` (`newyear`), yayında kayıt yoksa kapalı | Vitrinin tamamı | **Panelden** — Yönetim → Yılbaşı görünümü |
| Arama kutusu, hesap menüsü | Platform | — | `ShopLayout.vue` | Header | **Kodda** (işlev) |

## Footer

| Alan | Sahip | Düzenleme / yayın | Veri kaynağı | Görüldüğü yer | Durum |
|---|---|---|---|---|---|
| Bağlantı grupları (başlık, bağlantı etiketi ve adresi, sıra) — Alışveriş, Destek, Kurumsal, Yasal | Platform | `content:manage` | `site_settings` (`footer`), yoksa `lib/footerAyari.js` varsayılanı | Footer | **Panelden** — Yönetim → Menü ve footer (6 grup × 10 bağlantı) |
| Güven şeridi (simge, başlık, açıklama) | Platform | `content:manage` | aynı belge | Footer üstü | **Panelden** (simge 4 hazır simgeden seçilir) |
| İletişim (telefon, e-posta, çalışma saatleri) | Platform | `content:manage` | aynı belge | Footer, bilgi sayfalarındaki "Bize ulaşın" | **Panelden**. Panel boşken varsayılan `content/sirketBilgisi.js`'ten gelir (şu an boş: footer'da görünmez). Şirket unvan/adres/MERSİS satırları yasal sayfalarda **kodda** (`sirketBilgisi.js`) |
| Sosyal medya (ad, https adresi) | Platform | `content:manage` | aynı belge | Footer | **Panelden** (izinli siteler: instagram, facebook, x/twitter, youtube, linkedin, tiktok, wa.me) |
| Tanıtım cümlesi | Platform | `content:manage` | aynı belge | Footer (telefonda gizli) | **Panelden** |
| Proje durumu alt satırı | Platform | — | `content/sirketBilgisi.js` (`PROJE.altBilgi`) | Footer | **Kodda** (demo uyarısı, bilinçli) |
| Yayın akışı | | | Taslak ↔ yayın, sürüm kilidi (çakışma `409`), değişmez geçmiş (`site_setting_revisions`), denetim kaydı `content.setting_saved`; yayın/taslak sonrası vitrin önbelleği hemen temizlenir | | |

Bağlantı kuralı (sunucuda, `domain/content/SiteSettings.ts`): site içi yol (`/…`, `//` ve `/\` yok) ya da izinli sitede `https`.
`javascript:`, `data:`, `http:`, kullanıcı adı/parolalı ve izin listesi dışı adresler `400`. Panel boşken ya da taslakken vitrin koddaki varsayılanı gösterir.

## Bilgilendirme sayfaları

| Alan | Sahip | Düzenleme / yayın | Veri kaynağı | Görüldüğü yer | Durum |
|---|---|---|---|---|---|
| 9 sayfanın başlığı, açıklaması, metni (hakkımızda, KVKK, gizlilik, çerez, mesafeli satış, iptal-iade, garanti, ödeme güvenliği, SSS) | Platform | `content:manage` | `site_pages`, yoksa `bilgiSayfalari.js` | `/kvkk` vb. | **Panelden** (düz yazı, sürüm kilidi, geçmiş). Yasal metinler örnektir; gerçek metni sorumlu kişi girmeli |
| SSS soru-cevap listesi (soru, cevap, sıra) | Platform | `content:manage` | `sss` sayfası; panelde soru/cevap listesi, kayıtta `## soru` biçimine çevrilir | `/sss` | **Panelden** (liste düzenleyici; ayrı tablo yok) |
| Yeni sayfa adresi açmak | Platform | `content:manage` | `site_pages` (ek sayfa), router `/sayfa/:anahtar` | `/sayfa/<adres>`, kenar listesi, site haritası | **Panelden** (karar 95): Yönetim → Sayfalar → Yeni sayfa. En çok 50 ek sayfa; silme yok, taslağa almak vitrinden kaldırır. Dokuz sabit sayfanın adresi kodda kalır |
| FAQPage yapılandırılmış verisi | — | — | `BilgiView.vue`, ekrandaki metinle aynı kaynak | Arama motoru | SEO işi; bu dilimde değiştirilmedi |

## Ürün, marka, kategori, mağaza

| Alan | Sahip | Düzenleme / yayın | Veri kaynağı | Görüldüğü yer | Durum |
|---|---|---|---|---|---|
| Ürün (ad, açıklama, fiyat, stok, varyant, görsel galerisi) | Mağaza | `catalog:product:write` ve ilgili izinler, yalnız kendi mağazası | `products` ve ilişkili | Ürün sayfası, liste | **Panelden** (mağaza paneli) |
| Marka (ad, açıklama, logo, onay, görünürlük) | Platform (mağaza onaysız marka önerebilir) | `content:manage` | `brands` | Marka sayfası, ürün | **Panelden** |
| Kategori (ad, üst, açıklama, görsel, sıra, görünürlük, SEO başlığı/açıklaması) | Platform | `catalog:category:manage` | `categories` | Menü, liste | **Panelden** |
| Mağaza profili (ad, açıklama; mağaza logosu alanı yok) | Mağaza | `store:write`, kendi mağazası | `stores` | Mağaza sayfası | **Panelden** (mağaza paneli); platform onayı/durumu ayrı |
| Mağaza banner'ı / mağaza sayfası özel bölümleri | Mağaza | — | — | — | **Yok / yapılmayacak** (bu işte kapsam dışı) |
| Medya kütüphanesi (merkezi liste, kullanım yeri kontrolü) | Platform ve mağaza | `media:read/upload/update/archive` | `media_assets` | Panel görsel seçici | **Panelden** |
| SEO başlık/açıklama (sayfa başına) | Platform | — | `sayfaBilgisi.js` + sayfa/kategori alanları | `<head>` | Kısmen: kategori ve bilgi sayfası alanları panelden; ürün/mağaza için otomatik; genel şablon **kodda** |

## Kalan boşluklar (dürüst liste)

1. Telefon alt gezinme çubuğu kodda (oturuma bağlı işlev).
2. Site logosu (Donanex işareti) ve favicon kodda; yüklenebilir site logosu yok.
3. Banner alanı yalnız `home_hero`; kategori/ürün listesi banner'ı yok.
4. Ana sayfa bölüm başlıkları ve blok sırası kodda.
5. (Giderildi, karar 95) Yeni bilgi sayfası panelden açılır (`/sayfa/<adres>`); sabit dokuz sayfanın adresi kodda.
6. Düzenleme ve yayın tek izinde (`content:manage`); "yazar yazar, yönetici yayınlar" akışı yok.
7. (Giderildi) Sayfalar (yeni sayfa dahil), SSS, footer ve üst menü yönetim ekranları atılacak bir kopyada tarayıcıda denendi (test yöneticisi `BOOTSTRAP_ADMIN_*` ile kuruldu, SQL ile yetki verilmedi). Banner ve bakım modu ekranları yalnız açılıp görüldü.
8. Footer'daki dış bağlantı izin listesi koddadır (`ALLOWED_EXTERNAL_HOSTS`).
