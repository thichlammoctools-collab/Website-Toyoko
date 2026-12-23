-- Lương thưởng sale. Mỗi dòng là một lần tiền vào hoặc ra, chụp lại sale đang phụ trách lúc đó nên đổi sale sau này không đổi số cũ.
CREATE TABLE sales_credits (
  id TEXT PRIMARY KEY,
  staff_id TEXT REFERENCES staff(id), -- NULL = lúc đó chưa có sale phụ trách
  order_id TEXT REFERENCES orders(id), -- NULL = đại lý trả công nợ tổng
  account_id TEXT REFERENCES customer_accounts(id),
  kind TEXT NOT NULL CHECK (kind IN ('payment','debt','refund','void')),
  is_full INTEGER NOT NULL DEFAULT 0, -- khoản này làm đơn thu đủ tiền
  amount INTEGER NOT NULL, -- doanh thu tính thưởng, không gồm phí ship; âm khi hoàn tiền hoặc huỷ ghi nhầm
  created_at INTEGER NOT NULL,
  pushed_at INTEGER -- NULL = chưa báo ra điện thoại
);
CREATE INDEX idx_sales_credits_staff ON sales_credits(staff_id, created_at);
CREATE INDEX idx_sales_credits_order ON sales_credits(order_id) WHERE order_id IS NOT NULL;
CREATE INDEX idx_sales_credits_time ON sales_credits(created_at);
CREATE INDEX idx_sales_credits_push ON sales_credits(created_at) WHERE pushed_at IS NULL;

-- Thiết lập áp dụng từ `month` cho tới tháng có dòng mới hơn. Tỷ lệ tính bằng phần vạn: 150 = 1,5%.
CREATE TABLE bonus_plans (
  staff_id TEXT NOT NULL REFERENCES staff(id),
  month TEXT NOT NULL, -- YYYY-MM
  base_salary INTEGER NOT NULL,
  min_from INTEGER NOT NULL, min_rate INTEGER NOT NULL,
  hit_from INTEGER NOT NULL, hit_rate INTEGER NOT NULL,
  over_from INTEGER NOT NULL, over_rate INTEGER NOT NULL,
  updated_by TEXT, updated_at INTEGER NOT NULL,
  PRIMARY KEY (staff_id, month)
);

-- Điện thoại, máy tính đã cho phép nhận thông báo. Gắn với phiên đăng nhập để đăng xuất thì ngừng báo.
CREATE TABLE push_subscriptions (
  endpoint TEXT PRIMARY KEY,
  staff_id TEXT NOT NULL REFERENCES staff(id),
  session_id TEXT NOT NULL,
  p256dh TEXT NOT NULL,
  auth TEXT NOT NULL,
  created_at INTEGER NOT NULL
);
CREATE INDEX idx_push_staff ON push_subscriptions(staff_id);

-- Tiền đã thu trước đây: chỉ tính cho sale nếu lúc thu tiền người đó đã được phân công. Không báo lại các khoản này.
WITH p AS (
  SELECT id, order_id, amount, IIF(staff_id IS NULL, COALESCE(paid_at, created_at), created_at) AS at FROM payments WHERE status = 'succeeded'
), s AS (
  SELECT p.*, SUM(p.amount) OVER (PARTITION BY p.order_id ORDER BY p.at, p.id ROWS UNBOUNDED PRECEDING) AS cum FROM p
), g AS (
  SELECT s.id, s.order_id, s.at, s.cum >= o.total AS is_full, MIN(s.cum, o.total - o.shipping_fee) - MIN(s.cum - s.amount, o.total - o.shipping_fee) AS amount,
    a.id AS account_id, IIF(o.customer_type = 'dealer', IIF(a.sales_assigned_at <= s.at, a.sales_staff_id, NULL),
      (SELECT json_extract(value, '$.staffId') FROM settings WHERE key = 'retail_sales' AND json_extract(value, '$.since') <= s.at)) AS staff_id
  FROM s JOIN orders o ON o.id = s.order_id LEFT JOIN customer_accounts a ON o.customer_type = 'dealer' AND a.email = lower(o.customer_email)
  WHERE o.on_credit = 0
)
INSERT INTO sales_credits (id, staff_id, order_id, account_id, kind, is_full, amount, created_at, pushed_at)
SELECT 'cu-' || id, staff_id, order_id, account_id, 'payment', is_full, amount, at, at FROM g WHERE amount <> 0;

INSERT INTO sales_credits (id, staff_id, order_id, account_id, kind, amount, created_at, pushed_at)
SELECT 'cu-hoan-' || r.order_id, c.staff_id, r.order_id, c.account_id, 'refund', -MIN(r.amount, c.total), r.at, r.at
FROM (SELECT order_id, SUM(amount) AS amount, MAX(created_at) AS at FROM refunds GROUP BY order_id) r
JOIN (SELECT order_id, MAX(staff_id) AS staff_id, MAX(account_id) AS account_id, SUM(amount) AS total FROM sales_credits GROUP BY order_id) c ON c.order_id = r.order_id
WHERE c.total > 0;

INSERT INTO sales_credits (id, staff_id, order_id, account_id, kind, amount, created_at, pushed_at)
SELECT 'cu-' || d.id, IIF(a.sales_assigned_at <= d.created_at, a.sales_staff_id, NULL), d.order_id, d.account_id, 'debt', d.amount, d.created_at, d.created_at
FROM debt_payments d JOIN customer_accounts a ON a.id = d.account_id WHERE d.voided_at IS NULL;
