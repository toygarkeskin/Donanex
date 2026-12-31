# Ödeme (iyzico)

Donanex gerçek ödemeyi iyzico'nun **ödeme formu** (Checkout Form) ile alır. Kart bilgisi Donanex'e hiç
gelmez: müşteri iyzico'nun sayfasında öder, Donanex kart numarası görmez ve saklamaz (PCI DSS kapsamı
ödeme sayfasının sahibi iyzico'dadır).

## Akış

1. Müşteri siparişi verir, ödeme sayfasında **Kartla öde**ye basar.
   `POST /api/orders/:orderId/checkout-form`: sipariş sahibi (hesap ya da takip kodu) doğrulanır; tutar ve
   kalemler sunucuda siparişten kurulur (kalem tutarı kupon indirimi düşülmüş satır tutarı; kalemlerin toplamı
   sipariş toplamına eşit olmalı). Bir **ödeme denemesi** açılır; iyzico'nun verdiği token'ın yalnızca özeti
   saklanır. Tarayıcı iyzico'nun sayfasına gider.
2. iyzico tarayıcıyı `POST /api/payments/iyzico/callback` adresine token ile döndürür. Token bizim açtığımız
   bir denemeye ait değilse reddedilir. Sonuç token ile iyzico'ya **sunucudan sorulur**
   (`/payment/iyzipos/checkoutform/auth/ecom/detail`); şunlar eşleşmeden sipariş ödendi sayılmaz:
   sepet = sipariş, konuşma = deneme, tahsil edilen tutar = sipariş toplamı. Müşteri
   `/odeme/:orderId?sonuc=odendi|inceleme|bekliyor|basarisiz|hata` sayfasına döner.
3. iyzico ayrıca `POST /api/payments/iyzico/webhook` bildirimi gönderir (özellikle inceleme sonuçları için).
   İmza (`X-IYZ-SIGNATURE-V3`), 2 saatlik zaman toleransı ve tekrar kaydı denetlenir; sonuç yine iyzico'ya
   sorulur.

**Tekrar ve sıra:** geri dönüş ve webhook aynı işi yapar ve tekrarlanabilir; aynı iyzico ödemesi iki kez
"başarılı" yazılamaz (veritabanında tekil dizin). Ödendi olan sipariş geri alınmaz.

**Sonuçlar:**
- Kart reddi: başarısız ödeme kaydı yazılır, sipariş açık kalır; müşteri başka kartla yeniden dener.
- Ara adım (ör. 3D Secure sürüyor): hiçbir şey yazılmaz, sonraki geri dönüş ya da webhook karar verir.
- Başarısız deneme kilit değildir: iyzico aynı token için sonradan "ödendi" derse sipariş ödenir (ya da artık
  ödeme beklemiyorsa sahipsiz ödeme olarak kaydedilir).
- iyzico incelemesi (`fraudStatus = 0`): sipariş en çok 72 saat açık kalır; sonuç webhook ile gelir. Süre
  denemenin açılışından sayılır. Sonuç gelmezse sipariş iptal edilir, stok geri döner; mutabakat
  `payment_review_unresolved` gösterir (para çekilmiş olabilir, iyzico panelinden bakılır).
- Tutar ya da sepet uyuşmazlığı: ödendi sayılmaz, `payment.mismatch` denetim kaydı ve sistem hatası yazılır.
- Para alındı ama sipariş artık ödeme beklemiyor (iki sekmede iki ödeme ya da süresi dolup iptal edilmiş
  sipariş): bu **fazla ödemenin tamamı** iade kuyruğuna girer, müşteri `sonuc=iade` sayfasını görür. Kayıt
  ödemeye bağlıdır (`provider_refunds.payment_id`, ödeme başına en çok bir): satış iadesi değildir, satış,
  komisyon, puan ve hakediş hesabına girmez.

Ödeme sayfası açıkken (deneme 1 saatten yeni) ya da iyzico incelemesinin ilk 72 saatinde sipariş süre dolumunda iptal
edilmez.

## İadeler

İade kaydı (`refunds`) Donanex'te her zaman aynı akışlarla yazılır: iade talebi, ödenmiş paketin iptali,
garanti ve elle "iade edildi". Sipariş gerçek sağlayıcıyla ödendiyse veritabanı tetikleyicisi iadeyi
**sağlayıcıya iletilecek** olarak işaretler (`provider_refunds`); iade yazan hiçbir akış bunu unutamaz.
Benzetimle ödenmiş siparişlerin iadesi iletilmez.

Worker 5 dakikada bir bekleyenleri iletir (`POST /payment/refund`, kalem işlem numarası + tutar):
- Tutar, iadenin ilgili olduğu kalemlere dağıtılır: iade talebinde talebin ürünleri, garantide talebin
  ürünü, iptal ve elle iadede paketin tüm kalemleri. Bir kaleme ödenenden fazlası gönderilmez. Yer yetmezse
  iade gönderilmez, incelemeye düşer.
- **Çift iade yok:** her çağrıdan önce parça `sent` olarak kaydedilir. Sonucu bilinmeyen çağrı
  (zaman aşımı, bozuk ya da belirsiz yanıt) yeniden gönderilmez ve iade hemen `needs_review` olur; işlem yarıda
  kesildiyse 10 dakika sonra. Panelde iade yoksa yönetici iadeyi oradan yapıp "tamamlandı" işaretler.
- Sağlayıcı açıkça reddederse ya da bağlantı hiç kurulamadıysa iade `failed` olur; yönetici yeniden dener (yalnızca kalan tutar gönderilir).

Yönetim → **Sağlayıcı iadeleri**: başarısız olanı yeniden deneme; incelemedekini sağlayıcı panelinden
kontrol edip notla "tamamlandı" işaretleme. Mutabakat raporu iletilemeyen iadeleri
`provider_refund_pending` olarak gösterir.

## Pazaryeri (alt üye işyeri) ve hakediş

Karar (2026-11-30): iyzico Pazaryeri, komisyon %10. `PAYMENTS_MODE=iyzico` iken varsayılan açık
(`IYZICO_MARKETPLACE=false` ile kapatılır; o zaman ödeme platform hesabına alınır).

1. **Ödeme hesabı:** mağaza sahibi panelde **Mağaza ayarları → Ödeme hesabı (iyzico)** formunu doldurur
   (`POST /api/stores/:storeId/payout-account`, `store:write`). İşletme türü şahıs, şahıs şirketi ya da
   limited/anonim; şahısta ad, soyad, TCKN; şirkette ticari unvan, vergi dairesi (limited/anonimde vergi
   numarası zorunlu). IBAN (TR, mod-97) ve TCKN (kontrol haneleri) sunucuda doğrulanır ve
   **yalnızca iyzico'ya** gönderilir (`POST /onboarding/submerchant`). Donanex'te saklanan: iyzico'nun
   `subMerchantKey`'i, işletme türü ve IBAN'ın son 4 hanesi. Denetim kaydında yalnızca tür var.
2. **Bölünmüş ödeme:** ödeme formu açılırken her sepet kalemine mağazanın `subMerchantKey`'i ve
   `subMerchantPrice` = kalem tutarı − komisyon (paketin sipariş anındaki `commission_bps`'i; yarım kuruş
   komisyona yuvarlanır) yazılır. Ödeme hesabı olmayan mağazanın kalemi varsa ödeme açılmaz (409,
   "Bu mağaza henüz ödeme almaya hazır değil"). Sonuçta gelen kalem işlemleri `payment_items`'a alt üye
   işyeri anahtarı ve mağaza payıyla yazılır.
3. **Hakediş onayı (worker, `approve-payouts`):** iyzico mağaza payını platform kalemi onaylayana dek
   havuzda tutar. Kalem; paketi teslim edildikten sonra iade süresi (14 gün) dolmuşsa, paketin açık
   iade/garanti talebi ve sağlayıcıya iletilmemiş iadesi yoksa onaylanır
   (`POST /payment/iyzipos/item/approve`). Ret ya da ağ hatası `failed` yazar, en fazla 5 kez denenir;
   sonrası elle bakılır. Mağaza paket ayrıntısında hakedişin durumunu görür (beklemede / aktarıldı /
   yeniden denenecek).

## Alıcı kimlik numarası (TCKN)

Karar (2026-11-30): TCKN **toplanmaz**; iyzico'ya `11111111111` gönderilir (`IYZICO_BUYER_IDENTITY_NUMBER`).
Gerekçe: veri en aza indirme (TCKN hassas bir kimlik verisi, Donanex'in işi için gerekmiyor) ve kimliği
bilinmeyen bireysel alıcı için bu değerin e-Arşiv'de de kullanılması. Canlıya geçmeden önce iyzico'nun bu
değeri hesabınız için kabul ettiği teyit edilmeli; kurumsal (fatura gerektiren) alıcılar için ayrıca
vergi numarası alanı gerekirse ayrı karar.

**Üretimde bu değer verilmeden sunucu açılmaz.** `NODE_ENV=production` ve `PAYMENTS_MODE=iyzico` iken
`IYZICO_BUYER_IDENTITY_NUMBER` boşsa ya da `11111111111` ise `validateConfig` başlatmayı reddeder; sahte kimlik
gerçek iyzico'ya sessizce gitmesin diye. Sandbox ve geliştirmede `11111111111` (ya da boş) kullanılmaya devam
eder. Canlıya geçerken iyzico ile kararlaştırılan geçerli değeri verin.
Aynı şekilde üretimde `IYZICO_BASE_URL` sandbox adresi olamaz (`https://api.iyzipay.com` verin) ve
`BOOTSTRAP_ADMIN_EMAIL` gerçek, ulaşılabilir bir adres olmalıdır (boş ya da `.test` uzantılı olamaz).

## Mobil

Mobil uygulama ödeme sayfasını uygulama içi tarayıcıda açar; tarayıcı kapanınca siparişin durumunu
sunucudan sorar. Kart bilgisi uygulamaya gelmez.

## Test ortamına bağlama (sandbox)

1. https://sandbox-merchant.iyzipay.com/auth/register adresinden test hesabı açın (sandbox doğrulama kodu
   iyzico'nun belgesinde: 123456). **Ayarlar → İşyeri Ayarları → API Anahtarları**.
2. `.env`:
   ```
   PAYMENTS_MODE=iyzico
   IYZICO_API_KEY=sandbox-...
   IYZICO_SECRET_KEY=sandbox-...
   IYZICO_BASE_URL=https://sandbox-api.iyzipay.com
   ```
3. `PUBLIC_URL` müşterinin tarayıcısının ulaştığı **HTTPS** adres olmalı (iyzico geri dönüş adresinde
   geçerli SSL istiyor); yerelde tünel adresi kullanılabilir.
4. Webhook: iyzico panelinde **Ayarlar → İşyeri Ayarları → İşyeri Bildirimleri** alanına
   `<PUBLIC_URL>/api/payments/iyzico/webhook`. İmza başlığı (`X-IYZ-SIGNATURE-V3`) hesapta ayrıca açılmalı;
   iyzico belgesine göre bunun için entegrasyon ekibine yazılır. İmza açılmadan gelen bildirimler 400 ile
   reddedilir (güvenli varsayılan); ödeme yine geri dönüşle tamamlanır.
5. `docker compose up -d --build api worker web`. Ödeme sayfasında **Kartla öde**; iyzico'nun test kartları
   iyzico belgesinde.

## Bilinçli sınırlar (sonraki dilimler)

- **Ödeme hesabı değişikliği:** kayıt bir kez yapılır; IBAN bizde olmadığı için hesap değişikliği iyzico
  tarafında destek ekibiyle yapılır.
