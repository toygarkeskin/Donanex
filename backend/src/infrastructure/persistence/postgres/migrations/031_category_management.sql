/*
 * İçerik yönetimi (2. dilim): kategori yönetimi.
 *
 * Kategoriye açıklama, görsel, görünürlük, SEO alanları ve sürüm (iyimser kilit)
 * eklenir. Mevcut kategoriler olduğu gibi kalır: status 'active', görsel boş.
 * Görsel boşsa vitrin eski davranışı sürdürür (kategorideki en yeni ürünün
 * fotoğrafı); panelden görsel yüklenirse o kullanılır.
 *
 * status 'hidden': kategori vitrinde (ana sayfa, filtre, ürün formu) listelenmez.
 * Ürünler silinmez ve kategoriyle bağlı kalır; gizli kategori adresi
 * (?kategori=slug) çalışmaya devam eder. Kısa ad (slug) kayıt açılırken sabitlenir
 * ve değiştirilmez: bu yüzden adres değişikliği ve yönlendirme gerekmez.
 *
 * Geri alma: ALTER TABLE categories DROP COLUMN description, image_url, status,
 * seo_title, seo_description, version, updated_at. Başka tablo etkilenmiyor.
 */
ALTER TABLE categories
  ADD COLUMN IF NOT EXISTS description     VARCHAR(500) NOT NULL DEFAULT '',
  ADD COLUMN IF NOT EXISTS image_url       VARCHAR(500),
  ADD COLUMN IF NOT EXISTS status          VARCHAR(10)  NOT NULL DEFAULT 'active',
  ADD COLUMN IF NOT EXISTS seo_title       VARCHAR(70)  NOT NULL DEFAULT '',
  ADD COLUMN IF NOT EXISTS seo_description VARCHAR(160) NOT NULL DEFAULT '',
  ADD COLUMN IF NOT EXISTS version         INTEGER      NOT NULL DEFAULT 1,
  ADD COLUMN IF NOT EXISTS updated_at      TIMESTAMPTZ  NOT NULL DEFAULT NOW();

DO $$ BEGIN
  ALTER TABLE categories ADD CONSTRAINT categories_status_check CHECK (status IN ('active', 'hidden'));
EXCEPTION WHEN duplicate_object THEN NULL;
END $$;
