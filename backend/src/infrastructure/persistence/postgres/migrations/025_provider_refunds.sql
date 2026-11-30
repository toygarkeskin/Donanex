-- İadelerin ödeme sağlayıcısına iletilmesi.
--
-- refunds (değiştirilemez para kaydı) olduğu gibi kalır. Sağlayıcıya iletim
-- durumu ayrı tabloda izlenir. Gerçek sağlayıcıyla ödenmiş bir siparişe iade
-- yazıldığında tetikleyici "pending" satırı açar: iade yazan hiçbir akış
-- (iade talebi, iptal, garanti, elle iade) bunu unutamaz.
CREATE TABLE IF NOT EXISTS provider_refunds (
  refund_id   UUID PRIMARY KEY REFERENCES refunds(id) ON DELETE CASCADE,
  provider    VARCHAR(20) NOT NULL,
  status      VARCHAR(20) NOT NULL DEFAULT 'pending'
                CHECK (status IN ('pending', 'processing', 'succeeded', 'failed', 'needs_review')),
  attempts    INTEGER NOT NULL DEFAULT 0,
  last_error  VARCHAR(300),
  note        VARCHAR(500),
  created_at  TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  updated_at  TIMESTAMPTZ NOT NULL DEFAULT NOW()
);
CREATE INDEX IF NOT EXISTS ix_provider_refunds_status ON provider_refunds (status, updated_at);

-- Sağlayıcıya giden her çağrı ÖNCE "sent" yazılır, sonra çağrılır. Sonucu
-- kaydedilemeyen çağrı "sent" kalır ve otomatik tekrarlanmaz (çift iade yok).
CREATE TABLE IF NOT EXISTS provider_refund_parts (
  id                      UUID PRIMARY KEY,
  refund_id               UUID NOT NULL REFERENCES provider_refunds(refund_id) ON DELETE CASCADE,
  provider_transaction_id VARCHAR(40) NOT NULL,
  price_cents             BIGINT NOT NULL CHECK (price_cents > 0),
  status                  VARCHAR(20) NOT NULL CHECK (status IN ('sent', 'succeeded', 'failed')),
  provider_reference      VARCHAR(80),
  error_message           VARCHAR(300),
  created_at              TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  updated_at              TIMESTAMPTZ NOT NULL DEFAULT NOW()
);
CREATE INDEX IF NOT EXISTS ix_provider_refund_parts_tx ON provider_refund_parts (provider_transaction_id, status);

CREATE OR REPLACE FUNCTION iade_saglayiciya_ilet() RETURNS trigger AS $$
DECLARE
  saglayici VARCHAR(20);
BEGIN
  SELECT p.provider INTO saglayici FROM payments p
  WHERE p.order_id = NEW.order_id AND p.status = 'succeeded' AND p.provider <> 'simulated'
  ORDER BY p.created_at LIMIT 1;
  IF saglayici IS NOT NULL THEN
    INSERT INTO provider_refunds (refund_id, provider) VALUES (NEW.id, saglayici);
  END IF;
  RETURN NEW;
END;
$$ LANGUAGE plpgsql;

DROP TRIGGER IF EXISTS iade_saglayiciya_ilet ON refunds;
CREATE TRIGGER iade_saglayiciya_ilet AFTER INSERT ON refunds
  FOR EACH ROW EXECUTE FUNCTION iade_saglayiciya_ilet();
