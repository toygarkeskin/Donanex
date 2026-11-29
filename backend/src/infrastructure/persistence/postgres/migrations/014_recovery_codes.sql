/*
 * Hesap kurtarma kodları.
 *
 * E-postasına erişemeyen kullanıcı, girişin ikinci adımında (parolayı doğru
 * girdikten sonra) e-posta kodu yerine bu tek kullanımlık kodlardan birini
 * kullanabilir. Kodların AÇIK hâli hiçbir yerde tutulmuyor: yalnızca HMAC
 * özeti (opaque token servisi, sunucu tarafı biber ile). Yeni kodlar
 * üretilince eskilerin hepsi silinir.
 *
 * Geri almak: tabloyu düşürmek yeterli.
 */
CREATE TABLE IF NOT EXISTS recovery_codes (
  user_id     UUID NOT NULL REFERENCES users(id) ON DELETE CASCADE,
  code_hash   VARCHAR(64) NOT NULL,
  created_at  TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  used_at     TIMESTAMPTZ,
  PRIMARY KEY (user_id, code_hash)
);
