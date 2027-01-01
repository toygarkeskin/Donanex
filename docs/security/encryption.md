# Veri şifreleme

## Ne şifreleniyor

| Veri | Nerede | Nasıl |
| --- | --- | --- |
| Kullanıcı telefonu | `users.phone` | Alan düzeyinde AES-256-GCM |
| Adres defteri: ad soyad, telefon, açık adres, posta kodu | `user_addresses` | Alan düzeyinde AES-256-GCM |
| Sipariş iletişim telefonu | `orders.contact_phone` | Alan düzeyinde AES-256-GCM |
| Sipariş teslimat adresi (tamamı) | `orders.shipping_address` | JSON tek parça, `{ "enc": "…" }` |
| Veritabanı ve görsel yedekleri | `yedekler/*.enc` | Dosya düzeyinde AES-256-GCM |
| Taşınırken | HTTPS (Caddy, TLS 1.3 dahil) | Üretim yapılandırması |

**Şifrelenmeyenler ve nedenleri:**
- E-posta: girişte adresle arama yapılıyor.
- Sipariş iletişim adı: mağaza ve yönetim listelerinde aranıyor.
- İl ve ilçe: düşük hassasiyetli, raporlamada kullanılabilir.
- Parolalar ve jetonlar: zaten tek yönlü özet olarak saklanıyor (scrypt / HMAC), şifrelemeye gerek yok.

Şifreli alanlar veritabanında aranamaz. Tek istisna telefondur: `users.phone_bidx` ve `orders.contact_phone_bidx`
sütunları numaranın gizli anahtarlı özetini (HMAC-SHA256, **kör indeks**) tutar. Yönetim panelinde kullanıcı ve sipariş
**tam** numarayla bulunur; numaranın parçasıyla arama yoktur. Özet, anahtar olmadan numaraya çevrilemez; ama aynı numaralı
satırlar aynı özeti taşır. Mevcut satırlar ve anahtar değişimi sonrası özetler uygulama açılışında kendiliğinden yazılır.

## Biçim

```
enc:<anahtar sürümü>:<IV>.<GCM etiketi>.<şifreli metin>      (base64url)
```

- **IV:** Her yazımda rastgele 12 bayt. Aynı telefon iki kez aynı çıktıyı vermez.
- **GCM etiketi:** Veritabanında oynanmış değer çözülmez, hata verir.
- **Ek doğrulanmış veri (AAD):** `tablo.sütun` adı. Bir sütunun şifreli değeri başka sütuna kopyalanırsa çözülmez.
- **Kod:** `backend/src/infrastructure/security/FieldCipher.ts`. Node'un yerleşik `crypto` modülü kullanılıyor; algoritma
  elle yazılmadı.

Şifreleme ve çözme yalnızca depolarda ve okuma modellerinde yapılıyor; uygulama katmanı düz değer görüyor.
"enc:" ile başlamayan değer (şifreleme öncesinden kalan düz veri) olduğu gibi okunuyor.

## Anahtarlar

`DATA_ENCRYPTION_KEYS=v1:<base64 32 bayt>[,v0:<eski anahtar>]` — listenin **ilki** yeni yazımlarda kullanılır,
diğerleri yalnızca eski değerleri okumak için durur.

- **Üretimde zorunlu.** Yoksa ya da biçimi bozuksa sunucu açılmaz. `node backend/scripts/generate-env.js` üretir.
- **Geliştirme ve testte:** Boşsa `TOKEN_PEPPER`'dan HKDF ile türetilen bir `dev` anahtarı kullanılır.
- **Anahtar veritabanında değil;** ortam değişkeninde ya da gizli yönetim servisinde durur. Veri ile anahtar ayrı yerde.
  Anahtar kaybedilirse şifreli alanlar **açılamaz**: üretim anahtarını parola yöneticisinde ya da gizli kasada ayrıca
  saklayın.

### Anahtar yenileme

1. Yeni anahtar üretin:

   ```bash
   node -e "console.log(require('crypto').randomBytes(32).toString('base64'))"
   ```

2. Listenin başına ekleyin: `DATA_ENCRYPTION_KEYS=v2:<yeni>,v1:<eski>`.
3. API'yi yeniden başlatın. Açılışta `rekeyEncryptedFields` eski anahtarla şifreli (ve düz kalmış) her değeri yeni
   anahtarla yeniden yazar. İşlem 200'lük gruplarla ve "değer hâlâ okuduğum gibiyse yaz" koşuluyla yapılır; o sırada
   gelen yeni yazımları ezmez. Günlükte "Şifreli alanlar etkin anahtara taşındı" satırı sayıları verir.
4. Bir sonraki sürümde eski anahtarı listeden çıkarın. Erken çıkarılırsa API, çözülemeyen değerde açık bir hata verir
   ("anahtar bulunamadı (sürüm v1)").

### KMS / HSM

Anahtar şu an ortam değişkeninden okunuyor. KMS'e geçişte yalnızca anahtarın **nereden** okunduğu değişir
(`FieldCipher.fromSpec` yerine KMS'ten alınan anahtar ya da zarf şifreleme ile açılan veri anahtarı). Biçim, sürümleme
ve yenileme aynı kalır. Bu geçiş bir sağlayıcı kararı gerektirdiği için yapılmadı.

## Geri dönüş

Şifrelemeyi kaldırmak gerekirse:
- Sütunlar `TEXT` kalabilir (göç 016 yalnızca genişletir).
- Değerleri düz hâle döndürmek için aynı betik ters yönde (çöz ve düz yaz) çalıştırılmalı; bu betik eklenmedi, çünkü
  normal işleyişte gerekmiyor.
- En güvenli dönüş, şifreleme öncesi alınmış bir yedekten geri yüklemedir.

## Sınırlar

- Uygulama sunucusu anahtarı bellekte tutar: sunucunun kendisi ele geçirilirse veri çözülebilir. Şifreleme, veritabanı
  dosyalarının, yedeklerin ya da salt okunur bir veritabanı erişiminin sızması durumunu kapsar.
- Bu belge teknik kontrolü anlatır; KVKK uyumu hukuki değerlendirme gerektirir.
