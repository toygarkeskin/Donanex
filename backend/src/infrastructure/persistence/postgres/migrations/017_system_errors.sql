/*
 * Sistem hata kaydı: API'deki beklenmeyen hatalar (500) ve tarayıcıdaki
 * JavaScript hataları. Aynı hata (kaynak + mesaj + yol) tek satırda toplanır,
 * sayısı ve son görülme zamanı güncellenir. Mesajlar kayda girmeden önce
 * maskelenir (e-posta, uzun sayılar, belirteçler); kişisel veri tutulmaz.
 *
 * Geri almak: tabloyu düşürmek yeterli (yalnızca izleme verisi).
 */
CREATE TABLE IF NOT EXISTS system_errors (
  fingerprint      VARCHAR(64) PRIMARY KEY,
  source           VARCHAR(10) NOT NULL CHECK (source IN ('api', 'web', 'worker')),
  message          VARCHAR(500) NOT NULL,
  path             VARCHAR(300),
  status           INTEGER,
  last_request_id  VARCHAR(64),
  count            INTEGER NOT NULL DEFAULT 1,
  first_seen       TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  last_seen        TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  resolved_at      TIMESTAMPTZ
);
CREATE INDEX IF NOT EXISTS ix_system_errors_last_seen ON system_errors (last_seen DESC);
