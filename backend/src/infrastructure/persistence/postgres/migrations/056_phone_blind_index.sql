/*
 * Şifreli telefonda arama için kör indeks: numaranın gizli anahtarlı özeti
 * (HMAC-SHA256). Yalnızca TAM numara eşleşir; veritabanını gören biri özetten
 * numarayı anahtarsız çıkaramaz. Aynı numaralı satırlar aynı özeti taşır.
 *
 * Mevcut satırlar uygulama açılışında doldurulur (rekeyFields.ts).
 * Geri almak: sütunları düşürmek yeterli.
 */
ALTER TABLE users ADD COLUMN IF NOT EXISTS phone_bidx VARCHAR(80);
ALTER TABLE orders ADD COLUMN IF NOT EXISTS contact_phone_bidx VARCHAR(80);
CREATE INDEX IF NOT EXISTS ix_users_phone_bidx ON users (phone_bidx) WHERE phone_bidx IS NOT NULL;
CREATE INDEX IF NOT EXISTS ix_orders_contact_phone_bidx ON orders (contact_phone_bidx) WHERE contact_phone_bidx IS NOT NULL;
