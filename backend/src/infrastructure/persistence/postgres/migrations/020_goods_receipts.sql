-- Tedarik: tedarikçiler, mal kabul ve alış fiyatı geçmişi.
-- Alış fiyatı yalnızca kabul kalemlerinde durur; products tablosunda maliyet
-- sütunu yok, vitrin sorguları maliyete dokunmaz.

CREATE TABLE IF NOT EXISTS suppliers (
  id         UUID PRIMARY KEY,
  store_id   UUID NOT NULL REFERENCES stores(id) ON DELETE CASCADE,
  name       VARCHAR(150) NOT NULL,
  tax_number VARCHAR(11) CHECK (tax_number IS NULL OR tax_number ~ '^[0-9]{10,11}$'),
  note       VARCHAR(500),
  active     BOOLEAN NOT NULL DEFAULT TRUE,
  created_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  updated_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
);
-- Aynı mağazada aynı adla iki tedarikçi yok (büyük/küçük harf duyarsız).
CREATE UNIQUE INDEX IF NOT EXISTS uq_suppliers_store_name ON suppliers (store_id, lower(name));

CREATE SEQUENCE IF NOT EXISTS goods_receipt_number_seq START 1000;

CREATE TABLE IF NOT EXISTS goods_receipts (
  id               UUID PRIMARY KEY,
  store_id         UUID NOT NULL REFERENCES stores(id) ON DELETE RESTRICT,
  reference        VARCHAR(30) NOT NULL UNIQUE,
  supplier_id      UUID NOT NULL REFERENCES suppliers(id) ON DELETE RESTRICT,
  invoice_number   VARCHAR(50),
  invoice_date     DATE,
  note             VARCHAR(500),
  total_cost_cents BIGINT NOT NULL CHECK (total_cost_cents >= 0),
  created_by       UUID REFERENCES users(id) ON DELETE SET NULL,
  created_at       TIMESTAMPTZ NOT NULL DEFAULT NOW()
);
CREATE INDEX IF NOT EXISTS idx_goods_receipts_store ON goods_receipts (store_id, created_at DESC);
CREATE INDEX IF NOT EXISTS idx_goods_receipts_supplier ON goods_receipts (supplier_id);

CREATE TABLE IF NOT EXISTS goods_receipt_items (
  id              BIGSERIAL PRIMARY KEY,
  receipt_id      UUID NOT NULL REFERENCES goods_receipts(id) ON DELETE RESTRICT,
  product_id      UUID NOT NULL REFERENCES products(id) ON DELETE RESTRICT,
  quantity        INTEGER NOT NULL CHECK (quantity > 0),
  unit_cost_cents BIGINT NOT NULL CHECK (unit_cost_cents >= 0),
  UNIQUE (receipt_id, product_id)
);
CREATE INDEX IF NOT EXISTS idx_goods_receipt_items_product ON goods_receipt_items (product_id, receipt_id);

-- Kabul ve kalemleri değiştirilemez: düzeltme stok defterinde yeni bir hareketle yapılır.
CREATE OR REPLACE FUNCTION mal_kabul_degismez() RETURNS trigger AS $$
BEGIN
  RAISE EXCEPTION 'goods_receipts yalnızca eklenebilir' USING ERRCODE = 'check_violation';
END;
$$ LANGUAGE plpgsql;

DROP TRIGGER IF EXISTS mal_kabul_degismez ON goods_receipts;
CREATE TRIGGER mal_kabul_degismez BEFORE UPDATE OR DELETE ON goods_receipts
  FOR EACH ROW EXECUTE FUNCTION mal_kabul_degismez();

DROP TRIGGER IF EXISTS mal_kabul_kalemi_degismez ON goods_receipt_items;
CREATE TRIGGER mal_kabul_kalemi_degismez BEFORE UPDATE OR DELETE ON goods_receipt_items
  FOR EACH ROW EXECUTE FUNCTION mal_kabul_degismez();
