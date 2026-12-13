# ADR-0059: Ödeme sağlayıcısı iyzico; sonuç her zaman sağlayıcıya sorulur

**Karar (kullanıcı, 2026-11-30):** iyzico Pazaryeri; test hesabını işletme açar, anahtarlar yalnızca `.env`'de.

**Tasarım:** ödeme formu (kart bilgisi Donanex'e gelmez). Uygulama katmanı sağlayıcıyı `PaymentGateway`
sözleşmesinden tanır; iyzico adaptörü altyapıda. Geri dönüş ve webhook isteğin içeriğine güvenmez: token bizim
denemesi olmalı, sonuç sunucudan sağlayıcıya sorulur, sepet/deneme/tutar eşleşmesi zorunlu. Webhook imzası,
zaman toleransı ve tekrar kaydı; aynı ödemenin iki kez yazılmasına veritabanı izin vermez. Kart reddinde
sipariş iptal edilmez (yeniden denenebilir); benzetim eski davranışını korur.

**Test:** gerçek iyzico'ya bağlanmadan, belgedeki imza formülünü ve sepet kuralını SIKI uygulayan sahte bir
iyzico sunucusuna karşı uçtan uca. Gerçek sandbox doğrulaması anahtarlar `.env`'e girilince yapılacak.

**Sonraki dilimler:** pazaryeri alt üye işyeri ve hakediş (komisyon kararı gerekli), iadenin iyzico'ya
iletilmesi, mobil ödeme.
