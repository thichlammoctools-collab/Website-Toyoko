-- Nhận tiền tự động (webhook) và yêu cầu hoàn tiền
CREATE TABLE payment_events (
  event_key TEXT PRIMARY KEY,          -- khoá duy nhất mỗi giao dịch từ cổng thanh toán → chống xử lý trùng
  provider TEXT NOT NULL,
  payload TEXT NOT NULL,
  created_at INTEGER NOT NULL
);

CREATE TABLE refund_requests (
  id TEXT PRIMARY KEY,
  order_id TEXT NOT NULL REFERENCES orders(id),
  payment_id TEXT REFERENCES payments(id),
  amount INTEGER NOT NULL CHECK (amount > 0),
  reason TEXT NOT NULL,
  status TEXT NOT NULL DEFAULT 'pending' CHECK (status IN ('pending','done','rejected')),
  refund_id TEXT REFERENCES refunds(id),
  created_at INTEGER NOT NULL,
  resolved_at INTEGER
);
CREATE INDEX idx_refund_requests_status ON refund_requests(status, created_at);
CREATE INDEX idx_refund_requests_order ON refund_requests(order_id);
