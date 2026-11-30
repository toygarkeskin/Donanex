-- Hesap silme (karar: kişisel veriler hemen anonimleşir, mali kayıtlar 10 yıl
-- saklanır — Vergi Usul Kanunu saklama süresi; 2026-11-30).
--
-- Kullanıcı satırı silinmez, anonimleşir: siparişler, iadeler ve ödemeler
-- mali kayıt olarak ona bağlı kalır. purge_after, saklama süresinin bittiği an.
ALTER TABLE users DROP CONSTRAINT IF EXISTS users_status_check;
ALTER TABLE users ADD CONSTRAINT users_status_check CHECK (status IN ('active', 'suspended', 'deleted'));
ALTER TABLE users ADD COLUMN IF NOT EXISTS deleted_at TIMESTAMPTZ;
ALTER TABLE users ADD COLUMN IF NOT EXISTS purge_after TIMESTAMPTZ;
ALTER TABLE orders ADD COLUMN IF NOT EXISTS anonymized_at TIMESTAMPTZ;
CREATE INDEX IF NOT EXISTS ix_users_purge_after ON users (purge_after) WHERE purge_after IS NOT NULL;
