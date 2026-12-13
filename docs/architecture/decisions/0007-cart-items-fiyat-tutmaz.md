# ADR-0007: `cart_items` fiyat tutmaz

Fiyat her görüntülemede güncel üründen okunur.

Sepete eklenirken kopyalansaydı: istemciden gelen fiyat güvenilmez olur, aylar önce eklenen satır
eski fiyatla donar ve "sepetteki fiyat ile ödenen fiyat farklı" hatası kapıda beklerdi.

**Sipariş satırında ise tam tersi:** `order_items` ürün adını, görselini ve birim fiyatını o anki
haliyle **kopyalar** — ürün sonradan değişse de geçmiş sipariş bozulmaz.
