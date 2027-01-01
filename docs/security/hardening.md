# Güvenlik

## Alınan önlemler

Her satırdaki "nerede sınanıyor" sütunu, önlemin bir testle korunduğunu gösterir; kod değişince
test kırılır.

| Risk | Önlem | Nerede sınanıyor |
|---|---|---|
| Başkasının siparişine erişim (IDOR) | Sahiplik sorgunun parçasıdır; "başkasının" ile "olmayan" aynı 404'ü döner | entegrasyon |
| Misafir siparişinin ele geçirilmesi | Ödeme ve görüntüleme takip kodu ister; kodun yalnızca HMAC özeti saklanır | entegrasyon |
| Mağazalar arası veri sızması | Her uç `{ storeId }` kapsamıyla yetki sorar; sorgular `store_id` ile sınırlıdır | entegrasyon, birim |
| Yetki yükseltme | Mağazaya bağlı rol sistem geneli izni veremez | birim (`AccessPolicy`) |
| Fiyat oynaması | Tutar sunucuda hesaplanır; istemciden gelen fiyat ve toplam yok sayılır | entegrasyon |
| Fazla satış (overselling) | `SELECT … FOR UPDATE` ile satır kilidi, tek transaction | entegrasyon (10 eş zamanlı istek) |
| **Transaction sızması** | Açık transaction `AsyncLocalStorage`'da; istekler birbirinin transaction'ını kullanamaz | entegrasyon |
| Stok kilitleme suistimali | Sipariş hız sınırı; ödenmeyen sipariş süre sonunda iptal edilir, stok iade edilir | birim, entegrasyon |
| SQL enjeksiyonu | Yalnızca parametreli sorgu; `LIKE` jokerleri kaçırılır; kimlikler UUID doğrulamasından geçer | entegrasyon |
| XSS | Vue varsayılan olarak kaçırır; `v-html` hiç kullanılmaz; katı CSP (`script-src 'self'`) | tarayıcı denetimi |
| CSRF | `SameSite` çerezler + durum değiştiren isteklerde `Origin` / `Sec-Fetch-Site` denetimi | entegrasyon |
| Jeton çalınması | 15 dk erişim jetonu; yenileme jetonu HttpOnly çerezde; döndürmeli yenileme + aile iptali | entegrasyon |
| Yetkilendirme kodu çalınması | PKCE S256 **zorunlu**; kod tek kullanımlık ve doğrulamadan önce tüketilir | entegrasyon |
| Açık yönlendirme | `redirect_uri` **tam eşleşme**; doğrulanmadan hiçbir yönlendirme yapılmaz | birim, entegrasyon |
| Jeton sahteciliği | RS256 sabit; `alg: none` ve HMAC'e düşürme reddedilir; `iss`/`aud`/`exp` denetlenir | birim |
| Yetki değişiminin gecikmesi | İzinler jetona gömülmez, her istekte çözülür; değişimde önbellek silinir | entegrasyon |
| Parola çalınması | scrypt (N=2^16, r=8, p=2), kullanıcıya özel tuz, girişte otomatik yükseltme | birim |
| Kaba kuvvet | Uç başına ayrı Redis önekli hız sınırı; başarılı giriş sayılmaz; nginx istek sınırı | entegrasyon |
| Hesap sayımı | Giriş ve parola sıfırlama kayıtlı e-postayı ele vermez; aynı süre, aynı yanıt | entegrasyon |
| Oturum devamlılığı | Parola değişimi diğer oturumları düşürür; çıkış sunucuda iptal eder | entegrasyon |
| Askıya alınan hesap | Oturumlar kapatılır, erişim anında kesilir | entegrasyon |
| Sıfırlama jetonunun sızması | Jeton adresin `#` kısmında taşınır — günlüklere ve `Referer`'a düşmez; tek kullanımlık, 30 dk | entegrasyon |
| Yüklenen dosyanın zararlı olması | Tür baytlardan doğrulanır (başlıktan değil), ad sunucuda üretilir, 2 MB sınırı, SVG kabul edilmez | entegrasyon |
| Yüklenen görselin yol çıkışı | Ad kalıbı sabittir; kalıba uymayan ad diske hiç gitmez | entegrasyon |
| Zararlı ürün görseli | Yalnızca `/images/…` ya da `https://`; `javascript:`, `data:`, yol çıkışı reddedilir | birim, entegrasyon |
| Zararlı kargo bağlantısı | Yalnızca `http`/`https` | birim |
| Hata ayrıntısının sızması | Beklenmeyen hatalarda yığın izi ve SQL gizlenir; istek numarasıyla günlüğe yazılır | entegrasyon |
| Günlükten kişisel veri sızması | Sorgu dizesi ve gövde yazılmaz; mesaj içeriği günlüğe girmez | kod |
| HTTP düz metin trafiği | Üretim katmanında Caddy TLS sonlandırır, 80 → 443 yönlendirir, HSTS ekler | manuel |
| Konteyner kaçışı | Root olmayan kullanıcı, salt okunur dosya sistemi, tüm capability'ler kaldırıldı, `no-new-privileges` | manuel |
| Veritabanına dışarıdan erişim | `data` ağı `internal`; DB, Redis ve kuyruk dışarı açılmaz | manuel |
| Gizli değerlerin sızması | `.env` git ve imaj dışında; zayıf ayarlarla sunucu başlamaz | birim (config) |

## Katı CSP

```text
default-src 'none'; script-src 'self'; style-src 'self' 'unsafe-inline';
font-src 'self' data:; img-src 'self' data: blob: https:; connect-src 'self';
form-action 'self'; base-uri 'none'; frame-ancestors 'none'
```

Satır içi script yoktur. `style-src 'unsafe-inline'` Vue'nun `:style` bağlamaları için gereklidir;
script çalıştırmaya izin vermez.

## Canlıya almadan önce

1. **HTTPS zorunlu.** Hazır: `docker-compose.prod.yml` + `Caddyfile` önüne Caddy koyar, sertifikayı
   Let's Encrypt'ten kendisi alır ve yeniler; 80 → 443 yönlendirmesi ve HSTS otomatiktir.
   `.env.production.example` dosyasını örnek alın (`DOMAIN`, `ACME_EMAIL`, `COOKIE_SECURE=true`,
   `PUBLIC_URL=https://…`). Sizin yapmanız gereken: alan adını almak, DNS A kaydını sunucuya
   yöneltmek, 80 ve 443 portlarını açmak.

   ```bash
   docker compose -f docker-compose.yml -f docker-compose.prod.yml up -d --build
   ```

   Bu katmanda web konteynerinin kendi portu kapanır ve gözlem arayüzleri (Seq, RabbitMQ)
   dışarı hiç açılmaz — onlara SSH tüneliyle erişilir. Mailpit başlatılmaz; `SMTP_*` değerleri gerçek
   sağlayıcıyı göstermelidir ([email.md](../operations/email.md)).
2. **Gerçek ödeme sağlayıcısı bağlayın**, `PAYMENTS_MODE` değerini benzetimden çıkarın.
   Benzetim açıkken, bir siparişin takip kodunu bilen herkes onu "ödendi" yapabilir.
3. `SEED_DEMO_DATA=false` ve `DEMO_LOGIN=false` yapın, demo hesaplarını silin.
4. **Tüm gizli değerleri yenileyin:** veritabanı, `TOKEN_PEPPER`, JWT anahtar çifti, RabbitMQ, SMTP.
5. **Yedeği zamanlanmış hâle getirin.** `node scripts/yedek-al.js` hem `db-data` hem `uploads`
   volume'ünü yedekler ve `node scripts/yedek-geri-yukle.js --deneme` yedeğin geri
   yüklenebildiğini canlı veriye dokunmadan doğrular ([backup.md](../operations/backup.md)). Betikler
   kendiliğinden çalışmaz: günlük bir görev kurulmalı ve **`yedekler/` klasörü başka bir makineye
   kopyalanmalı** — şu an yedekler korudukları diskin üstünde duruyor.
6. Seq ve RabbitMQ arayüzlerine erişimi kısıtlayın (şu an yalnızca `127.0.0.1`'e açık).
7. **Yüklenen görseller `uploads` volume'unda durur.** Yedeğe dahil (madde 5), ama dosyalar
   silinen ürünle birlikte temizlenmez — disk zamanla birikir, periyodik bir temizlik işi gerekir.

## Güvenlik denetimi (Aralık 2026)

Yayın öncesi tam tarama: kod, git geçmişi, yetki, başlıklar, bağımlılıklar. Karar 71.
Hiçbir anahtar silinmedi/iptal edilmedi; hiçbir üretim verisine dokunulmadı.

| # | Önem | Bulgu | Durum |
|---|---|---|---|
| 1 | **Yüksek** | Üretimde nginx, Caddy'nin arkasında `$remote_addr` olarak Caddy konteynerini görüyordu: tüm ziyaretçiler tek IP sayılır, API hız sınırları (giriş 10 hatalı deneme/15 dk dahil) ve nginx `limit_req` herkes için tek kova olur. Tek kişi girişi herkese kilitleyebilir (hizmet engelleme); IP'ye göre kaba kuvvet izolasyonu da çalışmaz. | **Düzeltildi** — `frontend/nginx/default.conf` `real_ip_header X-Real-IP` (yalnız Docker özel ağları); test `tests/unit/denetim.test.ts` |
| 2 | Düşük | `ListUsers` handler'ı yetkiyi yalnızca rotada denetliyordu; diğer yönetim uçlarının ikinci kat `assertCan` deseni eksikti. | **Düzeltildi** — `user:read` handler'da da istenir; test aynı dosyada |
| 3 | Orta | İstek sınırı yalnızca IP'ye göre; hesap başına kilit yok (dağıtık IP'lerden tek hesaba yavaş deneme). Parolalar scrypt, e-posta kodu/passkey var. | Öneri — hesap başına gecikme/kilit ayrı bir tasarım |
| 4 | Orta | 2FA zorunlu değil; yönetici hesabı için de değil. | Öneri — yönetici rolüne passkey/kod zorunluluğu |
| 5 | Düşük | `bootstrap-admin.txt` ilk yönetici parolasını düz metin yazar (0600 izinli, konteyner içi). | Kabul — dosya okunup silinmeli (manuel) |
| 6 | Düşük | Geliştirmede web portu doğrudan açıkken `X-Real-IP` taklit edilebilir (üretimde port kapalı, Caddy başlığı kendisi yazar). | Kabul — yalnızca yerel |
| 7 | Bilgi | CSP `style-src 'unsafe-inline'` (Vue `:style`) ve `img-src https:`; script çalıştırmaya izin vermez. | Kabul |
| 8 | Bilgi | `originGuard`, `Origin` ve `Sec-Fetch-Site` olmayan istekleri geçirir (tarayıcı dışı istemciler). Kimlik Bearer jetonla, yenileme çerezi `SameSite=Strict` olduğundan CSRF açığı yok. | Kabul |

**Temiz çıkanlar:** git geçmişinde `.env`/anahtar dosyası yok (yalnız `*.example`), gizli değer deseni eşleşmesi yok
(tek eşleşme test dizgesi); istemci paketinde yalnızca `VITE_API_BASE` var; `v-html`/`innerHTML`/`eval` kullanılmıyor;
SQL'de dize birleştirme yok (parametreli); CORS açılmamış (aynı kaynak); `npm audit` backend ve frontend 0 açık;
yazma sorguları `store_id`/`user_id` ile kapsamlı, paket/sipariş işlemleri `lockPackageForStore` ve `assertCan` ile;
webhook imzası sabit zamanlı karşılaştırılıyor; ekler `attachment` + `nosniff` + `sandbox` CSP ile sunuluyor;
parola sıfırlama tek kullanımlık, başarıda tüm oturumlar düşer.

**Yeni yüzeyler (medya, içerik yönetimi, iyzico pazaryeri) — bulgu yok:**
- Yönetim uçlarının tamamı `requireAuth` + uç başına `requirePermission` ister; medya uçları `media:*` izniyle,
  mağaza kapsamında `:storeId` ile sınırlıdır; yükleme gövdesi yalnızca `image/png|jpeg|webp`, tür baytlardan
  doğrulanır, SVG kabul edilmez, 6 MB gövde ve yükleme başına hız sınırı vardır.
- Banner bağlantısı yalnızca site içi yol (`requireInternalPath`), görseller yalnızca yüklenmiş dosya
  (`requireUploadedImage`) olabilir; `javascript:`/`data:` girmez. Bilgi sayfaları düz yazıdır ve arayüz
  `v-html` kullanmaz, bu yüzden betik/etiket enjeksiyonu yolu yoktur.
- Ödeme hesabı: IBAN, TCKN ve VKN **saklanmaz, denetim kaydına yazılmaz**; doğrulanıp yalnızca iyzico'ya gönderilir,
  veritabanında yalnızca alt üye anahtarı, hesap türü ve IBAN'ın son 4 hanesi durur. Mağaza okuma modeli
  alt üye anahtarını dışarı vermez (yalnızca "kayıtlı mı" bilgisi). Kayıt bir kez yapılır (çifte kayıt 409).

**Manuel işlem gerektirenler (yapılmadı):**
- Üretim sırlarını yeni üretmek (bkz. "Canlıya almadan önce" madde 4): bu depoda sızmış anahtar bulunmadı; yine de
  geliştirmede kullanılan `JWT_*`, `TOKEN_PEPPER`, `DB_PASSWORD`, `RABBITMQ_PASSWORD`, `DATA_ENCRYPTION_KEYS` üretime taşınmamalı.
- `IYZICO_*` anahtarları yalnızca sunucu `.env`'inde tutulur; sandbox'tan canlıya geçerken yenisi alınır.
- `SEED_DEMO_DATA=false`, demo hesaplarının (`Donanex2026Demo`) silinmesi, `bootstrap-admin.txt`'in okunup silinmesi.
- Üretimde `PAYMENTS_MODE` benzetimden çıkarılmalı; Caddy üzerinden `DOMAIN`/`COOKIE_SECURE=true` doğrulanmalı.

## Bilinen sınırlar

Bunlar bilinçli olarak kapsam dışında bırakıldı; bir saldırı yüzeyi değil, eksik özelliktir.

- **E-posta doğrulaması zorunlu değil.** Doğrulama bağlantısı gönderilir ama doğrulanmamış hesap da
  alışveriş yapabilir. Kayıt ucu "bu e-posta zaten kayıtlı" der — bu, hesabın varlığını ele verir;
  kayıt formunda kullanıcının bunu bilmesi gerektiği için kabul edildi ve hız sınırıyla korunuyor.
- **İki adımlı doğrulama isteğe bağlıdır.** E-posta kodu, doğrulama uygulaması, passkey ve kurtarma kodları çalışır; ama hiçbir rol için zorunlu değildir (bkz. yukarıdaki 4. madde).
- **Rol kataloğu koddan gelir.** Arayüzden yeni rol/izin tanımlanamaz; değişiklik için dağıtım gerekir.
- **Denetim kaydı arayüzden görüntülenemez.** `audit_log` tablosu dolar ama ekranı yoktur.
- **Ödeme sağlayıcısı doğrulanmadı.** İade, komisyon ve hakediş akışları vardır; iyzico bağlantısı yalnızca
  sahte sunucuyla test edildi.
- **Hukuki metinler yok.** KVKK aydınlatma metni, mesafeli satış sözleşmesi, iade koşulları
  işletmeden gelmelidir.
- **KVKK: erişim ve silme.** Kişi verisinin dökümünü Ayarlar → Verilerim'den indirir, hesabını
  Ayarlar → Hesabımı sil'den siler. Silmede kişisel veri hemen silinir/anonimleşir; mali kayıtlar
  (sipariş tutarları, ödemeler, iadeler) 10 yıl saklanır (`users.purge_after`). Süre sonunda worker
  bu kayıtları kalıcı olarak siler (`purge-expired-accounts`, ilk süre 2036'da doluyor; ADR-0106). Yedekler ve
  destek yazışmaları bunun dışındadır. Bu teknik araçlar KVKK'ya uyumu tek başına sağlamaz; hukuki inceleme önerilir.
- **Tek dil.** Arayüz yalnızca Türkçedir.

## Güvenlik açığı bildirimi

Bir açık bulursanız genel bir issue açmadan önce depo sahibine özel olarak bildirin.
