-- iyzico pazaryeri (karar: iyzico Pazaryeri, komisyon %10; 2026-11-30).
--
-- Mağaza iyzico'ya alt üye işyeri olarak kaydolur. IBAN, kimlik ve vergi
-- numarası Donanex'te SAKLANMAZ: yalnızca iyzico'nun verdiği anahtar, işletme
-- türü ve ekranda hangi hesabın kayıtlı olduğunu gösteren IBAN'ın son 4 hanesi.
ALTER TABLE stores ADD COLUMN IF NOT EXISTS iyzico_sub_merchant_key VARCHAR(100);
ALTER TABLE stores ADD COLUMN IF NOT EXISTS sub_merchant_type VARCHAR(40);
ALTER TABLE stores ADD COLUMN IF NOT EXISTS payout_iban_last4 VARCHAR(4);
ALTER TABLE stores ADD COLUMN IF NOT EXISTS sub_merchant_registered_at TIMESTAMPTZ;

-- Ödeme kalemi hangi alt üye işyerine bölündü ve mağaza payı iyzico'da
-- onaylandı mı (onay = hakedişin mağazaya aktarılması). Onay iade süresi
-- bittikten sonra worker tarafından verilir.
ALTER TABLE payment_items ADD COLUMN IF NOT EXISTS sub_merchant_key VARCHAR(100);
ALTER TABLE payment_items ADD COLUMN IF NOT EXISTS sub_merchant_price_cents BIGINT;
ALTER TABLE payment_items ADD COLUMN IF NOT EXISTS approval_status VARCHAR(20);
ALTER TABLE payment_items ADD COLUMN IF NOT EXISTS approval_attempts INTEGER NOT NULL DEFAULT 0;
ALTER TABLE payment_items ADD COLUMN IF NOT EXISTS approval_error VARCHAR(300);
ALTER TABLE payment_items ADD COLUMN IF NOT EXISTS approved_at TIMESTAMPTZ;

DO $$
BEGIN
  IF NOT EXISTS (SELECT 1 FROM pg_constraint WHERE conname = 'payment_items_approval_status_check') THEN
    ALTER TABLE payment_items ADD CONSTRAINT payment_items_approval_status_check
      CHECK (approval_status IS NULL OR approval_status IN ('approved', 'failed'));
  END IF;
END $$;

CREATE INDEX IF NOT EXISTS ix_payment_items_onay ON payment_items (approval_status)
  WHERE sub_merchant_key IS NOT NULL AND (approval_status IS NULL OR approval_status = 'failed');
