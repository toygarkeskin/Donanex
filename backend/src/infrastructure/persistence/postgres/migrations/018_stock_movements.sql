/*
 * Stok hareket defteri.
 *
 * Her stok değişimi (sipariş, iptal, iade ile stoğa kabul, garanti değişimi,
 * elle düzeltme, CSV aktarımı, yeni ürün) bir satır olarak yazılır. Yazan
 * UYGULAMA DEĞİL, veritabanı tetikleyicisi: products.stock değiştiği an fark
 * deftere düşer. Kod yolu unutulsa da, elle SQL çalıştırılsa da kayıtsız stok
 * değişimi olamaz.
 *
 * Nedeni ve ilgili kaydı uygulama, değişiklikten hemen önce aynı transaction
 * içinde "donanex.stok_hareketi" ayarıyla bildirir (set_config, yalnızca o
 * transaction'a yerel). Bildirilmemişse neden "unspecified" yazılır; testler
 * normal akışların hiçbirinde bunun olmadığını denetler.
 *
 * Defter YALNIZCA EKLENİR: güncelleme ve silme tetikleyiciyle engellenir.
 * product_id yabancı anahtar değil: ürün silinse de geçmişi kalır.
 *
 * Geri almak: iki tetikleyiciyi, fonksiyonları ve tabloyu düşürmek yeterli;
 * stok değerleri değişmez.
 */
CREATE TABLE IF NOT EXISTS stock_movements (
  id              BIGSERIAL PRIMARY KEY,
  product_id      UUID NOT NULL,
  store_id        UUID NOT NULL,
  delta           INTEGER NOT NULL CHECK (delta <> 0),
  stock_after     INTEGER NOT NULL,
  reason          VARCHAR(30) NOT NULL,
  reference_type  VARCHAR(20),
  reference       VARCHAR(80),
  actor_user_id   UUID,
  created_at      TIMESTAMPTZ NOT NULL DEFAULT NOW()
);
CREATE INDEX IF NOT EXISTS ix_stock_movements_product ON stock_movements (product_id, id DESC);
CREATE INDEX IF NOT EXISTS ix_stock_movements_store ON stock_movements (store_id, id DESC);

CREATE OR REPLACE FUNCTION stok_hareketi_yaz() RETURNS trigger
LANGUAGE plpgsql AS $$
DECLARE
  baglam jsonb;
  fark integer;
BEGIN
  IF TG_OP = 'INSERT' THEN
    fark := NEW.stock;
  ELSE
    fark := NEW.stock - OLD.stock;
  END IF;
  IF fark IS NULL OR fark = 0 THEN
    RETURN NEW;
  END IF;
  baglam := NULLIF(current_setting('donanex.stok_hareketi', true), '')::jsonb;
  INSERT INTO stock_movements (product_id, store_id, delta, stock_after, reason, reference_type, reference, actor_user_id)
  VALUES (
    NEW.id,
    NEW.store_id,
    fark,
    NEW.stock,
    COALESCE(baglam->>'reason', CASE WHEN TG_OP = 'INSERT' THEN 'product_created' ELSE 'unspecified' END),
    baglam->>'referenceType',
    baglam->>'reference',
    NULLIF(baglam->>'actorId', '')::uuid
  );
  RETURN NEW;
END;
$$;

DROP TRIGGER IF EXISTS trg_stok_hareketi ON products;
CREATE TRIGGER trg_stok_hareketi
  AFTER INSERT OR UPDATE OF stock ON products
  FOR EACH ROW EXECUTE FUNCTION stok_hareketi_yaz();

CREATE OR REPLACE FUNCTION stok_defteri_degismez() RETURNS trigger
LANGUAGE plpgsql AS $$
BEGIN
  RAISE EXCEPTION 'stock_movements yalnızca eklenebilir (güncelleme ve silme yok)';
END;
$$;

DROP TRIGGER IF EXISTS trg_stok_defteri_degismez ON stock_movements;
CREATE TRIGGER trg_stok_defteri_degismez
  BEFORE UPDATE OR DELETE ON stock_movements
  FOR EACH ROW EXECUTE FUNCTION stok_defteri_degismez();

-- Açılış bakiyesi: bu göçten önceki stok tek satırla deftere girer; böylece
-- her ürün için "defter toplamı = stok" eşitliği baştan sağlanır.
INSERT INTO stock_movements (product_id, store_id, delta, stock_after, reason)
SELECT p.id, p.store_id, p.stock, p.stock, 'opening_balance'
FROM products p
WHERE p.stock <> 0
  AND NOT EXISTS (SELECT 1 FROM stock_movements m WHERE m.product_id = p.id);
