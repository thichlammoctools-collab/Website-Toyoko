-- Hàng đợi thông báo (email cho khách, Telegram/email cho quản trị). Sinh từ order_events, gửi bằng cron.
CREATE TABLE notifications (
  id TEXT PRIMARY KEY,
  dedupe_key TEXT NOT NULL UNIQUE,
  audience TEXT NOT NULL CHECK (audience IN ('customer','admin')),
  channel TEXT NOT NULL CHECK (channel IN ('email','telegram')),
  recipient TEXT NOT NULL,
  order_id TEXT REFERENCES orders(id),
  subject TEXT NOT NULL,
  body TEXT NOT NULL,
  status TEXT NOT NULL DEFAULT 'pending' CHECK (status IN ('pending','sent','failed')),
  attempts INTEGER NOT NULL DEFAULT 0,
  next_try_at INTEGER NOT NULL,
  last_error TEXT,
  created_at INTEGER NOT NULL,
  sent_at INTEGER
);
CREATE INDEX idx_notifications_due ON notifications(status, next_try_at);
