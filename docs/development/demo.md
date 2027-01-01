# Demo rehberi

Bu dosya, projeyi birine gösterirken izlenecek yolu anlatır. Hiçbir dış hesap, gerçek ödeme ya da
gerçek e-posta ayarı gerekmez: ödeme benzetimle, e-posta ise gerçek bir SMTP sunucusuyla (Mailpit)
çalışır — posta **gönderilir** ama internete çıkmaz, Mailpit arayüzünde görünür.

## Ayağa kaldırma

```bash
node backend/scripts/generate-env.js > .env     # yalnızca ilk kurulumda
docker compose up -d --build
```

İlk açılışta şema uygulanır, roller eşitlenir, sistem yöneticisi oluşturulur ve demo verisi eklenir.
Demo verisi **yalnızca veritabanı boşken** yazılır; ikinci açılışta tekrar eklenmez.

| Ne | Adres |
|---|---|
| Site | <http://localhost:8090> |
| Günlükler (Seq) | <http://localhost:8092> |
| E-postalar (Mailpit) | <http://localhost:8093> |
| Kuyruk (RabbitMQ) | <http://localhost:8094> |

## Hesaplar

Sistem yöneticisinin parolası ilk açılışta üretilir:

```bash
docker compose exec api cat /app/var/bootstrap-admin.txt
```

Demo hesaplarının hepsinde aynı parola vardır: **`Donanex2026Demo`**

| Rol | E-posta | Ne görür |
|---|---|---|
| Sistem Yöneticisi | `.txt` dosyasındaki adres | Yönetim paneli: mağaza onayı, kullanıcılar, roller |
| Mağaza Sahibi | `teknoloji@donanex.test` | Teknoloji Deposu paneli (5 ürün, siparişler, çalışanlar) |
| Mağaza Sahibi | `oyuncu@donanex.test` | Oyuncu Dünyası paneli (6 ürün) |
| Mağaza Çalışanı | `calisan@donanex.test` | Teknoloji Deposu paneli — **ayarlar ve çalışanlar sekmesi yok** |
| Müşteri | `musteri@donanex.test` | 2 siparişi, 1 adresi, 1 destek talebi var |
| Müşteri | `ahmet@donanex.test` | Boş hesap |

## Parolasız demo girişi

`.env` içinde `DEMO_LOGIN=true` yapılırsa giriş ekranında iki düğme çıkar: **Müşteri olarak gez** ve
**Mağaza olarak gez**. Kayıtlar ilk açılışta bir kez kurulur. Varsayılan kapalıdır ve `NODE_ENV=production`
iken uygulama bu değerle açılmaz. Kuralları: [ADR-0107](../architecture/decisions/0107-salt-okunur-demo-girisi.md).

## Hazır veri

4 mağaza, 16 ürün, 8 kategori, 2 sipariş, 1 destek talebi.

Siparişlerden biri **ödenmiş ve iki mağazaya bölünmüştür** — ilk paketi "hazırlanıyor" durumundadır,
yani mağaza panelinde iş akışı hemen görünür. Diğeri **ödeme bekler**; bakım işi süresi dolunca onu
iptal eder ve stoğu geri verir.

## Gösterim senaryoları

### 1. Misafir alışverişi — kaydolmadan satın alma (spec'in can alıcı maddesi)

1. Siteyi **gizli pencerede** aç, ürün detayına gir, sepete ekle.
2. Sepette "Üye olmadan da satın alabilirsiniz" bilgisi görünür.
3. Sepet → Ödeme. Ad, e-posta, adres yaz, siparişi ver.
4. Ödeme ekranında kart bilgisi istenmez (benzetim); "Ödemeyi tamamla".
5. Sipariş numarası ve **takip kodu** verilir. Bu kodu kopyala.
6. Çıkış yapmış haldeyken "Sipariş takip" ekranına numara + kodu gir: sipariş görünür.
7. Mailpit'i aç: sipariş onay e-postası orada.

> Sepet sunucuda durur; tarayıcıda yalnızca HttpOnly bir sepet çerezi vardır. Bu yüzden sayfa
> yenilenince, sekme kapanıp açılınca sepet kaybolmaz.

### 2. Misafir sepeti kayıt olurken kaybolmuyor

1. Gizli pencerede 3 ürün sepete ekle.
2. Sepetten "Kayıt olarak devam et"e bas.
3. Kayıt formunda şu uyarı çıkar:
   *"Sepetinizdeki 3 ürün kayıt olduğunuzda hesabınıza taşınacak."*
4. Kaydol. Sepet aynı 3 ürünle, kullanıcı hesabına bağlanmış olarak durur.

Aynı şey girişte de olur: misafir sepeti varsa kullanıcının sepetiyle **birleştirilir** (aynı ürün
varsa adetler toplanır, stok sınırı aşılmaz).

### 3. Mağaza paneli — siparişi kargoya verme

1. `teknoloji@donanex.test` ile gir. Paneldeki özet kutuları: ciro, bekleyen paket, stoğu azalan ürün.
2. Siparişler → "hazırlanıyor" paketi aç.
3. Kargo firması ve takip numarası gir, durumu **kargoya verildi** yap.
4. Müşteri hesabına (`musteri@donanex.test`) geç: paket kargoda, takip numarası görünür.
5. Mailpit: müşteriye kargo bildirimi gitmiş.

> Bir paket geriye alınamaz: teslim edilmiş ya da iptal edilmiş paket yeniden hazırlığa çekilemez.
> İptal/iade stoğu **bir kez** geri verir (`stock_released`).

### 4. Ürün yönetimi ve stok

1. Mağaza panelinde Ürünler → Yeni ürün. Ad, fiyat, stok, kategori gir.
2. Ürün vitrinde **anında** görünür (stok değişince katalog önbelleği temizlenir).
3. Stoğu 0 yap: vitrinde "tükendi" olur ve sepete eklenemez.
4. Ürün düzenleme sayfasının altındaki **Stok geçmişi**: her değişim nedeniyle (sipariş, iptal,
   iade, garanti değişimi, elle düzeltme) ve "defter toplamı = stok" mutabakatıyla görünür.

### 4c. Varyantlar

1. Ürün düzenleme → **Varyantlar** → "Bu ürünü varyantlı yap" (ör. seçenek türü `Kapasite`).
2. "Yeni varyant ekle": seçenek, stok kodu, fiyat ve stok.
3. Vitrinde grup tek kartta "2 seçenek" olarak görünür; ürün sayfasında seçici kardeş varyanta
   geçer. Sepet ve siparişte varyant açıklaması yazar; stok yalnızca seçilen varyanttan düşer.

### 4a. Mal kabul

1. Mağaza paneli → **Mal kabul** → Tedarikçiler sekmesi → tedarikçi ekle.
2. Kabuller → Yeni mal kabul: tedarikçi, ürün ara ve ekle, adet ve birim alış fiyatı → **Stoğa al**.
3. Ürün düzenleme sayfasında **Stok geçmişi** "Mal kabul" satırını, **Alış fiyatı geçmişi** son ve
   ortalama alışı ve brüt kâr payını gösterir.

### 4b. Kupon

1. `teknoloji@donanex.test` → Mağaza paneli → **Kuponlar** → Kupon oluştur (ör. `DEMO10`, %10).
2. Teknoloji Deposu ürünü sepete ekle, ödeme adımında kodu yaz → **Uygula**: ara toplam,
   indirim ve yeni toplam görünür. Başka mağazanın ürünlerine uygulanmaz.
3. Siparişte indirim müşteri ve mağaza detayında görünür. Aynı müşteri ikinci kez kullanamaz
   (kişi başı 1); sipariş iptal edilirse hak geri döner.

### 5. Rol ayrımı

1. `calisan@donanex.test` ile gir (aynı mağaza).
2. Ürün ve siparişlere erişir; **Mağaza ayarları** ve **Çalışanlar** sekmeleri yoktur.
3. Adres çubuğundan `/magaza/.../ayarlar` adresine gitmeyi dene: sunucu da reddeder (403).
   Arayüzdeki gizleme kolaylık içindir, denetim sunucudadır.

### 6. Mağazalar arası yalıtım

1. `oyuncu@donanex.test` ile gir, adres çubuğuna diğer mağazanın kimliğini yaz.
2. Sunucu 403 döner. Mağaza rolü **yalnızca kendi mağazasında** geçerlidir.

### 7. Yönetim paneli — mağaza başvurusu onayı

1. Müşteri hesabıyla "Mağaza aç" başvurusu gönder.
2. Yönetici hesabıyla gir: Mağazalar → başvuru **beklemede** listelenir.
3. Onayla. Başvuran kullanıcı o mağazanın sahibi rolünü kazanır.
4. Mailpit: başvurana onay e-postası gitmiş.
5. Başvuran tekrar giriş yapınca menüde mağaza paneli vardır — **jeton süresini beklemeden**
   (izinler jetona gömülü değildir, her istekte çözülür).

### 8. Güvenlik gösterimi

| Ne denenir | Ne olur |
|---|---|
| Başka kullanıcının sipariş numarasıyla `/api/orders/<id>` | 404 — "yok" ile "senin değil" aynı yanıt |
| Takip kodu olmadan misafir siparişini açmak | 404 |
| Hatalı parolayla üst üste giriş | 429, bir süre kilit |
| Tarayıcı konsolundan `localStorage` | Jeton yoktur; yalnızca bellekte |
| Sekme kapat-aç | Oturum sürer (HttpOnly yenileme çerezi) |
| Parolayı değiştir | Diğer tarayıcıdaki oturum düşer |

### 9. Günlükler ve kuyruk

- **Seq** (8092): her istek yapılandırılmış olarak; `RequestId` ile bir isteğin tüm izi.
  Hata varsa yığın izi burada — kullanıcıya gösterilen yanıtta değil.
- **RabbitMQ** (8094): `donanex.events` exchange'i, `email` kuyruğu. Sipariş verince mesaj akışı görünür.
- Olaylar önce `outbox_messages` tablosuna, veriyle **aynı transaction'da** yazılır. Kuyruğu
  durdurup sipariş verirsen olay kaybolmaz; kuyruk dönünce gönderilir.


### 10. Tema, CSV ve görsel yükleme

1. Üst menüde sepet ikonunun yanındaki ay/güneş düğmesine bas: site koyu temaya geçer.
   Sayfayı yenile — tercih korunur. Başka bir sayfaya git, panellere gir: her yerde geçerli.
2. Mağaza panelinde **Ürünler → CSV ile aktar**: örnek şablonu indir, bir satırın fiyatını
   bilerek boz, dosyayı seç. Önizlemede bozuk satır kırmızı işaretlenir ve gönderilmez.
3. **Ürünler → Yeni ürün**: Görsel alanından bir PNG seç. Yüklenir, adres alanı kendiliğinden
   dolar, önizleme görünür. Bir `.txt` dosyasının adını `.png` yapıp denersen reddedilir —
   tür baytlardan doğrulanıyor.

## Demoyu sıfırlama

```bash
docker compose down -v        # veritabanı dahil her şeyi siler
docker compose up -d --build  # demo verisi yeniden yazılır
```

> `down -v` yeni bir yönetici parolası üretir; `/app/var/bootstrap-admin.txt` dosyasını tekrar okuyun.

## Demo neden üretim ayarında çalışmaz

`SEED_DEMO_DATA=true`, `PAYMENTS_MODE=simulated` ve `COOKIE_SECURE=false` değerleri
`NODE_ENV=production` iken config doğrulamasından **geçmez**; sunucu açılmaz. Demo bu yüzden
`NODE_ENV=development` ile çalışır. Üretime almadan önce yapılacaklar:
[SECURITY.md](../security/hardening.md#canlıya-almadan-önce).
