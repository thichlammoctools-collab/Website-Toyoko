-- Giới hạn tốc độ theo khoá (IP + hành động + cửa sổ thời gian). Cron dọn dòng hết hạn.
CREATE TABLE rate_limits (
  key TEXT PRIMARY KEY,
  count INTEGER NOT NULL,
  expires_at INTEGER NOT NULL
);
CREATE INDEX idx_rate_limits_expires ON rate_limits(expires_at);
