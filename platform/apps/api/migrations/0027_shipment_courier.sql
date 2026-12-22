-- Người đi giao đơn tự giao: nhân viên (kèm tên tại thời điểm giao) hoặc người ngoài không có tài khoản.
ALTER TABLE shipments ADD COLUMN courier_staff_id TEXT;
ALTER TABLE shipments ADD COLUMN courier_name TEXT;
ALTER TABLE shipments ADD COLUMN courier_phone TEXT;
