-- Sipariş risk incelemesi (yönetici kararı). Puanın kendisi saklanmaz: sipariş
-- anına göre kayıtlardan her seferinde aynı şekilde hesaplanır. Burada yalnızca
-- insan kararı durur; kayıtlar yalnızca eklenir, en sonuncusu geçerlidir.
CREATE TABLE IF NOT EXISTS order_risk_reviews (
  id          UUID PRIMARY KEY,
  order_id    UUID NOT NULL REFERENCES orders(id) ON DELETE CASCADE,
  reviewer_id UUID REFERENCES users(id) ON DELETE SET NULL,
  decision    VARCHAR(20) NOT NULL CHECK (decision IN ('legit', 'suspicious')),
  note        VARCHAR(500),
  created_at  TIMESTAMPTZ NOT NULL DEFAULT NOW()
);
CREATE INDEX IF NOT EXISTS ix_order_risk_reviews_order ON order_risk_reviews (order_id, created_at DESC);

-- Risk sinyallerinin hızlı sayımı için.
CREATE INDEX IF NOT EXISTS ix_orders_contact_email ON orders (lower(contact_email), placed_at);
CREATE INDEX IF NOT EXISTS ix_audit_resource ON audit_log (resource_type, resource_id, created_at);
