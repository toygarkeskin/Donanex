/*
 * Vitrin araması ILIKE '%...%' kullanıyor; B-tree dizini buna yaramaz.
 * Üçlü harf (trigram) dizini aynı sorgu anlamını koruyarak aramayı dizine taşır.
 */
CREATE EXTENSION IF NOT EXISTS pg_trgm;
CREATE INDEX IF NOT EXISTS idx_products_name_trgm ON products USING gin (name gin_trgm_ops);
CREATE INDEX IF NOT EXISTS idx_products_description_trgm ON products USING gin (description gin_trgm_ops);
