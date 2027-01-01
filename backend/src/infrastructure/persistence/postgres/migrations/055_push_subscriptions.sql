/*
 * Tarayıcı bildirimi (Web Push) abonelikleri: site kapalıyken de bildirim.
 *
 * Abonelik OTURUMA bağlı: oturum kapatılınca (çıkış, "diğer oturumları kapat",
 * parola sıfırlama) o tarayıcıya bildirim gitmez. Aynı tarayıcıda başka hesap
 * açarsa adres yeni hesaba geçer (endpoint benzersiz).
 *
 * Geri almak: tabloyu düşürmek yeterli.
 */
CREATE TABLE IF NOT EXISTS push_subscriptions (
  id          UUID PRIMARY KEY,
  user_id     UUID NOT NULL REFERENCES users(id) ON DELETE CASCADE,
  session_id  UUID NOT NULL REFERENCES auth_sessions(id) ON DELETE CASCADE,
  endpoint    TEXT NOT NULL UNIQUE,
  p256dh      VARCHAR(100) NOT NULL,
  auth        VARCHAR(40) NOT NULL,
  created_at  TIMESTAMPTZ NOT NULL DEFAULT NOW()
);
CREATE INDEX IF NOT EXISTS ix_push_subscriptions_user ON push_subscriptions (user_id);
