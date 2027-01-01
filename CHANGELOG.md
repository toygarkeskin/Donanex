# Sürüm geçmişi

Biçim [Keep a Changelog](https://keepachangelog.com/tr/1.1.0/) düzenine, sürümleme
[Semantik Sürümleme](https://semver.org/lang/tr/) kuralına dayanır.

## [Yayınlanmamış]

### Eklendi
- Parolasız, salt okunur demo girişi: müşteri ve mağaza hesabı örnek kayıtlarla açılır. Yalnızca `DEMO_LOGIN=true` iken görünür, varsayılan kapalıdır.
- Doğrulama uygulaması (TOTP) ile ikinci adım: Ayarlar'dan açılır, girişte e-posta beklenmez.
- Tarayıcı bildirimi: site kapalıyken de gelir, tarayıcı başına açılıp kapanır. `VAPID_*` anahtarları verilmeden kapalıdır.
- Yönetim panelinde kullanıcı ve sipariş tam telefon numarasıyla aranır; telefon şifreli kalır (kör indeks).
- Silinmiş hesabın 10 yıllık saklama süresi dolan sipariş, ödeme ve iade kayıtları kendiliğinden imha edilir, denetim kaydı yazılır.
- Yılbaşı görünümü: vitrine kar, ışıklar, kırmızı renkler ve kutlama mesajı ekler; panelden açılıp kapanır, istenirse son gün seçilir.
- Toplu fiyat düzenleme: ürün listesinden seçilen en fazla 200 ürünün fiyatı yüzdeyle değişir; hepsi ya da hiçbiri.
- Favorideki ürün en az %5 ucuzlayınca ya da yeniden stoğa girince site içi bildirim (ürün başına en çok günde bir).
- "Sistem" sayfasında işlenemeyen kuyruk mesajları ve "Yeniden dene", yedeğin ve bakım işlerinin son durumu, açık sorunlar.
- Yedek alınamazsa, kuyrukta mesaj takılırsa ya da worker durursa sistem yöneticilerine e-posta ve bildirim (sorun başına günde bir).
- Eksik gelen satın alma siparişi kalan beklenmeden kapatılabilir.
- CI: Docker imajlarında bilinen güvenlik açığı taraması ve bileşen listesi (SBOM).

### Güvenlik
- Uygulamaya verilen izin alanı (scope) API'de de denetlenir: yalnız kimlik izni alan uygulama sepet, sipariş, mağaza ya da yönetim uçlarını kullanamaz.
- Medya kütüphanesinde kaynağı ya da kullanım hakkı eksik görsel ürün, marka, kategori ve banner'da yayına çıkamaz; yayındaki kayıtlar etkilenmez.
- Sistem yöneticisi her girişte ikinci adımdan geçer: "Bu cihazı hatırla" yöneticide geçmez, yönetici rolü verilince açık oturumlar kapanır.
- Kuyruğa verilen olayın kaydından e-posta, ad, IP, parola sıfırlama anahtarı ve giriş kodu gibi alanlar silinir; eski kayıtlar göç 052 ile temizlenir.
- Son etkin yönetici askıya alınamaz ve rolü kaldırılamaz: askıdaki yönetici artık sayılmaz, aynı anda gelen istekler sıraya girer.
- Sayfa ve site ayarı yayınlamak `content:publish`, bakım modu `system:settings` ister; içerik editörü yalnızca taslak hazırlar.
- Satın alma siparişini son düzenleyen kişi kendi değişikliğini onaylayamaz.
- Docker imajları derlenirken sistem paketleri güncellenir; çalışırken kullanılmayan npm imajlardan çıkarıldı.

### Düzeltildi
- İçerik editörü yönetim panelinin içerik sayfalarını açabilir; önceden panele hiç giremiyordu. Yayına alma ve yayındakini değiştirme yöneticide kalır.
- Silinmek istenince arşivlenen ürün ve arşivlenen görsel işlem kaydına yazılır.
- Vitrindeki kategori sayısı ve görseli askıdaki mağazaların ürünlerini saymaz.
- Sipariş durumu yalnızca izin verilen sıraya göre değişir; kapanmış sipariş "ödendi" yapılamaz.
- Ödenmiş ya da iptal edilmiş siparişe gelen ikinci ödeme otomatik ve tamamen iade edilir (göç 053); önceden yalnızca raporda görünüyordu.
- iyzico incelemesindeki sipariş stoğu en çok 72 saat tutar; sonradan onaylanan ödeme iade edilir.
- Ödenmemiş siparişte ve teslim, iptal ya da iade edilmiş pakette kargo bilgisi değiştirilemez.
- Yalnızca satın alma siparişinde geçen ürünü silmek hata vermez; ürün arşivlenir.
- Panodaki 14 günlük grafik günü Türkiye saatine göre belirler: gece 00.00–03.00 arasında bugün eksik kalmaz.
- **iyzico iadesi iki kez gönderilebiliyordu:** yanıtı kaybolan iade "başarısız" sayılıyor, yeniden denenince para ikinci kez çıkabiliyordu; artık incelemeye düşer.
- **Ürün formu açıkken yapılan satış stoktan silinmiyor:** kaydetme eski stok adedini geri yazıp fazla satışa yol açabiliyordu.
- İşlenemeyen kuyruk mesajı yalnızca kendi kuyruğunun hata kutusuna düşer; önceden iki kutuya birden yazılıyordu.
- Worker hataları "Sistem" sayfasının hata listesine kaydedilir.
- **Yarıda kalan geri yükleme veritabanını boş bırakabiliyordu:** silme ve yükleme artık tek işlem; hata çıkarsa eski veri kalır, bozuk ya da eksik yedek baştan reddedilir.
- Otomatik yedek yazıldıktan sonra geri okunup doğrulanır.
- Web sitesinde yorum düzenleme formu kişinin eski puanı ve metniyle dolu açılır.
- Ürün değişince yarım kalan yorum başka ürünün formuna taşınmaz.
- Otomatik yedek açılışta alınamazsa bir saat yerine 1, 2, 5, 15 dakika sonra yeniden denenir.
- Süresinde ödenmediği için iptal edilen siparişin müşterisine e-posta ve bildirim gider.
- Mağaza askıya alınınca sahibine e-posta ve bildirim gider.
- Mağazalar sayfası, ürün süzgeci ve site haritası bütün mağazaları gösterir; liste 50'de (haritada 100'de) kesiliyordu.

## [1.0.1] - 2026-12-23

### Güvenlik
- Çıkış yapınca eldeki erişim jetonu da hemen geçersiz olur.
- Çalınmış yenileme jetonu fark edilince o oturumun erişim jetonu da hemen geçersiz olur.
- Son etkin sistem yöneticisi kendi hesabını silemez.

### Düzeltildi
- iyzico ödemesinde ara adım ya da erken ret, sonradan gelen başarılı sonucu engellemez.
- Redis kapalıyken `/api/ready` ve "Sistem" sayfası önbelleği kapalı gösterir.
- `yorum-hakki` yanıtı kişinin kendi yorumunu da verir; mobil uygulamada düzenleme formu dolu açılır.

### Değişti
- Bağımlılıklar güncellendi: vue, vue-router, pinia, nodemailer, typescript, `@vitejs/plugin-vue`.

## [1.0.0] - 2026-12-19

### Güvenlik
- Giriş sonrası dönüş adresindeki açık yönlendirme kapatıldı.
- Mağazaya çalışan eklemek için doğrulanmış e-posta gerekir.
- Giriş kodu denemesine hesap başına, sipariş e-postasına mağaza başına saatlik sınır kondu.
- Parola sıfırlama hesabın passkey'lerini de siler.

### Değişti
- Yönetim ve mağaza panelleri yeni düzene geçti.
- Bağımlılıklar ve GitHub Actions güncellendi.

### Eklendi
- Gerçek SMTP sağlayıcısı için üretim ayarları ve belgesi (`docs/operations/email.md`); üretimde Mailpit başlatılmaz.
- Ürünler sayfasında öne çıkanlar kaydırıcısı ve görsel kategori karoları.
- Ürün kartında yorum puanı ve son 30 günde yayınlanan ürün için "Rafta yeni" şeridi.

### Değişti
- Koyu tema ve ürün görseli zemini yenilendi; ürün kartının tamamı ürün sayfasına götürür.
- Öneri şeridindeki kartlardan "Sepete ekle" kaldırıldı; ekleme ürün sayfasında.
- Üretimde sunucu gerçek `SMTP_HOST` ve doğrulanmış `SMTP_FROM` olmadan başlamaz.

### Düzeltildi
- Ürün kartında üzerine gelince beliren, tıklanmayan ok kaldırıldı.
- Worker yalnızca iç Docker ağında olduğu için gerçek SMTP sağlayıcısına ulaşamıyordu.
- Vitrin araması trigram dizini kullanıyor.
- Redis kapalıyken sipariş tekrarı aynı yanıtı veriyor ve kapatılan oturum hemen geçersiz oluyor.
- Yeniden teslim edilen olay ikinci e-posta göndermiyor; SMTP ve ödeme sağlayıcısı asılınca istekler birikmiyor.
- E-posta gönderim kayıtları alıcının açık adresini Seq'e yazmıyor.
- Yoğun trafikte ürün listesi 500 veriyordu: aynı listeyi isteyenler artık tek sorguyu paylaşıyor.
- Boş karakter ve aşırı büyük sayı içeren istekler 500 yerine 400/200 dönüyor.
- Redis kapalıyken giriş yapılabiliyor; deneme sınırları kalkmıyor.
- Mağaza analitiğinde tekrar eden müşteri sayımı tek geçişte yapılıyor; 100 bin siparişlik denemede bu sorgu 1,5 sn’den 0,5–0,9 sn’ye indi.
- Test yığınında RabbitMQ sağlık denetimi sunucuyu açılışta düşürebiliyordu.

### Değişti
- Belgeler `docs/architecture`, `features`, `security`, `development` ve `operations` klasörlerine ayrıldı; kararlar tek tek karar kayıtlarına bölündü.

### Düzeltildi
- Mağazanın ürün görseli yükleme ucu da yükleme hız sınırına bağlandı.
- Ürün eklerken ve güncellerken geçersiz kategori ya da marka kimliği sunucu hatası yerine açıklayıcı ret döndürür.
- Kuyruk uzun süre kapalı kalınca olaylar artık bırakılmaz; yayın broker onayıyla yapılır.
- Kuyruk bağlantısı yeniden kurulunca e-posta ve bildirim tüketicileri geri abone olur.
- İşlenemeyen kuyruk mesajı ölü mektuba gitmeden önce gecikmeli olarak yeniden denenir.
- Sadakat puanı kullanılan siparişin iptal ve iadesinde müşteriye ödediği tutar yazılır ve puanlar geri verilir; mağaza mutabakatı değişmez.

### Eklendi
- Aynı e-postaya art arda hatalı girişte giderek uzayan bekleme (en çok 15 dakika); hesap kilitlenmez.

### Düzeltildi
- Aynı ürün adedi için hem garanti hem iade yoluyla para iadesi alınamaz.
- İşlenemeyen ya da incelemedeki iyzico webhook'u artık "tekrar" sayılmaz; yeniden gönderim işlenir.
- Aynı yenileme jetonuyla eşzamanlı isteklerden yalnızca biri yeni jeton alır; tarayıcı sekmeleri yenilemeyi sıraya sokar.

### Değişti
- GitHub Actions commit SHA ile sabitlendi; CI artık Docker imajlarının derlenmesini de dener.
- Denetim belgeleri eklendi (`docs/audit/`, `docs/security/`).

## [0.1.0] - 2026-12-06

İlk işaretlenmiş sürüm. Proje bir portföy çalışmasıdır; ödemeler benzetimdir.

### Pazar yeri
- Çok satıcılı vitrin: mağaza başvurusu ve onayı, tek sepet, tek ödeme, mağaza paketlerine bölünmüş sipariş.
- Ürün varyantları (ayrı SKU, stok ve fiyat), kuponlar, mal kabul, değiştirilemez stok defteri.
- İade (kalem kalem, yeniden satılabilir / hasarlı), garanti talebi, mutabakat, %10 komisyon ve hakediş.
- Analitik, risk incelemesi (otomatik engelleme yok), sistem izleme ve güvenlik panosu.
- Doğrulanmış satın alma sonrası yorum (yalnızca teslim edilmiş sipariş kaleminden), yorum moderasyonu ve mağaza yanıtı.
- iyzico pazaryeri ödemesi (sandbox ile denenecek şekilde hazır; varsayılan benzetim).

### Kimlik ve güvenlik
- Kendi OAuth 2.1 / OpenID Connect sunucusu: PKCE, RS256 JWT, döndürmeli yenileme jetonu.
- E-posta kodu ile iki adımlı doğrulama, hatırlanan cihazlar, passkey, kurtarma kodları, QR ile cihaz eşleştirme.
- Güvenlik merkezi: açık oturumlar, uzaktan kapatma, güvenlik puanı, yeni cihaz bildirimi.
- Telefon ve adresler için alan şifreleme (AES-256-GCM), şifreli yedekler.
- KVKK: kişisel veri dökümü ve hesap silme (mali kayıt 10 yıl saklanır).

### İçerik ve SEO
- Panelden banner, kategori, sayfa, menü, footer, SSS ve medya kütüphanesi yönetimi.
- sitemap.xml, robots.txt, canonical, Open Graph, JSON-LD, çerez onayı, erişilebilirlik düzeltmeleri.

### Altyapı
- Clean Architecture + CQRS; katman kuralları mimari testlerle zorlanır.
- PostgreSQL 16, Redis, RabbitMQ (outbox), Seq, Mailpit; Docker Compose ve Caddy ile HTTPS.
- 330 test (birim, mimari, gerçek veritabanıyla uçtan uca); CI ve CodeQL.
- Mobil uygulama: [Donanex Mobil](https://github.com/toygarkeskin/Donanex-Mobil).

[Yayınlanmamış]: https://github.com/toygarkeskin/Donanex/compare/v1.0.1...HEAD
[1.0.1]: https://github.com/toygarkeskin/Donanex/compare/v1.0.0...v1.0.1
[1.0.0]: https://github.com/toygarkeskin/Donanex/compare/v0.1.0...v1.0.0
[0.1.0]: https://github.com/toygarkeskin/Donanex/releases/tag/v0.1.0
