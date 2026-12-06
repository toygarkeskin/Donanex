/*
 * Favoriler: müşterinin işaretlediği ürünler.
 *
 * Kişisel veridir: hesap silinince (anonimleştirme) satırlar silinir, veri
 * dökümüne girer. Ürün silinirse ya da arşivlenirse satır kalır ama listede
 * görünmez (arşivden dönerse favori geri gelir).
 * Geri alma: DROP TABLE favorites;
 */
CREATE TABLE IF NOT EXISTS favorites (
  user_id    UUID NOT NULL REFERENCES users (id) ON DELETE CASCADE,
  product_id UUID NOT NULL REFERENCES products (id) ON DELETE CASCADE,
  created_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  PRIMARY KEY (user_id, product_id)
);

CREATE INDEX IF NOT EXISTS favorites_user_created_idx ON favorites (user_id, created_at DESC);
