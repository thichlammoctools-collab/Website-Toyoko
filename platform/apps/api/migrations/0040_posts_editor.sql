-- Bài viết soạn trong quản trị: danh mục bài, nội dung HTML, sản phẩm liên quan.
-- Hẹn giờ: status = 'published' và published_at ở tương lai; web chỉ hiện khi đã tới giờ.
CREATE TABLE post_categories (
  id TEXT PRIMARY KEY,
  slug TEXT NOT NULL UNIQUE,
  name TEXT NOT NULL,
  description TEXT,
  sort_order INTEGER NOT NULL DEFAULT 0,
  created_at INTEGER NOT NULL,
  updated_at INTEGER NOT NULL
);

ALTER TABLE posts ADD COLUMN category_id TEXT REFERENCES post_categories(id) ON DELETE SET NULL;
ALTER TABLE posts ADD COLUMN content_html TEXT NOT NULL DEFAULT '';
ALTER TABLE posts ADD COLUMN cover_alt TEXT;
CREATE INDEX idx_posts_category ON posts(category_id, published_at DESC);

CREATE TABLE post_products (
  post_id TEXT NOT NULL REFERENCES posts(id) ON DELETE CASCADE,
  product_id TEXT NOT NULL REFERENCES products(id) ON DELETE CASCADE,
  sort_order INTEGER NOT NULL DEFAULT 0,
  PRIMARY KEY (post_id, product_id)
);
CREATE INDEX idx_post_products_product ON post_products(product_id);

-- Bài tuyển dụng cũ chuyển từ website trước, chưa từng hiện trên web mới: để nháp, chủ cửa hàng xem lại rồi tự đăng.
UPDATE posts SET status = 'draft';
UPDATE posts SET content_html = '<h2>Mô tả công việc</h2><p>Công ty TNHH Quang Phú đang tuyển dụng <strong>Kỹ thuật viên Bảo hành</strong> cho các vị trí tại TP.HCM.</p><h3>Yêu cầu</h3><ul><li>Tốt nghiệp Trung cấp/Cao đẳng ngành Điện - Cơ khí</li><li>Có kinh nghiệm sửa chữa máy cầm tay điện (ưu tiên)</li></ul><h3>Quyền lợi</h3><ul><li>Lương: 8-15 triệu/tháng</li><li>Đóng đầy đủ BHXH, BHYT</li></ul>'
WHERE id = 'pst_tuyen-dung-ky-thuat-2024';
