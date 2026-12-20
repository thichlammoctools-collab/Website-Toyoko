-- Hạng đại lý: nhóm có ngưỡng doanh số 12 tháng gần nhất để đạt hạng (NULL = không xét hạng tự động).
ALTER TABLE customer_groups ADD COLUMN rank_min_sales INTEGER CHECK (rank_min_sales >= 0);
