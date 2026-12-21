-- Ghi nhận thanh toán: một đơn thu nhiều lần, nhiều hình thức; mỗi khoản có mã tham chiếu và file chứng từ.
-- payments.method: hình thức thật (cash, bank_transfer, card) do nhân viên chọn; NULL = theo provider như trước.
ALTER TABLE payments ADD COLUMN method TEXT;
ALTER TABLE payments ADD COLUMN reference TEXT;
ALTER TABLE payments ADD COLUMN note TEXT;
ALTER TABLE payments ADD COLUMN receipt_key TEXT; -- khoá R2 dạng receipts/*, không phục vụ công khai
ALTER TABLE payments ADD COLUMN staff_id TEXT REFERENCES staff(id);
ALTER TABLE payments ADD COLUMN voided_at INTEGER; -- ghi nhầm nên đã huỷ ghi nhận
-- order_id NULL = trả vào công nợ tổng (trừ dần đơn đến hạn trước); có order_id = trả đúng đơn đó.
ALTER TABLE debt_payments ADD COLUMN order_id TEXT REFERENCES orders(id);
ALTER TABLE debt_payments ADD COLUMN reference TEXT;
ALTER TABLE debt_payments ADD COLUMN receipt_key TEXT;
ALTER TABLE debt_payments ADD COLUMN voided_at INTEGER;
CREATE INDEX idx_debt_payments_order ON debt_payments(order_id);
-- Trước đây giao xong là đơn công nợ thành 'paid' dù chưa thu. Trả về 'unpaid' cho đại lý chưa từng trả khoản nào;
-- đại lý đã trả thì hệ thống tự tính lại ở lần ghi nhận hoặc giao hàng kế tiếp.
UPDATE orders SET payment_status = 'unpaid' WHERE on_credit = 1 AND payment_status = 'paid'
  AND NOT EXISTS (SELECT 1 FROM debt_payments d JOIN customer_accounts a ON a.id = d.account_id WHERE a.email = lower(orders.customer_email));
