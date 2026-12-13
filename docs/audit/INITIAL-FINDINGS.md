# Bulgular

12 Aralık 2026, `7f441d8` üzerinde. Önceki denetimin ([findings.md](history/findings.md)) kapattığı maddeler
yeniden listelenmez. Satır numaraları düzeltme sonrası dosyalara aittir.

## Bu denetimde düzeltilenler

Her üçü de önce başarısız olan bir testle gösterildi, sonra düzeltildi.

| No | Önem | Sorun | Düzeltme |
|---|---|---|---|
| D1 | Yüksek | Aynı ürün adedi için hem garanti para iadesi hem iade alınabiliyordu (çift iade). | [PgReturnRepository.ts:60](../../backend/src/infrastructure/persistence/postgres/repositories/PgReturnRepository.ts#L60), [PgWarrantyRepository.ts:47](../../backend/src/infrastructure/persistence/postgres/repositories/PgWarrantyRepository.ts#L47) garanti ve iade taleplerini birbirinden düşer; [ResolveWarrantyClaim.ts:80](../../backend/src/application/ordering/commands/ResolveWarrantyClaim.ts#L80) paketin kalan ödenen tutarını aşan iadeyi reddeder. |
| D2 | Yüksek | iyzico webhook'u işlenmeden "görüldü" yazılıyordu; sağlayıcı kesintisi ya da inceleme sonucunda yeniden gönderim yutuluyordu. | [CheckoutForm.ts:373-383](../../backend/src/application/ordering/commands/CheckoutForm.ts#L373): olay yalnızca kesin sonuçtan sonra kaydedilir. |
| D3 | Orta | Aynı yenileme jetonuyla eşzamanlı istekler birden çok yeni jeton üretiyordu (8 istekte 4 başarı). | [PgOAuthRepository.ts:97](../../backend/src/infrastructure/persistence/postgres/repositories/PgOAuthRepository.ts#L97) koşullu `UPDATE`; kaybeden istek 401 alır ([ExchangeToken.ts:213](../../backend/src/application/identity/commands/ExchangeToken.ts#L213)). Arayüz sekmeler arası yenilemeyi Web Locks ile sıraya sokar. |
| D4 | Düşük | GitHub Actions etiketle sabitlenmişti; Dependabot olmayan hedef dala bakıyordu; CI imaj derlemesini denemiyordu. | Commit SHA ile sabitlendi, `target-branch` kaldırıldı, `images` işi eklendi. |

Sonradan kapatılan: **A2** (giriş sınırı yalnızca IP başınaydı). E-postanın özetine bağlı artan bekleme eklendi
([loginThrottle.ts](../../backend/src/application/identity/services/loginThrottle.ts)).

Sonradan kapatılan: **A1** (sadakat puanlı iadede tam tutar yazılıyordu). İade kaydı artık müşterinin ödediği
tutarı `amount_cents`, puanla karşılanan kısmı `points_cents` sütununda tutar; puanlar geri verilir (karar 101).

## 13 Aralık 2026 ek incelemesi

Gerçek RabbitMQ ve PostgreSQL ile
([messaging.test.ts](../../backend/tests/integration/messaging.test.ts)) ve tarayıcı denemesinde bulunanlar.

| No | Önem | Sorun | Düzeltme |
|---|---|---|---|
| D5 | Yüksek | Kuyruk kesintisinde outbox kaydı 10 denemeden sonra bir daha seçilmiyordu (olay kaybı). | Deneme sınırı kaldırıldı; başarısız kayıt sıranın sonuna alınır. Yayın broker onaylı kanaldan yapılır. |
| D6 | Yüksek | RabbitMQ bağlantısı yeniden kurulunca tüketiciler abone olmuyordu. | Abonelikler geri kurulur, yeniden bağlanma başarılana kadar sürer. |
| D7 | Orta | Tek bir geçici hata (ör. SMTP) mesajı doğrudan ölü mektup kuyruğuna atıyordu. | `<kuyruk>.retry` ile gecikmeli yeniden deneme (karar 102). |
| D9 | Düşük | Mağazanın ürün görseli yükleme ucunda, medya kütüphanesindeki yükleme sınırı yoktu (disk ve işlemci tüketimi). | `limiters.mediaUpload` eklendi. |
| D8 | Düşük | Geçersiz kategori ya da marka kimliğiyle ürün ekleme/güncelleme 500 dönüyordu. | [catalogRefs.ts](../../backend/src/application/catalog/catalogRefs.ts) ile 400 döner. |

İç içe kimlik alan 35 mağaza ucu, başka mağazanın kimlikleriyle denendi; sızıntı ya da değişiklik bulunmadı
(`api.test.ts`, "mağaza yalıtımı").

## Açık bulgular

| No | Önem | Bulgu | Neden düzeltilmedi / öneri |
|---|---|---|---|
| A3 | Orta, doğrulanmadı | Sağlayıcı sorgusu `status != success` dönerse deneme kesin başarısız sayılır ([CheckoutForm.ts:241](../../backend/src/application/ordering/commands/CheckoutForm.ts#L241)). | Gerçek iyzico davranışı sandbox ile doğrulanmalı. |
| A4 | Düşük | Aynı sipariş için iki ödeme denemesi de tahsil edilirse ikincisi `orphan` olarak işaretlenir, otomatik iade yoktur. | Mutabakatta görünür; elle işlenir. |
| A5 | Düşük | nginx CSP `img-src https:` geniştir. | Dış görsel adreslerine izin verildiği için bilinçli. |
| A6 | Düşük | Misafir için kupon kişi başı sınırı e-postaya bağlıdır, başka e-postayla aşılabilir. | Toplam kullanım sınırı kesin sınırdır. |
| A8 | Orta | Redis yoksa ya da kapalıysa kimse giriş yapamaz: bekleyen giriş isteği yalnızca önbellekte tutulur ve kullanıcı "süresi dolmuş" hatası görür. Aynı durumda hesap başına giriş sınırı uygulanmaz. | Redis zorunlu bağımlılık olarak belgelendi. Kalıcı çözüm (bekleyen girişi PostgreSQL'e taşımak) mimari karar ister. |
| A9 | Düşük | E-posta tüketicisi tekilleştirmez; en-az-bir-kez teslimde aynı e-posta iki kez gidebilir. | Gelen-olay tablosu gerekir (karar 102). |
| A10 | Düşük | Platform raporundaki hakediş, mağaza raporlarının toplamından sadakat puanı kadar farklıdır. | Puanı platform karşıladığı için; raporda ayrı satır olarak gösterilmesi önerilir. |
| A7 | Düşük | Mobil uygulama yenileme sırasında ağ hatasında da oturumu siler. | Mobil depoda düzeltilmeli (bu denetimde o depo değiştirilmedi). |
