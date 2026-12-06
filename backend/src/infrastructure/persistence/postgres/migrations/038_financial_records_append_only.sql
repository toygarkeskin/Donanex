/*
 * Mali kayıtlar yalnızca eklenir: ödemeler, iadeler ve sipariş kalemleri
 * (sipariş anındaki ad, SKU, varyant, birim fiyat, indirim). Veritabanı düzeyinde
 * güncelleme ve silme reddedilir; hata düzeltmesi yeni bir telafi kaydıyla yapılır.
 *
 * Uygulama kodu bu tablolara zaten yalnızca ekleme yapıyor (taranıp doğrulandı);
 * bu göç, ileride yanlışlıkla ya da elle yapılacak değişikliğe karşı ikinci kattır.
 * Ürün/mağaza silme zinciri etkilenmez: order_items.product_id ON DELETE RESTRICT.
 * Not: orders satırı değişmeye devam eder (durum, anonimleştirme); bu tablolar yalnızca kayıt defteridir.
 *
 * Geri alma: DROP TRIGGER trg_mali_kayit_degismez ON <tablo>; DROP FUNCTION mali_kayit_degismez();
 */
CREATE OR REPLACE FUNCTION mali_kayit_degismez() RETURNS trigger
LANGUAGE plpgsql AS $$
BEGIN
  RAISE EXCEPTION '% yalnızca eklenebilir (güncelleme ve silme yok); düzeltme için telafi kaydı ekleyin', TG_TABLE_NAME
    USING ERRCODE = 'integrity_constraint_violation';
END;
$$;

DROP TRIGGER IF EXISTS trg_mali_kayit_degismez ON payments;
CREATE TRIGGER trg_mali_kayit_degismez
  BEFORE UPDATE OR DELETE ON payments
  FOR EACH ROW EXECUTE FUNCTION mali_kayit_degismez();

DROP TRIGGER IF EXISTS trg_mali_kayit_degismez ON refunds;
CREATE TRIGGER trg_mali_kayit_degismez
  BEFORE UPDATE OR DELETE ON refunds
  FOR EACH ROW EXECUTE FUNCTION mali_kayit_degismez();

DROP TRIGGER IF EXISTS trg_mali_kayit_degismez ON order_items;
CREATE TRIGGER trg_mali_kayit_degismez
  BEFORE UPDATE OR DELETE ON order_items
  FOR EACH ROW EXECUTE FUNCTION mali_kayit_degismez();
