-- Sửa ba dòng thông số nhập sai từ web cũ. Trang quản trị chưa có ô sửa bảng thông số.
-- Chỉ sửa khi giá trị còn đúng như lúc sai, để không ghi đè nếu đã được chỉnh tay.
UPDATE products SET updated_at = CAST(strftime('%s', 'now') AS INTEGER) * 1000 WHERE id IN (
  SELECT v.product_id FROM product_variants v JOIN product_specs s ON s.product_id = v.product_id
  WHERE (v.sku IN ('T26-850', 'T26-1100') AND s.name = 'Công suất' AND s.value = '1050W')
     OR (v.sku = 'T05LV1' AND s.name = 'Bước sóng' AND s.value = '515mm')
);
UPDATE product_specs SET value = '850W' WHERE name = 'Công suất' AND value = '1050W'
  AND product_id IN (SELECT product_id FROM product_variants WHERE sku = 'T26-850');
UPDATE product_specs SET value = '1100W' WHERE name = 'Công suất' AND value = '1050W'
  AND product_id IN (SELECT product_id FROM product_variants WHERE sku = 'T26-1100');
UPDATE product_specs SET value = '515nm' WHERE name = 'Bước sóng' AND value = '515mm'
  AND product_id IN (SELECT product_id FROM product_variants WHERE sku = 'T05LV1');
