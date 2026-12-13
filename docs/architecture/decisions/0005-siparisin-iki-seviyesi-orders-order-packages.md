# ADR-0005: Siparişin iki seviyesi: `orders` → `order_packages`

Çok satıcılı bir sistemde bir sepet birden çok mağazaya düşer. Tek seviyeli bir sipariş modelinde
"sipariş kargoya verildi" ifadesi anlamsızdır: mağazalardan biri vermiş, öbürü vermemiş olabilir.

Ödeme ve tutar `orders`'ta, **kargo ve hazırlık durumu paket üzerindedir**. Siparişin genel durumu
paketlerden türetilir.

**Reddedilen:** her mağaza için ayrı sipariş. Müşteri tek ödeme yapıyor; ayrı siparişler ödemeyi,
iadeyi ve sipariş numarasını parçalardı.
