-- Satın alma siparişine iskonto (yüzde) ve KDV oranı. Varsayılan 0: mevcut siparişlerin toplamı değişmez.
-- Toplam: ara toplam − iskonto + KDV (iskontolu tutar üzerinden). Tutarlar sipariş kalemlerinden hesaplanır, ayrı saklanmaz.
ALTER TABLE purchase_orders ADD COLUMN IF NOT EXISTS discount_percent INTEGER NOT NULL DEFAULT 0
  CHECK (discount_percent BETWEEN 0 AND 50);
ALTER TABLE purchase_orders ADD COLUMN IF NOT EXISTS vat_percent INTEGER NOT NULL DEFAULT 0
  CHECK (vat_percent IN (0, 1, 10, 20));
