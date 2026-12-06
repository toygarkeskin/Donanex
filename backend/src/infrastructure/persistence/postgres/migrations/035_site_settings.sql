/*
 * İçerik yönetimi (4. dilim): footer, güven şeridi, iletişim ve sosyal medya.
 *
 * site_settings          güncel hâl; key koddaki sabit listeden gelir ("footer"),
 *                        data doğrulanmış JSON, version iyimser kilit.
 * site_setting_revisions her kayıtta eklenen değişmez geçmiş.
 *
 * Kayıt yoksa ya da taslaksa vitrin koddaki varsayılan footer'ı gösterir.
 * Geri alma: DROP TABLE site_setting_revisions; DROP TABLE site_settings;
 */
CREATE TABLE IF NOT EXISTS site_settings (
  key          VARCHAR(40) PRIMARY KEY,
  data         JSONB NOT NULL,
  status       VARCHAR(10) NOT NULL DEFAULT 'draft',
  version      INTEGER NOT NULL DEFAULT 1,
  published_at TIMESTAMPTZ,
  updated_by   UUID,
  updated_at   TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  CONSTRAINT site_settings_status_check CHECK (status IN ('draft', 'published'))
);

CREATE TABLE IF NOT EXISTS site_setting_revisions (
  id         BIGSERIAL PRIMARY KEY,
  key        VARCHAR(40) NOT NULL REFERENCES site_settings (key) ON DELETE CASCADE,
  version    INTEGER NOT NULL,
  data       JSONB NOT NULL,
  status     VARCHAR(10) NOT NULL,
  actor_id   UUID,
  created_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  UNIQUE (key, version)
);
