-- Tình trạng hàng hiện trên web và gửi Google, cửa hàng tự đặt cho từng phiên bản (quy tắc ở src/data/stock-status.ts).
ALTER TABLE product_variants ADD COLUMN stock_status TEXT NOT NULL DEFAULT 'in_stock' CHECK (stock_status IN ('in_stock','backorder','out_of_stock'));
-- Mã đang nhận đặt đều chuyển sang Còn hàng theo yêu cầu cửa hàng; mã đã tắt nhận đặt và chưa nhập tồn thì vẫn là tạm hết hàng.
UPDATE product_variants SET stock_status = 'out_of_stock' WHERE allow_backorder = 0 AND id NOT IN (SELECT variant_id FROM inventory);
-- Đổi ngày cập nhật trong sitemap để Google đọc lại, giữ nguyên thứ tự "Mới cập nhật" ở trang quản trị.
WITH r AS MATERIALIZED (SELECT id, ROW_NUMBER() OVER (ORDER BY updated_at DESC, id) AS n FROM products WHERE status = 'active')
UPDATE products SET updated_at = CAST(strftime('%s', 'now') AS INTEGER) * 1000 - r.n FROM r WHERE r.id = products.id;
