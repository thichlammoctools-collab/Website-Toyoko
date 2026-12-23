-- Kế toán ghi nhận được tiền của đơn thường. Chỉ thêm khi vai trò kế toán vẫn đang được xem thanh toán.
UPDATE roles SET permissions = json_insert(permissions, '$[#]', 'payments.write')
WHERE id = 'role_accountant'
  AND EXISTS (SELECT 1 FROM json_each(roles.permissions) WHERE value = 'payments.read')
  AND NOT EXISTS (SELECT 1 FROM json_each(roles.permissions) WHERE value = 'payments.write');
-- Người giao hàng: chỉ thấy đơn được giao cho mình. Đã có vai trò trùng tên thì giữ nguyên vai trò đó.
INSERT INTO roles (id, name, permissions)
SELECT 'role_delivery', 'Nhân viên giao hàng', '["deliveries.own"]' WHERE NOT EXISTS (SELECT 1 FROM roles WHERE id = 'role_delivery' OR name = 'Nhân viên giao hàng');
