/*
 * Satış fiyatı geçmişi. Fiyat her değiştiğinde (ürün oluşturma, düzenleme, toplu
 * aktarma, varyant) tetikleyici bir satır yazar; uygulama koduna güvenilmez, hiçbir
 * yol atlanamaz. Satırlar değiştirilmez (yalnızca eklenir).
 *
 * actor_user_id, stok hareketiyle aynı oturum bağlamından (donanex.stok_hareketi)
 * okunur; bağlam kurulmadıysa boş kalır (denetim kaydı yine "kim" sorusunu cevaplar).
 * Mevcut ürünler için geçmiş, bu göçle birlikte ilk satır olarak başlar (eski
 * fiyat değişiklikleri bilinmiyor, uydurulmaz).
 * Geri alma: DROP TRIGGER trg_fiyat_gecmisi ON products; DROP FUNCTION fiyat_gecmisi_yaz();
 *            DROP TABLE product_price_history;
 */
CREATE TABLE IF NOT EXISTS product_price_history (
  id             BIGSERIAL PRIMARY KEY,
  product_id     UUID NOT NULL REFERENCES products (id) ON DELETE CASCADE,
  store_id       UUID NOT NULL,
  old_price_cents BIGINT,
  new_price_cents BIGINT NOT NULL CHECK (new_price_cents >= 0),
  actor_user_id  UUID,
  created_at     TIMESTAMPTZ NOT NULL DEFAULT NOW()
);
CREATE INDEX IF NOT EXISTS ix_price_history_product ON product_price_history (product_id, id DESC);

CREATE OR REPLACE FUNCTION fiyat_gecmisi_yaz() RETURNS trigger
LANGUAGE plpgsql AS $$
DECLARE
  baglam jsonb;
BEGIN
  IF TG_OP = 'UPDATE' AND NEW.price_cents = OLD.price_cents THEN
    RETURN NEW;
  END IF;
  baglam := NULLIF(current_setting('donanex.stok_hareketi', true), '')::jsonb;
  INSERT INTO product_price_history (product_id, store_id, old_price_cents, new_price_cents, actor_user_id)
  VALUES (
    NEW.id,
    NEW.store_id,
    CASE WHEN TG_OP = 'UPDATE' THEN OLD.price_cents END,
    NEW.price_cents,
    NULLIF(baglam->>'actorId', '')::uuid
  );
  RETURN NEW;
END;
$$;

DROP TRIGGER IF EXISTS trg_fiyat_gecmisi ON products;
CREATE TRIGGER trg_fiyat_gecmisi
  AFTER INSERT OR UPDATE OF price_cents ON products
  FOR EACH ROW EXECUTE FUNCTION fiyat_gecmisi_yaz();

-- Mevcut ürünler: bugünkü fiyat ilk kayıt.
INSERT INTO product_price_history (product_id, store_id, old_price_cents, new_price_cents)
SELECT p.id, p.store_id, NULL, p.price_cents
FROM products p
WHERE NOT EXISTS (SELECT 1 FROM product_price_history h WHERE h.product_id = p.id);
