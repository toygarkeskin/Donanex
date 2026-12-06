/*
 * Yorum moderasyonu ve mağaza yanıtı.
 *
 * status: published (herkese açık) | pending | rejected | hidden | reported.
 * Yalnız 'published' herkese açık listede ve ortalamada sayılır. Mevcut tüm
 * yorumlar 'published' kalır (DEFAULT), yani hiçbir yorum silinmez ve hiçbir
 * ortalama değişmez. Yeni yorumlar da şimdilik 'published' doğar (davranış aynı).
 *
 * Geçiş kuralı SQL'de DEĞİL domain/feedback/ReviewModeration.ts içinde; CHECK
 * yalnız geçerli değer kümesini korur.
 *
 * Geri alma: DROP TABLE review_replies, review_reports; product_reviews'tan
 * moderation_* ve status sütunları ve idx_reviews_public düşürülebilir.
 */
ALTER TABLE product_reviews
  ADD COLUMN IF NOT EXISTS status VARCHAR(12) NOT NULL DEFAULT 'published'
    CHECK (status IN ('published', 'pending', 'rejected', 'hidden', 'reported')),
  ADD COLUMN IF NOT EXISTS moderation_reason VARCHAR(20)
    CHECK (moderation_reason IS NULL OR moderation_reason IN ('spam', 'personal_data', 'abuse', 'illegal', 'policy')),
  ADD COLUMN IF NOT EXISTS moderated_by UUID REFERENCES users(id) ON DELETE SET NULL,
  ADD COLUMN IF NOT EXISTS moderated_at TIMESTAMPTZ;

CREATE INDEX IF NOT EXISTS idx_reviews_public ON product_reviews (product_id, created_at DESC) WHERE status = 'published';
CREATE INDEX IF NOT EXISTS idx_reviews_status ON product_reviews (status, created_at DESC);

/* Müşteri raporu: kişi başına yorum başına TEK rapor (çift rapor engeli). */
CREATE TABLE IF NOT EXISTS review_reports (
  id           UUID PRIMARY KEY,
  review_id    UUID NOT NULL REFERENCES product_reviews(id) ON DELETE CASCADE,
  reporter_id  UUID REFERENCES users(id) ON DELETE SET NULL,
  reason       VARCHAR(20) NOT NULL CHECK (reason IN ('spam', 'personal_data', 'abuse', 'illegal', 'policy')),
  created_at   TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  CONSTRAINT uq_review_report UNIQUE (review_id, reporter_id)
);

/*
 * Mağaza yanıtı AYRI tablo: müşteri yorumunun puanına/rozetine/metnine
 * dokunamaz, ortalamaya girmez. Yorum başına en fazla bir yanıt (güncellenebilir).
 */
CREATE TABLE IF NOT EXISTS review_replies (
  id          UUID PRIMARY KEY,
  review_id   UUID NOT NULL UNIQUE REFERENCES product_reviews(id) ON DELETE CASCADE,
  store_id    UUID NOT NULL REFERENCES stores(id) ON DELETE CASCADE,
  user_id     UUID REFERENCES users(id) ON DELETE SET NULL,
  body        VARCHAR(1000) NOT NULL,
  created_at  TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  updated_at  TIMESTAMPTZ NOT NULL DEFAULT NOW()
);
