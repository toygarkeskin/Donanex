/*
 * QR ile cihaz eşleştirme (girişli cihazdan yeni cihaza giriş onayı).
 *
 * Yeni cihaz bir istek açar; ekranda QR (tarama belirteci) ve 2 haneli sayı
 * görünür. Girişli cihaz QR'ı okutur, sayıyı yazıp onaylar. Yeni cihaz
 * kendinde kalan AYRI bir sorgulama belirteciyle durumu sorar ve onaylanınca
 * oturum açılır. İki belirtecin de yalnızca HMAC özeti tutulur; istek 2
 * dakikalık ve tek kullanımlıktır.
 *
 * Geri almak: tabloyu düşürmek yeterli (geçici veri).
 */
CREATE TABLE IF NOT EXISTS device_pairings (
  id                  UUID PRIMARY KEY,
  poll_hash           VARCHAR(64) NOT NULL,
  scan_hash           VARCHAR(64) NOT NULL UNIQUE,
  code                VARCHAR(2) NOT NULL,
  status              VARCHAR(20) NOT NULL DEFAULT 'pending'
                        CHECK (status IN ('pending', 'approved', 'denied', 'completed')),
  user_id             UUID REFERENCES users(id) ON DELETE CASCADE,
  requester_ip        VARCHAR(45),
  requester_user_agent VARCHAR(300),
  attempts            INTEGER NOT NULL DEFAULT 0,
  created_at          TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  expires_at          TIMESTAMPTZ NOT NULL,
  approved_at         TIMESTAMPTZ,
  completed_at        TIMESTAMPTZ,
  CHECK ((status IN ('approved', 'completed')) = (user_id IS NOT NULL))
);
CREATE INDEX IF NOT EXISTS ix_device_pairings_expires ON device_pairings (expires_at);
