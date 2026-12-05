/*
 * Yorum hakkı: yorum artık bir SİPARİŞ KALEMİNE bağlanıyor.
 *
 * order_item_id NULL = eski yorum (bu kural gelmeden önce yazılmış). Eski
 * yorumlar SİLİNMEZ ve otomatik "doğrulanmış" yapılmaz: verified_purchase
 * oldukları gibi kalır. Yeni yorumlarda order_item_id her zaman dolu.
 *
 * Geri alma: sütun ve indeks düşürülebilir (DROP INDEX uq_review_order_item;
 * ALTER TABLE product_reviews DROP COLUMN order_item_id); başka tablo
 * etkilenmiyor.
 */
ALTER TABLE product_reviews
  ADD COLUMN IF NOT EXISTS order_item_id UUID REFERENCES order_items(id) ON DELETE SET NULL;

/* Bir sipariş kalemi en fazla BİR yorum hakkı verir. */
CREATE UNIQUE INDEX IF NOT EXISTS uq_review_order_item
  ON product_reviews (order_item_id) WHERE order_item_id IS NOT NULL;
