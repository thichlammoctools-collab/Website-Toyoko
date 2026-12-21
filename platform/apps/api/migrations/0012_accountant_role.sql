-- Kế toán: thêm xem công nợ, ghi nhận trả nợ, duyệt hoàn tiền. Chỉ đổi khi vai trò còn nguyên quyền mặc định, không ghi đè phần chủ cửa hàng đã tự chỉnh.
UPDATE roles SET permissions = '["orders.read","refunds.write","payments.read","debts.read","debts.write","reports.read","exports.write"]'
WHERE id = 'role_accountant' AND permissions = '["orders.read","reports.read","exports.write","payments.read"]';
