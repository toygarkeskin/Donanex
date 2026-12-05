/*
 * İçerik yönetimi (3. dilim): bilgilendirme sayfaları (hakkımızda, KVKK, SSS...).
 *
 * Sayfa kimlikleri (slug) koddaki sabit listeden gelir; yeni adres açılmaz.
 * Kayıt yoksa ya da yayında değilse vitrin koddaki varsayılan metni gösterir.
 *
 * site_pages          güncel hâl; version iyimser kilit.
 * site_page_revisions her kayıtta eklenen değişmez geçmiş (kim, ne zaman, ne yazdı);
 *                     hukuki metinde "hangi sürüm ne zaman yayındaydı" sorusunun cevabı.
 *
 * Geri alma: DROP TABLE site_page_revisions; DROP TABLE site_pages;
 */
CREATE TABLE IF NOT EXISTS site_pages (
  slug         VARCHAR(40) PRIMARY KEY,
  title        VARCHAR(120) NOT NULL,
  description  VARCHAR(300) NOT NULL DEFAULT '',
  body         TEXT NOT NULL,
  status       VARCHAR(10) NOT NULL DEFAULT 'draft',
  version      INTEGER NOT NULL DEFAULT 1,
  published_at TIMESTAMPTZ,
  updated_by   UUID,
  updated_at   TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  CONSTRAINT site_pages_status_check CHECK (status IN ('draft', 'published'))
);

CREATE TABLE IF NOT EXISTS site_page_revisions (
  id          BIGSERIAL PRIMARY KEY,
  slug        VARCHAR(40) NOT NULL REFERENCES site_pages (slug) ON DELETE CASCADE,
  version     INTEGER NOT NULL,
  title       VARCHAR(120) NOT NULL,
  description VARCHAR(300) NOT NULL DEFAULT '',
  body        TEXT NOT NULL,
  status      VARCHAR(10) NOT NULL,
  actor_id    UUID,
  created_at  TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  UNIQUE (slug, version)
);
