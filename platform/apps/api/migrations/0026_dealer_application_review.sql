-- Duyệt đăng ký đại lý trong quản trị: ai xử lý, lúc nào, lý do từ chối, tài khoản đã tạo.
ALTER TABLE dealer_applications ADD COLUMN reject_reason TEXT;
ALTER TABLE dealer_applications ADD COLUMN handled_by TEXT;
ALTER TABLE dealer_applications ADD COLUMN handled_at INTEGER;
ALTER TABLE dealer_applications ADD COLUMN account_id TEXT;
