-- Lương thưởng cho mọi bộ phận. Ý nghĩa của *_from và *_rate đi theo cách tính:
--   sales    doanh thu cá nhân (đ)        phần vạn của doanh thu
--   delivery số đơn giao thành công       đồng mỗi đơn
--   packing  số đơn đóng gói xong         đồng mỗi đơn
--   store    doanh thu chung cửa hàng (đ) đồng cả tháng
ALTER TABLE bonus_plans ADD COLUMN basis TEXT NOT NULL DEFAULT 'sales' CHECK (basis IN ('sales','delivery','packing','store'));

-- Mỗi dòng là một đơn giao xong hoặc đóng gói xong của một nhân viên; đơn huỷ, trả hàng ghi thêm dòng trừ vào ngày huỷ nên số tháng cũ không đổi.
CREATE TABLE work_credits (
  id TEXT PRIMARY KEY,
  staff_id TEXT NOT NULL REFERENCES staff(id),
  order_id TEXT NOT NULL REFERENCES orders(id),
  work TEXT NOT NULL CHECK (work IN ('delivery','packing')),
  amount INTEGER NOT NULL CHECK (amount IN (1, -1)),
  created_at INTEGER NOT NULL,
  pushed_at INTEGER -- NULL = chưa báo ra điện thoại
);
CREATE INDEX idx_work_credits_staff ON work_credits(staff_id, created_at);
CREATE INDEX idx_work_credits_order ON work_credits(order_id);
CREATE INDEX idx_work_credits_time ON work_credits(created_at);
CREATE INDEX idx_work_credits_push ON work_credits(created_at) WHERE pushed_at IS NULL;

-- Đơn đã giao, đã đóng gói trước đây; không báo lại.
INSERT INTO work_credits (id, staff_id, order_id, work, amount, created_at, pushed_at)
SELECT 'cu-giao-' || o.id, MAX(s.courier_staff_id), o.id, 'delivery', 1, o.delivered_at, o.delivered_at
FROM orders o JOIN shipments s ON s.order_id = o.id AND s.carrier = 'store' AND s.status <> 'cancelled' AND s.courier_staff_id IS NOT NULL
WHERE o.delivered_at IS NOT NULL GROUP BY o.id;

INSERT INTO work_credits (id, staff_id, order_id, work, amount, created_at, pushed_at)
SELECT 'cu-goi-' || id, packed_by, id, 'packing', 1, packed_at, packed_at FROM orders WHERE packed_at IS NOT NULL AND packed_by IS NOT NULL;

INSERT INTO work_credits (id, staff_id, order_id, work, amount, created_at, pushed_at)
SELECT 'cu-tru-' || w.id, w.staff_id, w.order_id, w.work, -1, e.at, e.at
FROM work_credits w JOIN (SELECT order_id, MIN(created_at) AS at FROM order_events WHERE to_status IN ('cancelled','returning') GROUP BY order_id) e ON e.order_id = w.order_id;
