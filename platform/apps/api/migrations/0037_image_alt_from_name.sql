-- Mô tả ảnh nhập từ web cũ chỉ là bản sao tên sản phẩm lúc đó, đổi tên thì bị cũ (T26-1100 vẫn ghi 1050W).
-- Để trống thì web tự lấy tên hiện tại. Mô tả ảnh do nhân viên tự viết giữ nguyên.
UPDATE product_images SET alt = NULL WHERE alt = (SELECT name FROM products WHERE id = product_images.product_id);
UPDATE product_images SET alt = NULL WHERE alt = 'Máy khoan đục bê tông Toyoko T26-1100 – 1050W, 26mm, 3 chức năng';
