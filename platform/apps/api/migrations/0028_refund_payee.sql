-- Tài khoản nhận tiền hoàn của khách, tách khỏi lý do. Yêu cầu cũ để trống: thông tin nằm sẵn trong cột reason.
ALTER TABLE refund_requests ADD COLUMN payee_bank TEXT;
ALTER TABLE refund_requests ADD COLUMN payee_account_no TEXT;
ALTER TABLE refund_requests ADD COLUMN payee_account_name TEXT;
