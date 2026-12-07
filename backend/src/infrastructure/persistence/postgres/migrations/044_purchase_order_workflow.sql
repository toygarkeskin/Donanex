-- Satın alma siparişi iş akışı: satır bazlı KDV, çift onay eşiği, tedarikçiye e-posta.
--  * Satır KDV'si boşsa siparişin KDV oranı geçerlidir.
--  * Mağaza bir onay eşiği tanımlarsa, o tutar ve üstündeki sipariş verilmeden önce siparişi OLUŞTURANDAN FARKLI,
--    mağaza yönetme yetkili biri onaylar (onay kaydı: approved_by/approved_at). Taslak değişirse onay düşer.
ALTER TABLE purchase_order_items ADD COLUMN IF NOT EXISTS vat_percent INTEGER CHECK (vat_percent IS NULL OR vat_percent IN (0, 1, 10, 20));
ALTER TABLE purchase_orders ADD COLUMN IF NOT EXISTS approved_by UUID REFERENCES users(id) ON DELETE SET NULL;
ALTER TABLE purchase_orders ADD COLUMN IF NOT EXISTS approved_at TIMESTAMPTZ;
ALTER TABLE purchase_orders ADD COLUMN IF NOT EXISTS emailed_at TIMESTAMPTZ;
ALTER TABLE stores ADD COLUMN IF NOT EXISTS po_approval_threshold_cents BIGINT CHECK (po_approval_threshold_cents IS NULL OR po_approval_threshold_cents > 0);
ALTER TABLE suppliers ADD COLUMN IF NOT EXISTS email VARCHAR(254);

-- Onay, onaylayanın siparişi oluşturandan farklı olmasını veritabanında da zorlar.
ALTER TABLE purchase_orders DROP CONSTRAINT IF EXISTS purchase_orders_onay_farkli_kisi;
ALTER TABLE purchase_orders ADD CONSTRAINT purchase_orders_onay_farkli_kisi
  CHECK (approved_by IS NULL OR created_by IS NULL OR approved_by <> created_by);
