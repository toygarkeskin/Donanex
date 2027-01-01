/*
 * Doğrulama uygulaması (TOTP, RFC 6238).
 *
 * Açıkken girişin ikinci adımında e-posta kodu yerine telefondaki uygulamanın
 * ürettiği kod istenir. Gizli anahtar doğrulama için geri okunmak zorunda;
 * bu yüzden özet değil, AES-256-GCM ile şifreli saklanır (FieldCipher, AAD
 * "user_totp.secret"). confirmed_at boşsa kurulum bitmemiştir ve girişi
 * etkilemez. last_step son kabul edilen zaman adımıdır: aynı kod iki kez geçmez.
 *
 * Geri almak: tabloyu ve login_challenges.method sütununu düşürmek yeterli;
 * herkes e-posta koduna döner.
 */
CREATE TABLE IF NOT EXISTS user_totp (
  id            UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  user_id       UUID NOT NULL UNIQUE REFERENCES users(id) ON DELETE CASCADE,
  secret        TEXT NOT NULL,
  started_at    TIMESTAMPTZ NOT NULL,
  confirmed_at  TIMESTAMPTZ,
  last_step     BIGINT NOT NULL DEFAULT 0
);

ALTER TABLE login_challenges ADD COLUMN IF NOT EXISTS method VARCHAR(10) NOT NULL DEFAULT 'email';
