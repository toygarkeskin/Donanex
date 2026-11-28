/*
 * İade (cayma) akışı ve para iadesi kaydı.
 *
 * Kavramlar AYRI tutuluyor:
 *  - İPTAL: paket kargoya verilmeden sipariş bozuluyor; ayrılan stok geri dönüyor.
 *  - İADE TALEBİ: teslim edilen üründen müşteri vazgeçiyor; mağaza onaylıyor,
 *    ürün geri gelince HER KALEMİN durumunu işaretliyor.
 *  - STOĞA GERİ KABUL: yalnızca "yeniden satılabilir" işaretlenen kalem stoğa
 *    dönüyor; hasarlı ürün stoğa girmiyor.
 *  - PARA İADESİ: ayrı ve DEĞİŞTİRİLEMEZ bir kayıt (refunds). Siparişin fiyat
 *    kaydına (order_items) dokunulmuyor; düzeltme gerekirse yeni kayıt eklenir.
 *
 * Geri almak: üç tabloyu ve iki sütunu düşürmek yeterli; mevcut sipariş
 * verisi değiştirilmiyor (delivered_at yalnızca dolduruluyor).
 */

-- Cayma süresi teslimden itibaren sayılıyor: teslim anı ayrıca tutuluyor.
ALTER TABLE order_packages ADD COLUMN IF NOT EXISTS delivered_at TIMESTAMPTZ;
UPDATE order_packages SET delivered_at = updated_at WHERE status IN ('delivered', 'refunded') AND delivered_at IS NULL;

CREATE SEQUENCE IF NOT EXISTS return_number_seq START 1000;

CREATE TABLE IF NOT EXISTS return_requests (
  id            UUID PRIMARY KEY,
  reference     VARCHAR(20) NOT NULL UNIQUE,
  order_id      UUID NOT NULL REFERENCES orders(id) ON DELETE CASCADE,
  package_id    UUID NOT NULL REFERENCES order_packages(id) ON DELETE CASCADE,
  store_id      UUID NOT NULL REFERENCES stores(id),
  user_id       UUID NOT NULL REFERENCES users(id) ON DELETE CASCADE,
  reason        VARCHAR(30) NOT NULL CHECK (reason IN
                  ('defective', 'wrong_item', 'not_as_described', 'damaged_in_shipping', 'changed_mind', 'other')),
  note          VARCHAR(1000),
  status        VARCHAR(20) NOT NULL DEFAULT 'requested'
                  CHECK (status IN ('requested', 'approved', 'rejected', 'completed')),
  store_note    VARCHAR(500),
  refund_cents  BIGINT CHECK (refund_cents IS NULL OR refund_cents >= 0),
  created_at    TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  decided_at    TIMESTAMPTZ,
  completed_at  TIMESTAMPTZ
);

-- Bir pakette aynı anda tek açık talep (talep edildi / onaylandı).
CREATE UNIQUE INDEX IF NOT EXISTS uq_return_open_per_package
  ON return_requests (package_id) WHERE status IN ('requested', 'approved');
CREATE INDEX IF NOT EXISTS ix_return_store ON return_requests (store_id, created_at DESC);
CREATE INDEX IF NOT EXISTS ix_return_user ON return_requests (user_id, created_at DESC);

CREATE TABLE IF NOT EXISTS return_items (
  return_id         UUID NOT NULL REFERENCES return_requests(id) ON DELETE CASCADE,
  product_id        UUID NOT NULL REFERENCES products(id),
  product_name      VARCHAR(250) NOT NULL,
  unit_price_cents  BIGINT NOT NULL CHECK (unit_price_cents >= 0),
  quantity          INTEGER NOT NULL CHECK (quantity > 0),
  -- Ürün geri gelince mağaza işaretliyor; boşsa henüz teslim alınmadı.
  condition         VARCHAR(20) CHECK (condition IS NULL OR condition IN ('resaleable', 'damaged')),
  PRIMARY KEY (return_id, product_id)
);

-- Para iadeleri: yalnızca ekleniyor, güncellenmiyor ve silinmiyor.
CREATE TABLE IF NOT EXISTS refunds (
  id            UUID PRIMARY KEY,
  order_id      UUID NOT NULL REFERENCES orders(id) ON DELETE CASCADE,
  package_id    UUID NOT NULL REFERENCES order_packages(id) ON DELETE CASCADE,
  return_id     UUID REFERENCES return_requests(id),
  amount_cents  BIGINT NOT NULL CHECK (amount_cents > 0),
  kind          VARCHAR(20) NOT NULL CHECK (kind IN ('return', 'manual')),
  created_at    TIMESTAMPTZ NOT NULL DEFAULT NOW()
);
CREATE INDEX IF NOT EXISTS ix_refunds_package ON refunds (package_id);
