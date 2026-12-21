-- Đăng ký đại lý từ trang /dai-ly, quản trị liên hệ lại để duyệt, không công khai giá đại lý.
CREATE TABLE dealer_applications (
  id TEXT PRIMARY KEY,
  name TEXT NOT NULL,
  phone TEXT NOT NULL,
  email TEXT,
  company_name TEXT,
  province TEXT,
  note TEXT,
  status TEXT NOT NULL DEFAULT 'new' CHECK (status IN ('new','contacted','approved','rejected')),
  created_at INTEGER NOT NULL
);
CREATE INDEX idx_dealer_applications_created ON dealer_applications(created_at DESC);
