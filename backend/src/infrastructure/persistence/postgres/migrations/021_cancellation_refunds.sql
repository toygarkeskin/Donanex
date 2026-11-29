-- Ödenmiş siparişte iptal edilen paketin para iadesi kaydı ("cancellation").
-- Önceden ödenmiş paket iptal edildiğinde iade kaydı yazılmıyordu. Geçmiş
-- kayıtlar BİLEREK geriye dönük düzeltilmiyor: mutabakat raporu bunları
-- "eksik iade" olarak listeler, işletme onayıyla ele alınır.
ALTER TABLE refunds DROP CONSTRAINT IF EXISTS refunds_kind_check;
ALTER TABLE refunds ADD CONSTRAINT refunds_kind_check
  CHECK (kind IN ('return', 'manual', 'warranty', 'cancellation'));

-- Mutabakat sorguları gün aralığıyla tarar.
CREATE INDEX IF NOT EXISTS ix_refunds_created ON refunds (created_at);
CREATE INDEX IF NOT EXISTS ix_payments_created ON payments (created_at) WHERE status = 'succeeded';
