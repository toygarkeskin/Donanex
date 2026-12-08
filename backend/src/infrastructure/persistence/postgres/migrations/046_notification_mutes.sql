/*
 * Bildirim tercihleri: yalnız KAPATILANLAR tutulur, satır yoksa açıktır.
 */
CREATE TABLE IF NOT EXISTS notification_mutes (
  user_id UUID NOT NULL REFERENCES users(id) ON DELETE CASCADE,
  topic   VARCHAR(20) NOT NULL CHECK (topic IN ('shipping', 'support', 'feedback')),
  channel VARCHAR(10) NOT NULL CHECK (channel IN ('email', 'in_app')),
  PRIMARY KEY (user_id, topic, channel)
);
