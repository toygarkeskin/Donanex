# Yedekleme ve geri dönüş

Veri iki ayrı yerde duruyor ve ikisi de kaybolabilir:

| Ne | Nerede | Kaybedilirse |
| --- | --- | --- |
| Veritabanı | `db-data` volume'u | Ürünler, siparişler, kullanıcılar, destek talepleri |
| Yüklenen görseller | `uploads` volume'u | Ürün fotoğrafları (veritabanındaki yollar boşa çıkar) |

Bu yüzden yedek iki dosya hâlinde alınıyor. Yalnızca veritabanını yedeklemek,
geri dönüldüğünde **ürünleri olup fotoğrafları olmayan** bir katalog bırakırdı.

## Yedek almak

```bash
node scripts/yedek-al.js
```

`yedekler/` altına iki **şifreli** dosya yazar (AES-256-GCM):

```
yedekler/donanex-2026-11-08T21-13-15.sql.gz.enc             # veritabanı dökümü
yedekler/donanex-2026-11-08T21-13-15-gorseller.tar.gz.enc   # uploads volume'u (destek talebi ekleri dahil)
```

**Yedek anahtarı.** İlk yedekte `~/.donanex/yedek-anahtari` dosyası üretilir; yalnızca sahibi okuyabilir.
Başka yer için `YEDEK_ANAHTAR_DOSYASI` ya da doğrudan `YEDEK_ANAHTARI` (base64, 32 bayt) verin. Anahtarı
yedeklerden **ayrı** bir yerde (parola yöneticisi, gizli kasa) saklayın: yedekler başka diske kopyalanınca
anahtar onlarla gitmemeli. **Anahtarsız şifreli yedek açılamaz.** Şifresiz yedek için `--sifresiz` var ama
önerilmez. Eski şifresiz yedekler okunmaya devam eder.

`pg_dump` konteynerin **içinde** çalışır; kullanıcı adını ve veritabanı adını
oradaki ortam değişkenlerinden okur, böylece `.env` bilgisayarda okunmaz.

Varsayılan olarak en yeni **7** yedek tutulur, eskiler silinir (disk dolmasın).
Değiştirmek için: `node scripts/yedek-al.js --sakla 14`

`yedekler/` klasörü `.gitignore`'da — yedekler gerçek veri içerir, depoya girmez.

## Yedeği denemek (önerilen)

Denenmemiş yedek, yedek sayılmaz. Bu komut yedeği **ayrı** bir veritabanına
yükler, içindekileri sayar ve o veritabanını siler. Canlı veriye dokunmaz:

```bash
node scripts/yedek-geri-yukle.js --deneme
```

```
Yedek: yedekler\donanex-2026-11-08T21-13-15.sql.gz (0.20 MB açılmış)
Deneme başarılı. Yedekteki içerik:
  urun=33 siparis=5 kullanici=9
Deneme veritabanı silindi. Canlı veriye dokunulmadı.
```

Çıkan sayılar canlı sistemdekilerle aynı olmalı.

## Otomatik geri yükleme testi (her CI koşusu)

`backend/tests/integration/backup.test.ts` yukarıdaki denemenin daha sıkısını
her testte yapıyor: test veritabanından `yedek-al.js` ile **aynı biçimde**
(düz `pg_dump`, gzip) yedek alır, ayrı bir veritabanına `psql` ile yükler ve

- **her tablonun** satır sayısını kaynakla karşılaştırır,
- şemayı (tablolar, kısıtlar, indeksler, diziler) birebir karşılaştırır,
- sipariş / iade / garanti numarası sayaçlarının kaldığı yerden devam ettiğini doğrular,
- uygulamayı geri yüklenen veritabanıyla kurar: katalog aynı okunur, demo
  parolasıyla giriş doğrulanır (parola özetleri bozulmamış).

Yeni bir göç yedekten dönülemeyen bir şey eklerse (ör. yedekte olmayan bir
uzantı) bu test düşer ve değişiklik birleşmeden önce görülür.

## Gerçekten geri dönmek

**Bu işlem veri siler:** hedef veritabanının şeması düşürülür ve yedekteki
hâliyle yeniden kurulur. Yedekten sonra girilen her şey gider. Bu yüzden
`--onayla` olmadan çalışmaz. Silme ve yükleme tek işlemdir: hata çıkarsa ya da bağlantı koparsa eski veri olduğu gibi
kalır; bozuk veya yarım yedek veritabanına dokunmadan reddedilir (`scripts/yedek-geri-yukle.test.js`).

```bash
node scripts/yedek-geri-yukle.js yedekler/donanex-2026-11-08T21-13-15.sql.gz.enc --onayla
```

Görseller ayrı dosyada; **aynı damgalı** tarball'ı önce çözüp sonra açmak gerekir:

```bash
node scripts/yedek-coz.js yedekler/donanex-2026-11-08T21-13-15-gorseller.tar.gz.enc
docker compose exec -T api sh -c 'tar -xz -C /app/var' < yedekler/donanex-2026-11-08T21-13-15-gorseller.tar.gz
```

Çözülmüş dosyayı iş bitince silin.

Geri yükledikten sonra API'yi yeniden başlatın (önbellek eski veriyi tutuyor olabilir):

```bash
docker compose restart api
```

## Otomatik yedek (önerilen)

`docker compose up -d` ile `yedek` servisi de açılır. Açılışta bir yedek alır, sonra **her 24 saatte bir**
tekrarlar; en yeni 7'si saklanır. Biçim elle alınanla aynıdır (şifreli `.enc`, `yedekler/` klasörüne), yani
`node scripts/yedek-geri-yukle.js --deneme` bu yedekleri doğrudan dener.

- Yedek alınamazsa 1, 2, 5 ve 15 dakika sonra, ardından saatte bir yeniden denenir. Docker kendiliğinden açılınca servis
  veritabanından önce kalkabilir; ilk denemenin düşmesi bu yüzden olağandır.
- Anahtar bilgisayardaki `~/.donanex/yedek-anahtari` dosyasından **salt okunur** bağlanır. Dosya yoksa servis şifresiz
  yedek almaz; günlüğe uyarı yazar ve yeniden dener. İlk anahtarı `node scripts/yedek-al.js` üretir.
- Ayarlar (`.env`): `YEDEK_ARALIK_SAAT` (24), `YEDEK_SAKLA` (7), `YEDEK_ANAHTAR_KLASORU` (anahtar başka yerdeyse).
- Yazılan dosya geri okunup açılır; dökümle aynı değilse yedek başarısız sayılır.
- Son durum yönetim panelindeki **Sistem** sayfasında görünür (`job_runs` tablosu). Yedek art arda 3 kez alınamaz ya da
  iki aralık + 15 dakika boyunca hiç başarılamazsa sistem yöneticilerine e-posta ve bildirim gider.
- Ayrıntılı günlük: `docker compose logs yedek`.

## Düzenli çalıştırmak (Docker dışında)

Elle alınan yedek, alınmayı unutulan yedektir. Windows'ta Görev Zamanlayıcı
(Task Scheduler) ile günlük bir görev:

```
Program : node
Bağımsız değişkenler : scripts/yedek-al.js
Başlangıç konumu : <proje klasörü>
```

Linux sunucuda crontab ile her gece 03:00:

```
0 3 * * * cd /srv/donanex && /usr/bin/node scripts/yedek-al.js >> /var/log/donanex-yedek.log 2>&1
```

## Bunun kapsamadığı şey

Yedekler **aynı makinede** duruyor. Disk ölürse yedekler de ölür. Gerçek
kullanımda `yedekler/` klasörünün başka bir yere (harici disk, nesne depolama,
başka sunucu) kopyalanması gerekir — bu betikler onu yapmaz, çünkü nereye
kopyalanacağı dağıtım kararı.

## Sürüm geri alma (rollback)

Kod tarafında ayrı bir araç yok, gerek de yok: üç dalın (`test` → `uat` →
`main`) geçmişi düz, yani bir sürüm geri dönmek önceki commit'i çıkarıp
yeniden kurmak demek:

```bash
git checkout <önceki-commit>
docker compose up -d --build
```

Veritabanı şeması sıralı göç dosyalarıyla ilerliyor (`001` … `013`).
Şema değiştiren bir sürümden geri dönüş yolu, yukarıdaki veritabanı
yedeğidir — "down" göçü yazmak değil. Down göçleri çoğu zaman yazıldıkları
gibi çalışmaz (silinen bir kolonun verisi geri gelmez), yedek ise gelir.
