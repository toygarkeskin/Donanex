/*
 * Alan düzeyinde şifreleme için sütun genişletme.
 *
 * Şifreli değer ("enc:v1:<iv>.<etiket>.<şifreli metin>") düz değerden uzun;
 * telefon (30) ve adres alanları bu yüzden TEXT oluyor. Uzunluk sınırı artık
 * uygulamada (alan doğrulaması) duruyor, veritabanında değil.
 *
 * Veri bu göçte DEĞİŞMİYOR: mevcut düz değerler uygulama açılışında
 * şifreleniyor (bkz. infrastructure/persistence/postgres/rekeyFields.ts).
 * Geri almak: sütunlar yine TEXT kalabilir; şifreyi kaldırmak için aynı
 * betik ters yönde çalıştırılmalı (docs/security/encryption.md).
 */
ALTER TABLE users ALTER COLUMN phone TYPE TEXT;
ALTER TABLE user_addresses ALTER COLUMN full_name TYPE TEXT;
ALTER TABLE user_addresses ALTER COLUMN phone TYPE TEXT;
ALTER TABLE user_addresses ALTER COLUMN line TYPE TEXT;
ALTER TABLE user_addresses ALTER COLUMN postal_code TYPE TEXT;
ALTER TABLE orders ALTER COLUMN contact_phone TYPE TEXT;
