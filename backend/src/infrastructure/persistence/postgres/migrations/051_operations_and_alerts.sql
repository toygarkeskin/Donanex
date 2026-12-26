/*
 * 1) Bakım işlerinin ve yedeğin son durumu: yönetim "Sistem" sayfası ve yönetici uyarısı buradan okur.
 *    İş başına tek satır; geçmiş tutulmaz (ayrıntı günlüktedir).
 * 2) Satın alma siparişini son düzenleyen: kişi kendi değişikliğini onaylayamasın.
 * 3) Favori bildirimi: kişinin en son bildiği fiyat ve stok durumu.
 *
 * Yalnız ekleme yapar. Geri alma: DROP TABLE job_runs; eklenen sütunları düşürmek.
 */
CREATE TABLE IF NOT EXISTS job_runs (
  name                 VARCHAR(60) PRIMARY KEY,
  -- İşin beklenen aralığı; "gecikti" kararı buna göre verilir.
  every_minutes        INTEGER NOT NULL CHECK (every_minutes > 0),
  last_success_at      TIMESTAMPTZ,
  last_failure_at      TIMESTAMPTZ,
  last_error           VARCHAR(500),
  consecutive_failures INTEGER NOT NULL DEFAULT 0,
  created_at           TIMESTAMPTZ NOT NULL DEFAULT NOW()
);
-- Yedek satırı baştan durur: servis hiç çalışmazsa da "henüz başarılı olmadı" görünsün ve uyarı gitsin.
INSERT INTO job_runs (name, every_minutes) VALUES ('backup', 1440) ON CONFLICT (name) DO NOTHING;

ALTER TABLE purchase_orders ADD COLUMN IF NOT EXISTS edited_by UUID REFERENCES users(id) ON DELETE SET NULL;
ALTER TABLE purchase_orders DROP CONSTRAINT IF EXISTS purchase_orders_onay_duzenleyen_degil;
ALTER TABLE purchase_orders ADD CONSTRAINT purchase_orders_onay_duzenleyen_degil
  CHECK (approved_by IS NULL OR edited_by IS NULL OR approved_by <> edited_by);

-- Mevcut favoriler bugünkü fiyat ve stokla başlar: göç kimseye bildirim göndermez.
-- Sütunlar boş kalabilir: önceki sürüme dönülürse eski kod favori eklemeye devam eder (boş satır bildirim almaz).
ALTER TABLE favorites ADD COLUMN IF NOT EXISTS known_price_cents BIGINT;
ALTER TABLE favorites ADD COLUMN IF NOT EXISTS known_in_stock BOOLEAN;
ALTER TABLE favorites ADD COLUMN IF NOT EXISTS last_alert_at TIMESTAMPTZ;
UPDATE favorites f SET known_price_cents = p.price_cents, known_in_stock = p.stock > 0
FROM products p WHERE p.id = f.product_id AND f.known_price_cents IS NULL;
CREATE INDEX IF NOT EXISTS favorites_product_idx ON favorites (product_id);
