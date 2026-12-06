# P0 doğrulama raporu (ödeme, sipariş, stok, tenant)

Kapsam: mevcut sistemin kanıtlı doğrulaması. Yeni modül yok. Kanıtlar `backend/tests/integration/p0.test.ts`
(bu çalışmada eklendi) ve `api.test.ts` içindeki mevcut testlerdir. Sonuçlar yerel Docker test yığınında
(`docker compose -p donanexp0 -f docker-compose.test.yml`, gerçek Postgres 16 + Redis, sahte iyzico) alındı.
"Geçti" yalnız o koşuda geçen test için yazıldı.

## 1. Kullanıcının şikayeti: kargo / iptal hataları

| Şikayet | Sonuç | Kanıt |
|---|---|---|
| "Kargo hazırlanıyor" → "Paket numarası geçersiz" | **Bugünkü kodda yeniden üretilemedi.** Neden `5b5eb5e` ("Adreslerde UUID yok") ile giderilmişti: panel adresi sipariş numarasını taşıyor, durum ve kargo uçları artık UUID ya da `PZ-YYYY-NNNNNN` kabul ediyor (`orderReference`). | `api.test.ts` "mağaza paneli paketi sipariş numarasıyla hazırlar, kargolar ve iptal eder" (geçti), `p0.test.ts` "kargoya verilmiş ve teslim edilmiş paket…" (geçti) |
| Sipariş iptalinde hata | **İki gerçek hata bulundu ve düzeltildi** (aşağıda). | `p0.test.ts` ilk iki test; düzeltmeden önce başarısız, sonra geçti |
| Mağaza paneli durum uyuşmazlığı | Panel `pkg.packageId ?? route.params.orderNo` gönderiyor, sunucu ikisini de kabul ediyor; panelin `NEXT` tablosu sunucu tablosuyla aynı. Ödenmemiş siparişte düğmeler artık sunucuda 409 verir (aşağıda). | Kod okuma + testler |

Gerçek tarayıcıda yerel yığınla elle deneme **yapılmadı**; kanıt API entegrasyon testleridir.

### Düzeltilen hatalar

1. **Ödenmemiş siparişte iptal, sonradan ödemeyi açık bırakıyordu (finansal).** Mağaza ödeme bekleyen paketi iptal edebiliyordu
   (kod bilerek `CANCELLED`e izin veriyordu); paket iptal + stok iade olurken sipariş `pending_payment` kalıyordu. Aynı durum
   müşteri iptalinde de vardı. Sonradan `payment success` (benzetim ya da iyzico dönüşü) siparişi "ödendi" yapıyordu: para
   alınmış, paketler iptal, iade kaydı yok, stok başkasına satılabilir. Düzeltme: mağaza ödenmemiş siparişe dokunamaz (409);
   bütün paketi iptal olan ödenmemiş sipariş `cancelled` olur, ödeme "daha önce işlenmiş" diye reddedilir.
   Dosyalar: `UpdatePackageStatus.ts`, `OrderStatus.ts` (`deriveOrderStatus`). Birim testi: `domain.test.ts`.
2. **Müşteri iptali ile mağaza iptali yarışınca `deadlock detected` → 500.** `CancelOrder` siparişi sonra paketi kilitliyor;
   mağaza yolu paketi önce, siparişi sonra. Düzeltme: `lockPackageForStore` önce siparişi kilitler (sıra her yerde sipariş → paket).
   Dosya: `PgOrderRepository.ts`. Kanıt: `p0.test.ts` "çift tıklama…" (düzeltmeden önce `[500,200]`, sonra geçti).

## 2. Akış haritası

```
sepet (Cart, sunucuda; fiyat sunucudan)
  └─ POST /api/orders (PlaceOrder, tek transaction, Idempotency-Key)
       ├─ Order (toplam) + mağaza başına Package (UNIQUE order_id+store_id) + OrderItem (fiyat/ad/SKU snapshot)
       ├─ stok düşer (atomik koşullu UPDATE) + stok defteri; komisyon oranı (bps) pakete yazılır; kupon indirimi pakete
       └─ risk skoru (yalnız gösterir, otomatik işlem yok)
  └─ ödeme: iyzico Checkout Form (docs/ODEME.md) ya da benzetim
       ├─ başarı → markOrderPaid → ORDER_PAID olayı (mağaza bildirimi)
       └─ başarısız / süre dolumu → paketler iptal, stok iade, order payment_failed/cancelled
  └─ paket (mağaza): pending → preparing → shipped → delivered   (PATCH …/orders/:no/status, …/shipping)
  └─ iptal: müşteri (pending/preparing paketler) ya da mağaza (aynı geçiş tablosu); ödenmişse "cancellation" iade kaydı
  └─ iade: delivered → talep (requested → approved → completed | rejected) → kalem kalem stoğa kabul → refunds kaydı
  └─ hakediş: komisyon pakete yazılı; mutabakat net − komisyon; iyzico pazaryerinde iade süresi dolunca onay
```

## 3. Durum makineleri

| Varlık | Durumlar ve geçişler |
|---|---|
| Sipariş | `pending_payment → paid \| payment_failed \| cancelled`; `paid → completed \| cancelled`; son durumlardan geçiş yok. Paketlerden türetilir (`deriveOrderStatus`): hepsi iptal → cancelled; hepsi delivered/cancelled/refunded → completed. Ödeme bekleyen sipariş yalnız "hepsi iptal" ile değişir. |
| Paket | `pending → preparing \| cancelled`; `preparing → shipped \| cancelled`; `shipped → delivered`; `delivered → refunded`; `cancelled`, `refunded` son. Aynı duruma tekrar: etkisiz (200). Geçersiz geçiş: 409. Ödemesi gelmemiş siparişte mağaza hiçbir geçiş yapamaz (409). |
| Ödeme denemesi | `pending → succeeded \| failed \| mismatch \| review \| orphan`. Ödendi sipariş geri alınmaz; sipariş ödeme beklemiyorken gelen para `orphan` yazılır, otomatik işlem yok, mutabakat `paid_but_unsettled` gösterir. Aynı sağlayıcı ödemesi iki kez başarılı yazılamaz (tekil dizin). |
| İade talebi | `requested → approved \| rejected`; `approved → completed`. Açık talep varken elle iade yapılamaz. |
| Sağlayıcı iadesi | `pending → processing → succeeded \| failed \| needs_review`; çağrı önce `sent` yazılır, çift iade yok (`api.test.ts` "iyzico iade…"). |

## 4. Finansal risk tablosu

| Risk | Kanıt | Durum |
|---|---|---|
| Para float/ondalık saklanıyor | `p0.test.ts` "para alanları tam sayı": şemadaki bütün `*_cents`/`*_bps` kolonları `bigint`/`integer`, `numeric/real/double/money` kolon yok. Mutabakat toplamları `Number.isInteger` (hakediş testi). | Geçti. Not: `orders.total` metin gösterimi `total_cents/100`'den türetilir, saklanmaz. |
| Ödenmemiş siparişe iptal sonrası ödeme | `p0.test.ts` ilk test | **Hataydı, düzeltildi**, geçti |
| İptal yarışında deadlock/500 | `p0.test.ts` ikinci test | **Hataydı, düzeltildi**, geçti |
| Çift iptal → çift iade / çift stok | `p0.test.ts` (aynı iptal iki kez eşzamanlı: tek iade kaydı 75000, stok +3 bir kez; müşteri+mağaza yarışı: tek iade) ; `api.test.ts` "ödeme bir kez işlenir…" | Geçti |
| Çok satıcılı bölünme yanlış | `p0.test.ts` "çok satıcılı ödeme": 2 mağaza, paket toplamları = sipariş toplamı, tek ödeme kaydı, paket başına komisyon+hakediş = paket tutarı, kısmi iptalde yalnız o paketin iadesi, sonunda toplam iade = ödenen | Geçti |
| Kuruş yuvarlama / kupon | `api.test.ts` "kupon: …indirimli iade"; `p0.test.ts` hakediş testi (3×123,45 TL, %10 → 3704 kuruş, hakediş 33331 = 37035 − 3704) | Geçti |
| Katalog değişince geçmiş sipariş | `p0.test.ts` "fiyat/ad snapshot": fiyat 75,50 → 999, ad değişti; kalem fiyatı, ad, sipariş toplamı değişmedi; iptal iadesi 15100 (sipariş anı fiyatı). `api.test.ts` "sipariş satırı stok kodunu…" | Geçti |
| Eşzamanlı sipariş stoğu eksiltir | `api.test.ts` (satır ~563, eşzamanlı sipariş), "çift tıklama: aynı sepetten…", "stok defteri mutabakatı: … defter toplamı stoğa eşit" | Geçti (mevcut) |
| Kargo ücreti | Sistemde paket başına kargo ücreti kolonu/hesabı **yok**: kargo bilgisi yalnız takip bilgisidir. İstenirse yeni özellik, bu kapsamda değil. | Bilgi |
| Gerçek iyzico sandbox | Anahtar yok, **yapılmadı**. Yalnız sahte iyzico sunucusuyla (`fakeIyzico.ts`) sınandı. | **Yapılmadı** |

## 5. Hakediş / komisyon

`api.test.ts` "komisyon: %10…" (komisyon 3000, hakediş 27000; iptalde fark 0; platform `hakediş = net − komisyon`),
"mutabakat: ödenmiş paket iptalinde iade kaydı…", "iyzico pazaryeri… iade süresi dolunca hakediş onaylanır, açık iade hakedişi
bekletir", `p0.test.ts` hakediş testi. Hepsi geçti. Kesinti türleri (kupon, iade, iptal) mutabakatta ayrı kalemdir.

## 6. Tenant izolasyonu

`p0.test.ts` "tenant izolasyonu" (geçti): mağaza sahibi B (`oyuncu@donanex.test`), A'nın (`teknoloji@donanex.test`) mağaza
kimliğiyle 20 okuma ucunu (panel, ürün, sipariş, analitik, mutabakat, kupon, iade, garanti, üye, destek, bildirim, tedarikçi,
mal kabul, stok defteri, varyant, maliyet geçmişi, sipariş numarası ve paket UUID'si) dener: hepsi 403. 6 yazma ucu (durum,
kargo, ürün güncelle/durum/sil, kupon) 403. Kendi mağazası altında A'nın sipariş/paket/ürün kimliği: 404; A'nın kaydı değişmedi.
B'nin sipariş ve ürün listesinde A'nın kaydı yok; B'nin bildirim kutusunda A'nın siparişi yok; müşteri 403, oturumsuz 401;
mağaza sahibi yönetim uçlarına (`/api/admin/orders`, `/api/admin/reconciliation`) giremez (403). Mevcut testler: stok defteri
"başka mağaza göremez", mal kabul "mağaza yalıtımı", `api.test.ts` bildirim kutusu sahibinden başkasına kapalı.
Mağaza için dışa aktarma ucu yok (yalnız kullanıcının kendi `data-export`'u).
Sınırlama: yalnız iki demo hesapla ve yalnız test ortamında denendi; üretimde denenmedi.

## 7. Mobil API sözleşmesi

Mobil uygulama (`Donanex Mobil`) yalnız `POST /api/me/orders/:id/cancel` kullanıyor; yanıt biçimi
(`{orderId, cancelledPackages}`) değişmedi, mağaza durum uçları mobilde yok. Fark: bütün paketi iptal olan ödenmemiş sipariş
artık `cancelled` döner (önceden `pending_payment`). `docs/API.md` iptal yolunu yanlış yazıyordu (`/api/orders/:id/cancel`);
gerçek yol `/api/me/orders/:id/cancel`, düzeltildi. Başka sözleşme karşılaştırması yapılmadı.

## 8. Yapılamayanlar / onay bekleyenler

- Gerçek iyzico sandbox testi: yapılmadı (anahtar yok; bkz. hafıza notu).
- Gerçek tarayıcıda elle deneme yapılmadı.
- Karar 75'ün onayı: ödenmemiş siparişte mağaza iptali kaldırıldı. Mağazanın ödeme beklerken iptal edebilmesi isteniyorsa,
  ödemenin de aynı anda reddedilmesi için ayrı tasarım gerekir.
- Üç mağaza ve üzeri / kısmi ödenmemiş çok satıcılı iptal yalnız iki mağazayla denendi.
- Migration gerekmedi.

## Ek: mali kayıtların değişmezliği (karar 79)

Önceden ödeme, iade ve sipariş kalemi tablolarında yalnızca uygulama kodunun yazmadığı bilgisi vardı; veritabanı değişikliğe izin
veriyordu. Migration 038 ile güncelleme ve silme veritabanında reddedilir. Kanıt: `p0.test.ts` "mali kayıtlar değişmez"
(üç tablo için UPDATE, DELETE ve sipariş silme girişimi reddedilir, iade tutarı yerinde kalır).
