/*
 * Sipariş satırında ürünün STOK KODU da o anki haliyle saklanıyor.
 *
 * Ad, görsel ve birim fiyat zaten kopyalanıyordu; stok kodu kopyalanmıyordu.
 * Mağaza ürünün stok kodunu sonradan değiştirirse geçmiş siparişte hangi
 * kalemin satıldığı (depo, iade, fatura eşleştirmesi) belirsiz kalıyordu.
 *
 * Yalnızca sütun EKLENİYOR, boş olabilir: eski siparişlerin satırları
 * değişmiyor (o anki stok kodu bilinmiyor; sonradan tahmin edip yazmak geçmişi
 * uydurmak olurdu). Geri almak gerekirse sütun silinebilir, başka hiçbir şey
 * ona bağlı değil.
 */
ALTER TABLE order_items ADD COLUMN IF NOT EXISTS product_sku VARCHAR(60);
