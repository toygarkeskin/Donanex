/*
 * Doğrulama uygulamasıyla (TOTP) ikinci adım.
 *
 * Sır, kodu hesaplamak için açık hâliyle gerektiğinden özetlenemez; alan
 * şifrelemesiyle (AES-256-GCM, bkz. FieldCipher) saklanır. confirmed_at boşsa
 * kurulum yarımdır ve girişte sorulmaz. last_used_step, aynı kodun süresi
 * içinde ikinci kez kullanılmasını engeller.
 *
 * Geri almak: tabloyu düşürmek yeterli; giriş e-posta koduyla sürer.
 */
CREATE TABLE IF NOT EXISTS totp_credentials (
  id              UUID PRIMARY KEY,
  user_id         UUID NOT NULL UNIQUE REFERENCES users(id) ON DELETE CASCADE,
  secret_enc      TEXT NOT NULL,
  confirmed_at    TIMESTAMPTZ,
  last_used_step  BIGINT NOT NULL DEFAULT 0,
  created_at      TIMESTAMPTZ NOT NULL DEFAULT NOW()
);
