-- Satın alma siparişi: tedarikçiye verilen sipariş. Mal kabul isteğe bağlı olarak bir siparişe bağlanır;
-- sipariş kalemlerinin kabul edilen adedi kabul kayıtlarından hesaplanır (ayrı sayaç tutulmaz).

CREATE SEQUENCE IF NOT EXISTS purchase_order_number_seq START 1000;

CREATE TABLE IF NOT EXISTS purchase_orders (
  id            UUID PRIMARY KEY,
  store_id      UUID NOT NULL REFERENCES stores(id) ON DELETE RESTRICT,
  reference     VARCHAR(30) NOT NULL UNIQUE,
  supplier_id   UUID NOT NULL REFERENCES suppliers(id) ON DELETE RESTRICT,
  status        VARCHAR(20) NOT NULL DEFAULT 'draft'
                  CHECK (status IN ('draft', 'ordered', 'received', 'cancelled')),
  expected_date DATE,
  note          VARCHAR(500),
  created_by    UUID REFERENCES users(id) ON DELETE SET NULL,
  created_at    TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  updated_at    TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  ordered_at    TIMESTAMPTZ,
  closed_at     TIMESTAMPTZ
);
CREATE INDEX IF NOT EXISTS idx_purchase_orders_store ON purchase_orders (store_id, created_at DESC);
CREATE INDEX IF NOT EXISTS idx_purchase_orders_supplier ON purchase_orders (supplier_id);

CREATE TABLE IF NOT EXISTS purchase_order_items (
  id              BIGSERIAL PRIMARY KEY,
  order_id        UUID NOT NULL REFERENCES purchase_orders(id) ON DELETE CASCADE,
  product_id      UUID NOT NULL REFERENCES products(id) ON DELETE RESTRICT,
  quantity        INTEGER NOT NULL CHECK (quantity > 0),
  unit_cost_cents BIGINT NOT NULL CHECK (unit_cost_cents >= 0),
  UNIQUE (order_id, product_id)
);

-- Kabul kayıtları değiştirilemez ama yeni sütun eklemek güvenlidir; eski kabuller siparişsizdir.
ALTER TABLE goods_receipts ADD COLUMN IF NOT EXISTS purchase_order_id UUID REFERENCES purchase_orders(id) ON DELETE RESTRICT;
CREATE INDEX IF NOT EXISTS idx_goods_receipts_po ON goods_receipts (purchase_order_id) WHERE purchase_order_id IS NOT NULL;

-- Verilmiş siparişin tedarikçisi ve kalemleri değişmez (yalnız taslakta düzenlenir).
CREATE OR REPLACE FUNCTION siparis_kalemi_kilidi() RETURNS trigger AS $$
DECLARE
  hedef UUID;
  durum VARCHAR(20);
BEGIN
  IF TG_OP = 'DELETE' THEN hedef := OLD.order_id; ELSE hedef := NEW.order_id; END IF;
  SELECT status INTO durum FROM purchase_orders WHERE id = hedef;
  -- Sipariş silinirken (zincirleme) kalem silmeye izin ver: durum bulunamaz.
  IF durum IS NOT NULL AND durum <> 'draft' THEN
    RAISE EXCEPTION 'Verilmiş satın alma siparişinin kalemleri değiştirilemez' USING ERRCODE = 'check_violation';
  END IF;
  IF TG_OP = 'DELETE' THEN RETURN OLD; END IF;
  RETURN NEW;
END;
$$ LANGUAGE plpgsql;

DROP TRIGGER IF EXISTS trg_siparis_kalemi_kilidi ON purchase_order_items;
CREATE TRIGGER trg_siparis_kalemi_kilidi BEFORE INSERT OR UPDATE OR DELETE ON purchase_order_items
  FOR EACH ROW EXECUTE FUNCTION siparis_kalemi_kilidi();
