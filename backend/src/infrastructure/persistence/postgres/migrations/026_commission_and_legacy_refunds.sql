-- 1) Platform komisyonu (karar: tek oran %10, 2026-11-30).
-- Oran sipariş anında pakete yazılır (baz puan: 1000 = %10). Oran sonradan
-- değişse de geçmiş siparişin hakedişi değişmez. Bu göçten önceki paketler
-- komisyonsuz (0): o siparişlerde bir komisyon anlaşması yoktu.
ALTER TABLE order_packages ADD COLUMN IF NOT EXISTS commission_bps INTEGER NOT NULL DEFAULT 0;
DO $$
BEGIN
  IF NOT EXISTS (SELECT 1 FROM pg_constraint WHERE conname = 'order_packages_commission_range') THEN
    ALTER TABLE order_packages ADD CONSTRAINT order_packages_commission_range CHECK (commission_bps BETWEEN 0 AND 5000);
  END IF;
END $$;

-- 2) Eski veri onarımı (karar: geriye dönük iade kaydı yaz, 2026-11-30).
-- 021'den önce ödenmiş bir paketin iptalinde iade kaydı yazılmıyordu. Eksik
-- kalan tutar için "cancellation" iadesi yazılır. YALNIZCA benzetimle ödenmiş
-- siparişler: gerçek sağlayıcıyla ödenmiş bir siparişte bu kayıt sağlayıcıya
-- iade çağrısı başlatırdı (para hareketi), onlar elle ele alınır. Tekrar
-- çalıştırılırsa eksik kalmadığı için hiçbir şey yazmaz.
INSERT INTO refunds (id, order_id, package_id, amount_cents, kind)
SELECT gen_random_uuid(), op.order_id, op.id,
       (op.subtotal_cents - op.discount_cents) - COALESCE(iade.toplam, 0),
       'cancellation'
FROM order_packages op
LEFT JOIN LATERAL (SELECT SUM(amount_cents) AS toplam FROM refunds WHERE package_id = op.id) iade ON TRUE
WHERE op.status = 'cancelled'
  AND (op.subtotal_cents - op.discount_cents) - COALESCE(iade.toplam, 0) > 0
  AND EXISTS (SELECT 1 FROM payments p WHERE p.order_id = op.order_id AND p.status = 'succeeded')
  AND NOT EXISTS (
    SELECT 1 FROM payments p WHERE p.order_id = op.order_id AND p.status = 'succeeded' AND p.provider <> 'simulated'
  );
