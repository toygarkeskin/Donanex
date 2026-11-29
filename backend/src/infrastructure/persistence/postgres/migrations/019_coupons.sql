-- Mağaza kuponları. İndirimi kuponu tanımlayan mağaza karşılar ve yalnızca o
-- mağazanın paketine uygulanır; siparişte tek kupon.
CREATE TABLE IF NOT EXISTS coupons (
  id                 UUID PRIMARY KEY,
  store_id           UUID NOT NULL REFERENCES stores(id) ON DELETE CASCADE,
  -- Kodlar platform genelinde tekil: ödeme adımında kod tek başına yazılıyor.
  code               VARCHAR(30) NOT NULL UNIQUE CHECK (code ~ '^[A-Z0-9-]{4,30}$'),
  kind               VARCHAR(10) NOT NULL CHECK (kind IN ('percent', 'fixed')),
  -- Yüzdede 1–90, sabit tutarda kuruş.
  value              BIGINT NOT NULL CHECK (value > 0),
  min_subtotal_cents BIGINT NOT NULL DEFAULT 0 CHECK (min_subtotal_cents >= 0),
  max_discount_cents BIGINT CHECK (max_discount_cents IS NULL OR max_discount_cents > 0),
  starts_at          TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  ends_at            TIMESTAMPTZ,
  usage_limit        INTEGER CHECK (usage_limit IS NULL OR usage_limit > 0),
  per_user_limit     INTEGER NOT NULL DEFAULT 1 CHECK (per_user_limit > 0),
  active             BOOLEAN NOT NULL DEFAULT TRUE,
  created_by         UUID REFERENCES users(id) ON DELETE SET NULL,
  created_at         TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  updated_at         TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  CONSTRAINT coupons_percent_range CHECK (kind <> 'percent' OR value BETWEEN 1 AND 90),
  -- Sabit indirim paketi sıfıra indiremez.
  CONSTRAINT coupons_fixed_minimum CHECK (kind <> 'fixed' OR min_subtotal_cents > value),
  CONSTRAINT coupons_window CHECK (ends_at IS NULL OR ends_at > starts_at)
);
CREATE INDEX IF NOT EXISTS idx_coupons_store ON coupons (store_id, created_at DESC);

-- Kullanım kaydı. Sipariş başına en fazla bir kupon. Sınırlar iptal edilmemiş
-- siparişlerdeki kullanımlar üzerinden sayılır (kupon satırı kilitlenerek).
CREATE TABLE IF NOT EXISTS coupon_redemptions (
  id             UUID PRIMARY KEY,
  coupon_id      UUID NOT NULL REFERENCES coupons(id) ON DELETE RESTRICT,
  order_id       UUID NOT NULL UNIQUE REFERENCES orders(id) ON DELETE CASCADE,
  package_id     UUID NOT NULL REFERENCES order_packages(id) ON DELETE CASCADE,
  -- Alıcının özeti: hesap ya da misafir e-postası (açık e-posta saklanmaz).
  buyer_key      VARCHAR(64) NOT NULL,
  discount_cents BIGINT NOT NULL CHECK (discount_cents > 0),
  created_at     TIMESTAMPTZ NOT NULL DEFAULT NOW()
);
CREATE INDEX IF NOT EXISTS idx_coupon_redemptions_coupon ON coupon_redemptions (coupon_id, buyer_key);

-- Sipariş anındaki indirim siparişin, paketin ve satırın üzerinde saklanır;
-- kupon sonradan değişse ya da kapansa da geçmiş sipariş bozulmaz.
ALTER TABLE orders ADD COLUMN IF NOT EXISTS discount_cents BIGINT NOT NULL DEFAULT 0;
ALTER TABLE order_packages ADD COLUMN IF NOT EXISTS discount_cents BIGINT NOT NULL DEFAULT 0;
ALTER TABLE order_packages ADD COLUMN IF NOT EXISTS coupon_code VARCHAR(30);
ALTER TABLE order_items ADD COLUMN IF NOT EXISTS discount_cents BIGINT NOT NULL DEFAULT 0;

DO $$
BEGIN
  IF NOT EXISTS (SELECT 1 FROM pg_constraint WHERE conname = 'orders_discount_range') THEN
    ALTER TABLE orders ADD CONSTRAINT orders_discount_range CHECK (discount_cents >= 0);
  END IF;
  IF NOT EXISTS (SELECT 1 FROM pg_constraint WHERE conname = 'order_packages_discount_range') THEN
    ALTER TABLE order_packages ADD CONSTRAINT order_packages_discount_range
      CHECK (discount_cents >= 0 AND discount_cents < subtotal_cents OR discount_cents = 0);
  END IF;
  IF NOT EXISTS (SELECT 1 FROM pg_constraint WHERE conname = 'order_items_discount_range') THEN
    ALTER TABLE order_items ADD CONSTRAINT order_items_discount_range
      CHECK (discount_cents >= 0 AND discount_cents <= unit_price_cents * quantity);
  END IF;
END $$;
