/*
 * İçerik yönetimi (1. dilim): marka yönetimi ve vitrin banner'ları.
 *
 * Önceden marka logosu ve vitrin içeriği yalnızca demo verisi / kodla
 * değişiyordu; yönetim panelinden yönetilemiyordu.
 *
 * brands:
 *   status  'active' | 'hidden'. Gizli marka vitrinde (liste, marka sayfası)
 *           görünmez; ürünleri silinmez, markasız kalmaz.
 *   version iyimser kilit: iki yönetici aynı markayı düzenlerse ikincisi
 *           sessizce ezmez, çakışma hatası alır.
 *
 * banners: vitrin alanlarına yerleşen görsel + metin + bağlantı kayıtları.
 *   status        draft | published | paused | archived. "Zamanlanmış" ve
 *                 "süresi dolmuş" ayrı durum DEĞİL: yayında kaydın başlangıç
 *                 ve bitiş zamanına göre okuma anında hesaplanır; zamanlayıcı
 *                 işi gerekmez, saat gelince kendiliğinden başlar/biter.
 *   target_path   yalnızca site içi yol ("/urunler?..."); dış adres kabul
 *                 edilmez (açık yönlendirme / aldatıcı bağlantı riski).
 *   image_rights  görsel kullanım hakkı / kaynak notu (zorunlu): kaynağı
 *                 bilinmeyen görsel yayına alınamaz.
 *
 * Geri alma: DROP TABLE banners; ALTER TABLE brands DROP COLUMN status,
 * DROP COLUMN version, DROP COLUMN updated_at. Başka tablo etkilenmiyor.
 */
ALTER TABLE brands
  ADD COLUMN IF NOT EXISTS status     VARCHAR(10) NOT NULL DEFAULT 'active',
  ADD COLUMN IF NOT EXISTS version    INTEGER     NOT NULL DEFAULT 1,
  ADD COLUMN IF NOT EXISTS updated_at TIMESTAMPTZ NOT NULL DEFAULT NOW();

DO $$ BEGIN
  ALTER TABLE brands ADD CONSTRAINT brands_status_check CHECK (status IN ('active', 'hidden'));
EXCEPTION WHEN duplicate_object THEN NULL;
END $$;

CREATE TABLE IF NOT EXISTS banners (
  id               UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  placement        VARCHAR(40)  NOT NULL,
  eyebrow          VARCHAR(60)  NOT NULL DEFAULT '',
  title            VARCHAR(120) NOT NULL,
  subtitle         VARCHAR(240) NOT NULL DEFAULT '',
  cta_label        VARCHAR(40)  NOT NULL DEFAULT '',
  target_path      VARCHAR(300) NOT NULL,
  image_url        VARCHAR(500) NOT NULL,
  image_mobile_url VARCHAR(500),
  image_alt        VARCHAR(200) NOT NULL,
  image_rights     VARCHAR(300) NOT NULL,
  status           VARCHAR(10)  NOT NULL DEFAULT 'draft',
  priority         INTEGER      NOT NULL DEFAULT 0,
  sort_order       INTEGER      NOT NULL DEFAULT 0,
  starts_at        TIMESTAMPTZ,
  ends_at          TIMESTAMPTZ,
  version          INTEGER      NOT NULL DEFAULT 1,
  created_by       UUID REFERENCES users(id) ON DELETE SET NULL,
  updated_by       UUID REFERENCES users(id) ON DELETE SET NULL,
  created_at       TIMESTAMPTZ  NOT NULL DEFAULT NOW(),
  updated_at       TIMESTAMPTZ  NOT NULL DEFAULT NOW(),
  CONSTRAINT banners_status_check CHECK (status IN ('draft', 'published', 'paused', 'archived')),
  CONSTRAINT banners_window_check CHECK (starts_at IS NULL OR ends_at IS NULL OR ends_at > starts_at)
);

CREATE INDEX IF NOT EXISTS idx_banners_placement_status ON banners (placement, status);
