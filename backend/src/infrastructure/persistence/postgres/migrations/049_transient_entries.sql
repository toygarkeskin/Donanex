/*
 * Kısa ömürlü, tek kullanımlık kayıtlar: bekleyen giriş isteği ve passkey töreni.
 * Önceden yalnızca Redis'teydi; Redis kapalıyken kimse giriş yapamıyordu.
 */
CREATE TABLE IF NOT EXISTS transient_entries (
  key        VARCHAR(200) PRIMARY KEY,
  value      JSONB        NOT NULL,
  expires_at TIMESTAMPTZ  NOT NULL
);
CREATE INDEX IF NOT EXISTS ix_transient_entries_expires ON transient_entries (expires_at);
