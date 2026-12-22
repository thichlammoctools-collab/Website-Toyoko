-- Tách 3 quyền từ quyền đang dùng chung: vai trò nào đang làm được việc nào thì có sẵn quyền mới đó.
-- audit.read không cấp cho ai (trước đây chỉ chủ cửa hàng, vốn đã có '*').
UPDATE roles SET permissions = json_insert(permissions, '$[#]', 'dealers.approve')
WHERE EXISTS (SELECT 1 FROM json_each(roles.permissions) WHERE value = 'customers.write')
  AND NOT EXISTS (SELECT 1 FROM json_each(roles.permissions) WHERE value = 'dealers.approve');
UPDATE roles SET permissions = json_insert(permissions, '$[#]', 'groups.write')
WHERE EXISTS (SELECT 1 FROM json_each(roles.permissions) WHERE value = 'customers.write')
  AND NOT EXISTS (SELECT 1 FROM json_each(roles.permissions) WHERE value = 'groups.write');
UPDATE roles SET permissions = json_insert(permissions, '$[#]', 'reports.export')
WHERE EXISTS (SELECT 1 FROM json_each(roles.permissions) WHERE value = 'reports.read')
  AND NOT EXISTS (SELECT 1 FROM json_each(roles.permissions) WHERE value = 'reports.export');
