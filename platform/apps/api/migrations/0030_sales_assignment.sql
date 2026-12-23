-- Sale chăm sóc từng đại lý. Sale phụ trách cả kênh bán lẻ nằm ở bảng settings, khoá retail_sales.
-- Quyền mới sales.assign không cấp sẵn cho vai trò nào: chủ cửa hàng (có '*') tự cấp khi cần.
ALTER TABLE customer_accounts ADD COLUMN sales_staff_id TEXT REFERENCES staff(id);
ALTER TABLE customer_accounts ADD COLUMN sales_assigned_at INTEGER;
CREATE INDEX idx_accounts_sales ON customer_accounts(sales_staff_id) WHERE sales_staff_id IS NOT NULL;
