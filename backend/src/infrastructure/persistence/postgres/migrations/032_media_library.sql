/*
 * Medya kütüphanesi: marka/kategori, banner/slider ve bilgi sayfası
 * yönetiminin ORTAK görsel altyapısı.
 *
 * Kapsam (sahip): store_id NULL ise PLATFORM medyasıdır (yalnız platform
 * yöneticisi yönetir); dolu ise o mağazanın medyasıdır ve yalnız o mağazanın
 * kullanıcıları görür/yükler.
 *
 * Güvenlik/hukuk kararları:
 *   - Dosya adı kullanıcıdan gelmez: storage_name sunucuda üretilir
 *     (/yuklenen/<storage_name>). original_name yalnız GÖSTERİM içindir ve
 *     temizlenmiş saklanır.
 *   - mime_type baytlardan doğrulanmış gerçek türdür (png/jpeg/webp); SVG yok.
 *   - rights_status 'unknown' (varsayılan) ise görsel yayına çıkmaz:
 *     publishable sütunu bunu veritabanında da zorlar; tüketen paneller
 *     (banner, marka...) yalnız publishable = TRUE olanı seçebilir.
 *   - Silinmez, ARŞİVLENİR (archived_at). Kullanımda olan medya arşivlenemez.
 *   - sha256: aynı kapsamda aynı içerik ikinci kez yüklenirse yeni kayıt
 *     açılmaz (çift yükleme), mevcut kayıt döner.
 *
 * Geri alma: DROP TABLE media_assets; başka tablo etkilenmez.
 */
CREATE TABLE IF NOT EXISTS media_assets (
  id              UUID PRIMARY KEY,
  store_id        UUID REFERENCES stores(id) ON DELETE RESTRICT,
  scope_key       TEXT GENERATED ALWAYS AS (COALESCE(store_id::text, 'platform')) STORED,
  storage_name    VARCHAR(60)  NOT NULL UNIQUE,
  original_name   VARCHAR(150) NOT NULL,
  mime_type       VARCHAR(30)  NOT NULL CHECK (mime_type IN ('image/png', 'image/jpeg', 'image/webp')),
  size_bytes      INTEGER      NOT NULL CHECK (size_bytes > 0),
  width           INTEGER      NOT NULL CHECK (width > 0),
  height          INTEGER      NOT NULL CHECK (height > 0),
  sha256          CHAR(64)     NOT NULL,
  alt_text        VARCHAR(250) NOT NULL DEFAULT '',
  tags            VARCHAR(30)[] NOT NULL DEFAULT '{}',
  source          VARCHAR(200) NOT NULL DEFAULT '',
  rights_status   VARCHAR(20)  NOT NULL DEFAULT 'unknown'
                    CHECK (rights_status IN ('unknown', 'owned', 'licensed', 'permission')),
  publishable     BOOLEAN GENERATED ALWAYS AS (rights_status <> 'unknown' AND length(btrim(source)) > 0) STORED,
  uploaded_by     UUID NOT NULL REFERENCES users(id) ON DELETE RESTRICT,
  created_at      TIMESTAMPTZ  NOT NULL DEFAULT NOW(),
  updated_at      TIMESTAMPTZ  NOT NULL DEFAULT NOW(),
  archived_at     TIMESTAMPTZ,
  archived_by     UUID REFERENCES users(id) ON DELETE SET NULL,
  CONSTRAINT media_tags_len CHECK (cardinality(tags) <= 10)
);

/* Çift yükleme: aynı kapsamda aynı içerik, arşivlenmemiş tek kayıt. */
CREATE UNIQUE INDEX IF NOT EXISTS media_assets_scope_sha_uq
  ON media_assets (scope_key, sha256) WHERE archived_at IS NULL;

CREATE INDEX IF NOT EXISTS media_assets_scope_created_idx
  ON media_assets (scope_key, created_at DESC);
