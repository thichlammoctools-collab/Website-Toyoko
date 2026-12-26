-- Video YouTube, TikTok của khách hàng, đối tác gắn vào sản phẩm. Chỉ lưu mã video, web phát bằng trình phát chính thức.
CREATE TABLE product_videos (
  id TEXT PRIMARY KEY,
  product_id TEXT NOT NULL REFERENCES products(id) ON DELETE CASCADE,
  provider TEXT NOT NULL CHECK (provider IN ('youtube','tiktok')),
  video_id TEXT NOT NULL,
  url TEXT NOT NULL,
  title TEXT,
  author TEXT, -- tên kênh hoặc @tài khoản đăng video
  source TEXT NOT NULL DEFAULT 'customer' CHECK (source IN ('customer','partner','shop')),
  is_vertical INTEGER NOT NULL DEFAULT 0,
  sort_order INTEGER NOT NULL DEFAULT 0,
  created_at INTEGER NOT NULL,
  UNIQUE (product_id, provider, video_id)
);
CREATE INDEX idx_videos_product ON product_videos(product_id, sort_order);
