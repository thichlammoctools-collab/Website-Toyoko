-- Chống đặt trùng khi bấm nhiều lần / mạng chập chờn gửi lại
ALTER TABLE orders ADD COLUMN idempotency_key TEXT;
CREATE UNIQUE INDEX idx_orders_idempotency ON orders(idempotency_key) WHERE idempotency_key IS NOT NULL;

-- Khoá đang xử lý: yêu cầu đến sau cùng khoá phải chờ yêu cầu đầu tiên, không được giữ hàng thêm lần nữa
CREATE TABLE idempotency_claims (
  key TEXT PRIMARY KEY,
  created_at INTEGER NOT NULL
);
