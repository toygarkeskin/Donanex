/*
 * Passkey (WebAuthn) kimlik bilgileri.
 *
 * Sunucuda YALNIZCA açık anahtar ve doğrulama için gereken bilgi durur:
 * özel anahtar cihazdan (Touch ID, Face ID, Windows Hello, Android parmak izi,
 * cihaz PIN'i) hiç çıkmaz, biyometrik veri tarayıcıya bile gelmez.
 *
 *  - credential_id: tarayıcının verdiği kimlik (base64url), sistem genelinde tekil.
 *  - public_key:    COSE biçiminde açık anahtar; imza buna göre doğrulanır.
 *  - counter:       imza sayacı. Gelen değer kayıtlıdan büyük değilse (ve sıfır
 *                   değilse) anahtar kopyalanmış olabilir, giriş reddedilir.
 *  - rp_id:         kaydın yapıldığı alan adı. Passkey yalnızca o alanda geçer.
 *  - backed_up:     eşitlenen (iCloud, Google) passkey mi; güvenlik merkezinde
 *                   bilgi olarak gösterilir.
 *
 * Kullanıcı silinirse passkey'leri de silinir. Geri almak: tabloyu düşürmek
 * yeterli, başka hiçbir tablo ona bağlı değil.
 */
CREATE TABLE IF NOT EXISTS webauthn_credentials (
  id             UUID PRIMARY KEY,
  user_id        UUID NOT NULL REFERENCES users(id) ON DELETE CASCADE,
  credential_id  VARCHAR(1024) NOT NULL UNIQUE,
  public_key     BYTEA NOT NULL,
  counter        BIGINT NOT NULL DEFAULT 0 CHECK (counter >= 0),
  transports     TEXT[] NOT NULL DEFAULT '{}',
  device_type    VARCHAR(20) NOT NULL DEFAULT 'singleDevice',
  backed_up      BOOLEAN NOT NULL DEFAULT FALSE,
  name           VARCHAR(60) NOT NULL,
  rp_id          VARCHAR(253) NOT NULL,
  created_at     TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  last_used_at   TIMESTAMPTZ
);

CREATE INDEX IF NOT EXISTS ix_webauthn_credentials_user ON webauthn_credentials (user_id);
