# Bulgular

12 Aralık 2026, `7f441d8` üzerinde. Önceki denetimin ([BULGULAR.md](../../BULGULAR.md)) kapattığı maddeler
yeniden listelenmez. Satır numaraları düzeltme sonrası dosyalara aittir.

## Bu denetimde düzeltilenler

Her üçü de önce başarısız olan bir testle gösterildi, sonra düzeltildi.

| No | Önem | Sorun | Düzeltme |
|---|---|---|---|
| D1 | Yüksek | Aynı ürün adedi için hem garanti para iadesi hem iade alınabiliyordu (çift iade). | [PgReturnRepository.ts:60](../../backend/src/infrastructure/persistence/postgres/repositories/PgReturnRepository.ts#L60), [PgWarrantyRepository.ts:47](../../backend/src/infrastructure/persistence/postgres/repositories/PgWarrantyRepository.ts#L47) garanti ve iade taleplerini birbirinden düşer; [ResolveWarrantyClaim.ts:80](../../backend/src/application/ordering/commands/ResolveWarrantyClaim.ts#L80) paketin kalan ödenen tutarını aşan iadeyi reddeder. |
| D2 | Yüksek | iyzico webhook'u işlenmeden "görüldü" yazılıyordu; sağlayıcı kesintisi ya da inceleme sonucunda yeniden gönderim yutuluyordu. | [CheckoutForm.ts:373-383](../../backend/src/application/ordering/commands/CheckoutForm.ts#L373): olay yalnızca kesin sonuçtan sonra kaydedilir. |
| D3 | Orta | Aynı yenileme jetonuyla eşzamanlı istekler birden çok yeni jeton üretiyordu (8 istekte 4 başarı). | [PgOAuthRepository.ts:97](../../backend/src/infrastructure/persistence/postgres/repositories/PgOAuthRepository.ts#L97) koşullu `UPDATE`; kaybeden istek 401 alır ([ExchangeToken.ts:213](../../backend/src/application/identity/commands/ExchangeToken.ts#L213)). Arayüz sekmeler arası yenilemeyi Web Locks ile sıraya sokar. |
| D4 | Düşük | GitHub Actions etiketle sabitlenmişti; Dependabot olmayan hedef dala bakıyordu; CI imaj derlemesini denemiyordu. | Commit SHA ile sabitlendi, `target-branch` kaldırıldı, `images` işi eklendi. |

## Açık bulgular

| No | Önem | Bulgu | Neden düzeltilmedi / öneri |
|---|---|---|---|
| A1 | Orta | Sadakat puanı kullanılan siparişte iptal ve iade kaydı puan indirimini düşmeden tam tutarı yazar, puan da geri verilir ([releaseStock.ts:38](../../backend/src/application/ordering/services/releaseStock.ts#L38)). Örnek: 1000'lik siparişte 100 puanla 900 ödenirse iade kaydı 1000 + 100 puan olur. Puan yalnızca benzetim modunda açıktır; gerçek para etkilenmez. | İade kayıtları mağaza hakedişini de belirlediği için muhasebe kararı gerekir. |
| A2 | Orta | Giriş hız sınırı yalnızca IP başınadır ([rateLimiters.ts:85](../../backend/src/presentation/http/middleware/rateLimiters.ts#L85)). | Ürün onayı ister; öneri: e-posta başına artan bekleme (kalıcı kilit değil). |
| A3 | Orta, doğrulanmadı | Sağlayıcı sorgusu `status != success` dönerse deneme kesin başarısız sayılır ([CheckoutForm.ts:241](../../backend/src/application/ordering/commands/CheckoutForm.ts#L241)). | Gerçek iyzico davranışı sandbox ile doğrulanmalı. |
| A4 | Düşük | Aynı sipariş için iki ödeme denemesi de tahsil edilirse ikincisi `orphan` olarak işaretlenir, otomatik iade yoktur. | Mutabakatta görünür; elle işlenir. |
| A5 | Düşük | nginx CSP `img-src https:` geniştir. | Dış görsel adreslerine izin verildiği için bilinçli. |
| A6 | Düşük | Misafir için kupon kişi başı sınırı e-postaya bağlıdır, başka e-postayla aşılabilir. | Toplam kullanım sınırı kesin sınırdır. |
| A7 | Düşük | Mobil uygulama yenileme sırasında ağ hatasında da oturumu siler. | Mobil depoda düzeltilmeli (bu denetimde o depo değiştirilmedi). |
