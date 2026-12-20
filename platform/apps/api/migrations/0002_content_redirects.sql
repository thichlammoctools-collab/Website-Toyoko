-- Bài viết, đường dẫn chuyển hướng (giữ thứ hạng Google khi đổi URL).
CREATE TABLE posts (
  id TEXT PRIMARY KEY,
  slug TEXT NOT NULL UNIQUE,
  title TEXT NOT NULL,
  excerpt TEXT,
  content_md TEXT NOT NULL,
  cover_r2_key TEXT,
  kind TEXT NOT NULL DEFAULT 'news' CHECK (kind IN ('news','recruitment','guide','policy')),
  status TEXT NOT NULL DEFAULT 'published' CHECK (status IN ('draft','published','hidden')),
  meta_title TEXT,
  meta_description TEXT,
  published_at INTEGER,
  created_at INTEGER NOT NULL,
  updated_at INTEGER NOT NULL
);
CREATE INDEX idx_posts_status ON posts(status, published_at DESC);

CREATE TABLE redirects (
  from_path TEXT PRIMARY KEY,
  to_path TEXT NOT NULL,
  status_code INTEGER NOT NULL DEFAULT 301 CHECK (status_code IN (301, 302)),
  created_at INTEGER NOT NULL
);

-- Sản phẩm chưa quản lý tồn kho thì vẫn cho đặt (giai đoạn chuyển tiếp trước khi kiểm kê).
ALTER TABLE product_variants ADD COLUMN allow_backorder INTEGER NOT NULL DEFAULT 1;
