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
