-- Nhóm khách (chiết khấu, công nợ, ưu đãi) và công nợ theo đơn hoặc theo tháng.
CREATE TABLE customer_groups (
  id TEXT PRIMARY KEY,
  name TEXT NOT NULL UNIQUE,
  discount_percent INTEGER NOT NULL DEFAULT 0 CHECK (discount_percent BETWEEN 0 AND 50),
  debt_days INTEGER NOT NULL DEFAULT 0 CHECK (debt_days BETWEEN 0 AND 365), -- 0 = không cho ghi nợ
  debt_mode TEXT NOT NULL DEFAULT 'per_order' CHECK (debt_mode IN ('per_order','monthly')),
  credit_limit INTEGER NOT NULL DEFAULT 0 CHECK (credit_limit >= 0), -- 0 = không giới hạn
  free_ship_threshold INTEGER CHECK (free_ship_threshold >= 0), -- NULL = theo cài đặt chung
  note TEXT,
  is_active INTEGER NOT NULL DEFAULT 1,
  created_at INTEGER NOT NULL
);
ALTER TABLE customer_accounts ADD COLUMN group_id TEXT REFERENCES customer_groups(id);
ALTER TABLE customer_accounts ADD COLUMN group_starts_at INTEGER; -- 00:00 giờ VN của ngày bắt đầu
ALTER TABLE customer_accounts ADD COLUMN group_ends_at INTEGER;   -- 23:59:59.999 giờ VN của ngày kết thúc, NULL = vô thời hạn
-- Điều khoản được chốt vào đơn lúc đặt: đổi nhóm sau đó không làm lệch công nợ cũ.
ALTER TABLE orders ADD COLUMN on_credit INTEGER NOT NULL DEFAULT 0;
ALTER TABLE orders ADD COLUMN group_name TEXT;
ALTER TABLE orders ADD COLUMN group_discount INTEGER NOT NULL DEFAULT 0;
ALTER TABLE orders ADD COLUMN debt_days INTEGER;
ALTER TABLE orders ADD COLUMN debt_mode TEXT;
CREATE INDEX idx_orders_credit ON orders(on_credit, customer_email);
CREATE TABLE debt_payments (
  id TEXT PRIMARY KEY,
  account_id TEXT NOT NULL REFERENCES customer_accounts(id),
  amount INTEGER NOT NULL CHECK (amount > 0),
  method TEXT NOT NULL CHECK (method IN ('bank_transfer','cash')),
  note TEXT,
  staff_id TEXT REFERENCES staff(id),
  paid_at INTEGER NOT NULL,
  created_at INTEGER NOT NULL
);
CREATE INDEX idx_debt_payments_account ON debt_payments(account_id, paid_at);
