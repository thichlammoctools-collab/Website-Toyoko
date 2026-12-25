-- Đơn thử (kiểm tra hệ thống): thời điểm chủ cửa hàng đánh dấu. Đơn thử không tính vào doanh thu, báo cáo, công nợ và lương thưởng.
ALTER TABLE orders ADD COLUMN test_at INTEGER;
-- Lý do huỷ một khoản đã ghi nhận.
ALTER TABLE payments ADD COLUMN void_reason TEXT;
