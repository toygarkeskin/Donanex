# İçerik envanteri ve yönetim durumu

> **Güncel ve eksiksiz envanter: [content-inventory.md](content-inventory.md).** Aşağıdaki tablo dilim dilim tutulan eski nottur; sayfa, footer ve SSS satırları artık geçerli değildir.

Hangi vitrin içeriği panelden yönetiliyor, hangisi hâlâ kodda? Bu tablo yalnızca **kodda doğrulanan** durumu
yazar; denetlenmemiş alanlar "Denetlenmedi" diye ayrıca işaretlidir. Karar: DECISIONS.md 67.

| İçerik | Sahip | Veri kaynağı | Panelden düzenleme | Durum |
|---|---|---|---|---|
| Marka (ad, açıklama, logo, onay, görünürlük) | Platform | `brands` tablosu | Yönetim → Markalar (`content:manage`) | **Yönetilebilir** |
| Ana sayfa banner / slider | Platform | `banners` tablosu | Yönetim → Banner'lar (`content:manage`) | **Yönetilebilir** (taslak, yayın, zamanlama, duraklatma, arşiv, mobil görsel, önizleme) |
| Marka logosu yükleme | Platform | `/yuklenen/*` depolama | Marka formu | **Yönetilebilir** |
| Ürün (ad, fiyat, stok, görsel galerisi, varyant) | Mağaza | `products` ve ilişkili tablolar | Mağaza paneli | Yönetilebilir (önceki işler) |
| Kategori (ad, üst kategori, açıklama, görsel, sıra, görünürlük, SEO başlığı/açıklaması) | Platform | `categories` tablosu | Yönetim → Kategoriler (`catalog:category:manage`); güvenli silme (kullanımdaki kategori silinmez, gizlenir) | **Yönetilebilir** (filtre özellikleri yönetimi yok) |
| Ana sayfa kategori kartı görseli | Platform | Kategorideki en yeni ürünün fotoğrafı (hesaplanır) | Ayrı alan yok | Kodda belirlenmiş davranış |
| Banner yoksa yedek kaydırıcı metinleri (kategori başına başlık) | Platform | `AnaSlider.vue` içinde sabit | Yok | **Kodda** (banner yayınlanınca devre dışı) |
| Bilgilendirme sayfaları (KVKK, gizlilik, mesafeli satış, hakkımızda, SSS...) | Platform | `frontend/src/content/bilgiSayfalari.js` | Yok | **Kodda**; yasal metinler örnektir |
| Üst menü, alt menü, footer bağlantıları, güven şeridi | Platform | `ShopLayout.vue` / `FooterBolumu.vue` | Yok | **Kodda** |
| Mağaza profili (ad, açıklama, logo) | Mağaza | `stores` | Mağaza paneli (kapsam bu işte doğrulanmadı) | Denetlenmedi |
| Mağaza banner'ı | Mağaza | — | Yok | Yok |
| SEO başlık / açıklama / OG görseli | Platform ve mağaza | Denetlenmedi | Denetlenmedi | Denetlenmedi |
| Medya kütüphanesi (merkezi liste, kullanım yerleri, etiket) | Platform | — | Yok | Yok |

## Yetki matrisi (bu dilim)

| İşlem | Platform yöneticisi | Mağaza sahibi / personeli | Müşteri | Oturumsuz |
|---|---|---|---|---|
| Marka oluştur / düzenle / gizle, logo yükle | Evet (`content:manage`) | Hayır (`403`) | Hayır (`403`) | `401` |
| Banner oluştur / düzenle / yayınla / arşivle | Evet | Hayır (`403`) | Hayır (`403`) | `401` |
| Sayfa / site ayarı yayınlama, yayındakini değiştirme | Evet (`content:publish`) | Hayır (`403`) | Hayır (`403`) | `401` |
| Bakım modu | Evet (`system:settings`) | Hayır (`403`) | Hayır (`403`) | `401` |
| Yönetim görseli yükleme (`/api/admin/gorseller`) | Evet | Hayır (`403`) | Hayır (`403`) | `401` |
| Vitrin banner'larını görme | Evet | Evet | Evet | Evet |
| Ürün formundan onaysız marka açma | — | Evet (`AddStoreBrand`, ürün yazma izniyle) | Hayır | Hayır |

Kontrol iki katlıdır: rotada `requirePermission("content:manage")`, handler'da `assertCan`. İzin global kapsamlıdır,
mağaza rolüne verilemez. Entegrasyon testi: "içerik: mağaza, müşteri ve oturumsuz kullanıcı vitrin içeriğini değiştiremez".

## Kategori yönetimi (2. dilim) notları

- Kısa ad açılışta sabitlenir, değişmez: adres değişimi ve yönlendirme gerekmez.
- Gizli kategori vitrinde, filtrede ve ürün formunda görünmez; ürünleri silinmez ve `?kategori=slug` adresi çalışır.
- Görsel panelden verilmediyse vitrin eski davranışı sürdürür (kategorideki en yeni ürünün fotoğrafı).
- SEO başlığı ve açıklaması tek kategori süzülürken sekme başlığına ve meta açıklamasına yazılır (tarayıcıda, JavaScript ile);
  sosyal önizlemeler ve sunucu tarafı render bu işte yok.
- Filtre özellikleri (kategoriye özel özellik alanları) için panel yok.

## Bilgilendirme sayfaları (3. dilim) notları

- Dokuz sayfa (hakkımızda, KVKK, gizlilik, çerez, mesafeli satış, iptal-iade, garanti, ödeme güvenliği, SSS) panelden
  yazılır: Yönetim → Sayfalar (`content:manage`). Adresler koddaki sabit listeden; yeni adres açılmaz.
- Kayıt yoksa ya da taslaksa vitrin koddaki varsayılan metni gösterir; yayınlanınca panel metni geçer ve "örnek metin"
  uyarısı kalkar (metin artık yöneticinindir). Taslağa çekmek vitrini hemen varsayılana döndürür.
- Metin düz yazı: boş satır paragraf, "## " ara başlık, "- " madde. HTML kabul edilmez; vitrin metni kaçışlayarak çizer.
- Her kayıt `site_page_revisions` tablosuna değişmez olarak yazılır (kim, ne zaman, ne yazdı); eski sürüm forma
  yüklenip yeni sürüm olarak kaydedilebilir (geri alma, geçmişi silmez).
- Hukuki sayfalarda şirket bilgisi ve hukuki metin sistem tarafından uydurulmaz; panel uyarı gösterir, metni yetkili girer.

## Sonraki dilimler (önerilen sıra)

1. Merkezi medya kütüphanesi: yükleme kaydı (yükleyen, tarih, etiket, alt metin, kullanım hakkı), "nerede kullanılıyor",
   arşivleme ve geri alma, WebP türevleri ve küçük resimler. Önkoşul: görüntü işleme kütüphanesi kararı (yeni bağımlılık).
2. ~~Kategori yönetimi~~ (yapıldı); kalan: kategoriler arası toplu ürün taşıma, filtre özellikleri.
3. ~~Bilgilendirme sayfaları~~ (yapıldı); kalan: menü, footer bağlantıları, SSS'nin soru-cevap yapısı, yeni sayfa adresi açma, yasal metinde ayrı yayın izni.
4. Banner için ayrı `publish` / `schedule` izinleri, sürüm geçmişi ve geri alma, ana sayfa bölümlerinin sırası ve gizlenmesi.
5. Mağaza banner'ları (mağaza kapsamlı izinle, platformun tanıdığı alanlarda).

## Bilinen sınırlar

- Banner görselleri şu an özgün boyutta sunulur; WebP/AVIF türevi ve küçük resim üretilmez.
- Marka gizlenince ürün kartlarındaki marka bağlantısı hâlâ marka sayfasına gider ve `404` döner; ürün kartında
  gizli markanın bağlantısı kaldırılmadı.
- Banner'ın hedef sayfasının var olduğu denetlenmez (yalnız biçim doğrulanır).
