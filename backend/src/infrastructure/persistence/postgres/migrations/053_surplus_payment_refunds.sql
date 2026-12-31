-- Fazla ödemenin iadesi: sipariş zaten ödenmiş ya da kapanmışken alınan ikinci ödeme.
-- Bu bir satış iadesi değildir (refunds'a yazılmaz: mağaza hesabı, puan ve hakediş etkilenmez);
-- doğrudan ödemeye bağlanır ve aynı sağlayıcı iade kuyruğundan geçer. Ödeme başına en çok bir iade.
ALTER TABLE provider_refunds ADD COLUMN IF NOT EXISTS payment_id UUID UNIQUE REFERENCES payments(id) ON DELETE CASCADE;

-- refund_id artık her zaman refunds'a işaret etmez; satış iadelerinde bağ türetilmiş sütunla korunur.
ALTER TABLE provider_refunds DROP CONSTRAINT IF EXISTS provider_refunds_refund_id_fkey;
ALTER TABLE provider_refunds ADD COLUMN IF NOT EXISTS sale_refund_id UUID
  GENERATED ALWAYS AS (CASE WHEN payment_id IS NULL THEN refund_id END) STORED
  REFERENCES refunds(id) ON DELETE CASCADE;
