-- Gerçek ödeme sağlayıcısı (iyzico ödeme formu).
--
-- Ödeme denemesi: iyzico'nun verdiği token'ın yalnızca ÖZETİ saklanır; geri
-- dönüşte gelen token bu tabloda yoksa istek reddedilir (başkasının ya da
-- uydurma bir token ile sipariş ödenmiş sayılamaz).
CREATE TABLE IF NOT EXISTS payment_attempts (
  id                  UUID PRIMARY KEY,
  order_id            UUID NOT NULL REFERENCES orders(id) ON DELETE CASCADE,
  provider            VARCHAR(20) NOT NULL,
  token_hash          VARCHAR(64) NOT NULL UNIQUE,
  status              VARCHAR(20) NOT NULL DEFAULT 'initialized'
                        CHECK (status IN ('initialized', 'succeeded', 'failed', 'review', 'mismatch', 'orphan')),
  provider_payment_id VARCHAR(40),
  error_message       VARCHAR(300),
  created_at          TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  updated_at          TIMESTAMPTZ NOT NULL DEFAULT NOW()
);
CREATE INDEX IF NOT EXISTS ix_payment_attempts_order ON payment_attempts (order_id, created_at DESC);

-- Aynı sağlayıcı ödemesi iki kez "başarılı" yazılamaz (geri dönüş + webhook yarışı).
CREATE UNIQUE INDEX IF NOT EXISTS uq_payments_provider_reference ON payments (provider, reference)
  WHERE status = 'succeeded';

-- Ödemenin kalem kalem sağlayıcı işlem numaraları: iade ve pazaryeri onayı bunlarla yapılır.
CREATE TABLE IF NOT EXISTS payment_items (
  payment_id              UUID NOT NULL REFERENCES payments(id) ON DELETE CASCADE,
  order_item_id           UUID NOT NULL REFERENCES order_items(id) ON DELETE CASCADE,
  provider_transaction_id VARCHAR(40) NOT NULL,
  price_cents             BIGINT NOT NULL CHECK (price_cents >= 0),
  PRIMARY KEY (payment_id, order_item_id)
);

-- Webhook tekrarı: aynı olay ikinci kez işlenmez (sağlayıcı 2xx alana dek yeniden gönderir).
CREATE TABLE IF NOT EXISTS payment_webhook_events (
  id          BIGSERIAL PRIMARY KEY,
  provider    VARCHAR(20) NOT NULL,
  event_key   VARCHAR(200) NOT NULL,
  received_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  UNIQUE (provider, event_key)
);
