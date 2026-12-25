-- Tạm ẩn nút mua hàng và đặt trước, và thông tin đăng ký doanh nghiệp cho chân trang.
-- Chỉ ghi cho cửa hàng đang chạy (đã có cấu hình trang web); cơ sở dữ liệu mới giữ mặc định của mã nguồn: cho mua bình thường.
INSERT INTO settings (key, value, updated_at)
SELECT 'selling', '{"cart":false,"preorder":false}', unixepoch() * 1000
WHERE EXISTS (SELECT 1 FROM settings WHERE key = 'site') AND NOT EXISTS (SELECT 1 FROM settings WHERE key = 'selling');
INSERT INTO settings (key, value, updated_at)
SELECT 'company', '{"name":"Công ty TNHH Phát triển Quang Phú","taxCode":"0314840881","regDate":"","regPlace":"","representative":"Đỗ Thị Hoa"}', unixepoch() * 1000
WHERE EXISTS (SELECT 1 FROM settings WHERE key = 'site') AND NOT EXISTS (SELECT 1 FROM settings WHERE key = 'company');
