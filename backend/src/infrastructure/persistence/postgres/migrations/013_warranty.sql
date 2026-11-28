/*
 * Garanti talepleri.
 *
 * İadeden (012) AYRI: iade "vazgeçtim / kusurlu geldi" demek ve teslimden
 * sonraki 14 günle sınırlı; garanti, teslimden sonra 2 yıl içinde ortaya
 * çıkan arıza için. Sonuç üç türlü olabilir: onarım, değişim (yeni ürün
 * stoktan düşer) ya da para iadesi (refunds tablosuna 'warranty' kaydı).
 *
 * Arızalı ürün hiçbir sonuçta stoğa geri girmez.
 *
 * Geri almak: tabloyu ve diziyi düşürmek, refunds denetimini eski hâline
 * döndürmek yeterli; mevcut veri değiştirilmiyor.
 */

CREATE SEQUENCE IF NOT EXISTS warranty_number_seq START 1000;

CREATE TABLE IF NOT EXISTS warranty_claims (
  id                UUID PRIMARY KEY,
  reference         VARCHAR(20) NOT NULL UNIQUE,
  order_id          UUID NOT NULL REFERENCES orders(id) ON DELETE CASCADE,
  package_id        UUID NOT NULL REFERENCES order_packages(id) ON DELETE CASCADE,
  store_id          UUID NOT NULL REFERENCES stores(id),
  user_id           UUID NOT NULL REFERENCES users(id) ON DELETE CASCADE,
  product_id        UUID NOT NULL REFERENCES products(id),
  product_name      VARCHAR(250) NOT NULL,
  unit_price_cents  BIGINT NOT NULL CHECK (unit_price_cents >= 0),
  quantity          INTEGER NOT NULL CHECK (quantity > 0),
  description       VARCHAR(2000) NOT NULL,
  status            VARCHAR(20) NOT NULL DEFAULT 'requested'
                      CHECK (status IN ('requested', 'approved', 'rejected', 'resolved')),
  resolution        VARCHAR(20) CHECK (resolution IS NULL OR resolution IN ('repaired', 'replaced', 'refunded')),
  store_note        VARCHAR(1000),
  refund_cents      BIGINT CHECK (refund_cents IS NULL OR refund_cents >= 0),
  created_at        TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  decided_at        TIMESTAMPTZ,
  resolved_at       TIMESTAMPTZ,
  CHECK ((status = 'resolved') = (resolution IS NOT NULL))
);

-- Bir üründe aynı anda tek açık talep (talep edildi / onaylandı).
CREATE UNIQUE INDEX IF NOT EXISTS uq_warranty_open_per_product
  ON warranty_claims (package_id, product_id) WHERE status IN ('requested', 'approved');
CREATE INDEX IF NOT EXISTS ix_warranty_store ON warranty_claims (store_id, created_at DESC);
CREATE INDEX IF NOT EXISTS ix_warranty_user ON warranty_claims (user_id, created_at DESC);

-- Garanti kapsamındaki para iadesi de aynı değiştirilemez kayda yazılıyor.
ALTER TABLE refunds ADD COLUMN IF NOT EXISTS warranty_claim_id UUID REFERENCES warranty_claims(id);
ALTER TABLE refunds DROP CONSTRAINT IF EXISTS refunds_kind_check;
ALTER TABLE refunds ADD CONSTRAINT refunds_kind_check CHECK (kind IN ('return', 'manual', 'warranty'));
