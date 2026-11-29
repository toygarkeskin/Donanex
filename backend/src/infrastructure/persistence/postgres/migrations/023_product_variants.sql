-- Ürün varyantları. Her varyant, kendi stok kodu (SKU), stoğu ve fiyatı olan
-- bir ürün satırıdır; varyant grubu bunları bağlar (ör. Kapasite: 16 GB / 32 GB).
-- Sepet, sipariş, stok defteri, mal kabul, iade ve kupon zaten satır başına
-- çalıştığı için hiçbiri değişmedi; vitrin grubu tek kart gösterir.
CREATE TABLE IF NOT EXISTS product_variant_groups (
  id         UUID PRIMARY KEY,
  store_id   UUID NOT NULL REFERENCES stores(id) ON DELETE CASCADE,
  name       VARCHAR(150) NOT NULL,
  -- Seçenek eksenleri, sırasıyla (ör. {Kapasite,Renk}); 1–3 eksen.
  axes       TEXT[] NOT NULL CHECK (cardinality(axes) BETWEEN 1 AND 3),
  created_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  updated_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  -- Ürün yalnızca kendi mağazasının grubuna girebilsin (bileşik dış anahtar).
  CONSTRAINT uq_variant_group_store UNIQUE (id, store_id)
);
CREATE INDEX IF NOT EXISTS ix_variant_groups_store ON product_variant_groups (store_id, created_at DESC);

ALTER TABLE products ADD COLUMN IF NOT EXISTS variant_group_id UUID;
-- Seçenekler ({"Kapasite":"32 GB"}), karşılaştırma anahtarı ve okunur etiket.
ALTER TABLE products ADD COLUMN IF NOT EXISTS variant_options JSONB;
ALTER TABLE products ADD COLUMN IF NOT EXISTS variant_key VARCHAR(300);

DO $$
BEGIN
  IF NOT EXISTS (SELECT 1 FROM pg_constraint WHERE conname = 'products_variant_group_fk') THEN
    ALTER TABLE products ADD CONSTRAINT products_variant_group_fk
      FOREIGN KEY (variant_group_id, store_id) REFERENCES product_variant_groups (id, store_id) ON DELETE RESTRICT;
  END IF;
  IF NOT EXISTS (SELECT 1 FROM pg_constraint WHERE conname = 'products_variant_complete') THEN
    ALTER TABLE products ADD CONSTRAINT products_variant_complete CHECK (
      (variant_group_id IS NULL AND variant_options IS NULL AND variant_key IS NULL)
      OR (variant_group_id IS NOT NULL AND variant_options IS NOT NULL AND variant_key IS NOT NULL AND sku IS NOT NULL)
    );
  END IF;
END $$;

-- Grupta aynı seçenek bir kez; grupta stok kodu mağaza içinde tekil.
CREATE UNIQUE INDEX IF NOT EXISTS uq_products_variant_key ON products (variant_group_id, variant_key)
  WHERE variant_group_id IS NOT NULL;
CREATE UNIQUE INDEX IF NOT EXISTS uq_products_variant_sku ON products (store_id, lower(sku))
  WHERE variant_group_id IS NOT NULL;
CREATE INDEX IF NOT EXISTS ix_products_variant_group ON products (variant_group_id) WHERE variant_group_id IS NOT NULL;

-- Sipariş anındaki varyant açıklaması (ör. "Kapasite: 32 GB · Renk: Siyah");
-- ürün sonradan değişse de geçmiş sipariş bozulmaz.
ALTER TABLE order_items ADD COLUMN IF NOT EXISTS variant_label VARCHAR(200);
