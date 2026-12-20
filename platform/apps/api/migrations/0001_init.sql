-- Lược đồ khởi tạo hệ thống bán hàng Toyoko.
-- Quy ước: id TEXT (uuid), thời gian INTEGER (unix ms), tiền INTEGER (VNĐ).

-- ───────────── Sản phẩm ─────────────
CREATE TABLE categories (
  id TEXT PRIMARY KEY,
  slug TEXT NOT NULL UNIQUE,
  name TEXT NOT NULL,
  parent_id TEXT REFERENCES categories(id) ON DELETE SET NULL,
  sort_order INTEGER NOT NULL DEFAULT 0,
  description TEXT,
  image_key TEXT,
  meta_title TEXT,
  meta_description TEXT,
  is_visible INTEGER NOT NULL DEFAULT 1,
  created_at INTEGER NOT NULL,
  updated_at INTEGER NOT NULL
);

CREATE TABLE products (
  id TEXT PRIMARY KEY,
  slug TEXT NOT NULL UNIQUE,
  name TEXT NOT NULL,
  brand TEXT NOT NULL DEFAULT 'Toyoko',
  category_id TEXT REFERENCES categories(id) ON DELETE SET NULL,
  short_description TEXT,
  description_html TEXT,
  warranty_months INTEGER NOT NULL DEFAULT 6,
  status TEXT NOT NULL DEFAULT 'active' CHECK (status IN ('draft','active','hidden','discontinued')),
  is_featured INTEGER NOT NULL DEFAULT 0,
  meta_title TEXT,
  meta_description TEXT,
  legacy_id TEXT,
  created_at INTEGER NOT NULL,
  updated_at INTEGER NOT NULL
);
CREATE INDEX idx_products_category ON products(category_id, status);
CREATE INDEX idx_products_created ON products(status, created_at DESC);

CREATE TABLE product_variants (
  id TEXT PRIMARY KEY,
  product_id TEXT NOT NULL REFERENCES products(id) ON DELETE CASCADE,
  sku TEXT NOT NULL UNIQUE,
  barcode TEXT,
  name TEXT,
  unit TEXT NOT NULL DEFAULT 'cái',
  price_retail INTEGER NOT NULL CHECK (price_retail >= 0),
  price_dealer INTEGER CHECK (price_dealer >= 0),
  price_compare INTEGER CHECK (price_compare >= 0),
  cost_price INTEGER CHECK (cost_price >= 0),
  weight_g INTEGER NOT NULL DEFAULT 1000,
  length_cm INTEGER, width_cm INTEGER, height_cm INTEGER,
  track_serial INTEGER NOT NULL DEFAULT 0,
  is_default INTEGER NOT NULL DEFAULT 0,
  is_active INTEGER NOT NULL DEFAULT 1,
  sort_order INTEGER NOT NULL DEFAULT 0,
  created_at INTEGER NOT NULL,
  updated_at INTEGER NOT NULL
);
CREATE INDEX idx_variants_product ON product_variants(product_id);
CREATE INDEX idx_variants_barcode ON product_variants(barcode);

CREATE TABLE product_specs (
  id TEXT PRIMARY KEY,
  product_id TEXT NOT NULL REFERENCES products(id) ON DELETE CASCADE,
  name TEXT NOT NULL,
  value TEXT NOT NULL,
  sort_order INTEGER NOT NULL DEFAULT 0
);
CREATE INDEX idx_specs_product ON product_specs(product_id, sort_order);

CREATE TABLE product_images (
  id TEXT PRIMARY KEY,
  product_id TEXT NOT NULL REFERENCES products(id) ON DELETE CASCADE,
  variant_id TEXT REFERENCES product_variants(id) ON DELETE SET NULL,
  r2_key TEXT NOT NULL,
  alt TEXT,
  width INTEGER, height INTEGER,
  sort_order INTEGER NOT NULL DEFAULT 0
);
CREATE INDEX idx_images_product ON product_images(product_id, sort_order);

CREATE TABLE product_faqs (
  id TEXT PRIMARY KEY,
  product_id TEXT REFERENCES products(id) ON DELETE CASCADE, -- NULL = câu hỏi chung của cửa hàng
  question TEXT NOT NULL,
  answer TEXT NOT NULL,
  sort_order INTEGER NOT NULL DEFAULT 0
);

-- ───────────── Khách hàng, nhân viên ─────────────
CREATE TABLE customers (
  id TEXT PRIMARY KEY,
  phone TEXT NOT NULL UNIQUE,
  name TEXT,
  email TEXT,
  password_hash TEXT,
  type TEXT NOT NULL DEFAULT 'retail' CHECK (type IN ('retail','dealer')),
  company_name TEXT,
  tax_code TEXT,
  invoice_address TEXT,
  invoice_email TEXT,
  note TEXT,
  is_blocked INTEGER NOT NULL DEFAULT 0,
  created_at INTEGER NOT NULL,
  updated_at INTEGER NOT NULL
);

CREATE TABLE customer_addresses (
  id TEXT PRIMARY KEY,
  customer_id TEXT NOT NULL REFERENCES customers(id) ON DELETE CASCADE,
  recipient_name TEXT NOT NULL,
  phone TEXT NOT NULL,
  province_code TEXT NOT NULL,
  province_name TEXT NOT NULL,
  ward_code TEXT NOT NULL,
  ward_name TEXT NOT NULL,
  street TEXT NOT NULL,
  carrier_codes TEXT, -- JSON: mã địa giới theo từng hãng {ghn:{districtId,wardCode},...}
  is_default INTEGER NOT NULL DEFAULT 0,
  created_at INTEGER NOT NULL
);
CREATE INDEX idx_addresses_customer ON customer_addresses(customer_id);

CREATE TABLE roles (
  id TEXT PRIMARY KEY,
  name TEXT NOT NULL UNIQUE,
  permissions TEXT NOT NULL DEFAULT '[]' -- JSON mảng quyền, ví dụ ["orders.read","orders.write"]
);

CREATE TABLE staff (
  id TEXT PRIMARY KEY,
  email TEXT NOT NULL UNIQUE,
  name TEXT NOT NULL,
  password_hash TEXT NOT NULL,
  role_id TEXT NOT NULL REFERENCES roles(id),
  warehouse_ids TEXT, -- JSON, NULL = mọi kho
  is_active INTEGER NOT NULL DEFAULT 1,
  last_login_at INTEGER,
  created_at INTEGER NOT NULL,
  updated_at INTEGER NOT NULL
);

CREATE TABLE sessions (
  id TEXT PRIMARY KEY, -- băm của refresh token
  subject_type TEXT NOT NULL CHECK (subject_type IN ('customer','staff')),
  subject_id TEXT NOT NULL,
  device TEXT,
  ip TEXT,
  expires_at INTEGER NOT NULL,
  revoked_at INTEGER,
  created_at INTEGER NOT NULL
);
CREATE INDEX idx_sessions_subject ON sessions(subject_type, subject_id);

CREATE TABLE otp_codes (
  id TEXT PRIMARY KEY,
  phone TEXT NOT NULL,
  purpose TEXT NOT NULL CHECK (purpose IN ('login','warranty_activate','reset_password')),
  code_hash TEXT NOT NULL,
  attempts INTEGER NOT NULL DEFAULT 0,
  expires_at INTEGER NOT NULL,
  used_at INTEGER,
  created_at INTEGER NOT NULL
);
CREATE INDEX idx_otp_phone ON otp_codes(phone, purpose, created_at DESC);

CREATE TABLE push_tokens (
  id TEXT PRIMARY KEY,
  subject_type TEXT NOT NULL CHECK (subject_type IN ('customer','staff')),
  subject_id TEXT NOT NULL,
  token TEXT NOT NULL UNIQUE,
  platform TEXT NOT NULL CHECK (platform IN ('ios','android','web')),
  created_at INTEGER NOT NULL
);

-- ───────────── Kho ─────────────
CREATE TABLE warehouses (
  id TEXT PRIMARY KEY,
  code TEXT NOT NULL UNIQUE,
  name TEXT NOT NULL,
  phone TEXT,
  province_code TEXT, ward_code TEXT, street TEXT,
  carrier_codes TEXT,
  is_default INTEGER NOT NULL DEFAULT 0,
  is_active INTEGER NOT NULL DEFAULT 1,
  created_at INTEGER NOT NULL
);

CREATE TABLE inventory (
  variant_id TEXT NOT NULL REFERENCES product_variants(id) ON DELETE CASCADE,
  warehouse_id TEXT NOT NULL REFERENCES warehouses(id) ON DELETE CASCADE,
  on_hand INTEGER NOT NULL DEFAULT 0,
  reserved INTEGER NOT NULL DEFAULT 0 CHECK (reserved >= 0),
  reorder_point INTEGER NOT NULL DEFAULT 0,
  updated_at INTEGER NOT NULL,
  PRIMARY KEY (variant_id, warehouse_id)
);

CREATE TABLE stock_documents (
  id TEXT PRIMARY KEY,
  code TEXT NOT NULL UNIQUE,
  type TEXT NOT NULL CHECK (type IN ('receipt','issue','transfer','stocktake','adjustment')),
  status TEXT NOT NULL DEFAULT 'draft' CHECK (status IN ('draft','posted','cancelled')),
  warehouse_id TEXT NOT NULL REFERENCES warehouses(id),
  to_warehouse_id TEXT REFERENCES warehouses(id),
  supplier TEXT,
  note TEXT,
  created_by TEXT REFERENCES staff(id),
  posted_at INTEGER,
  created_at INTEGER NOT NULL
);

CREATE TABLE stock_document_lines (
  id TEXT PRIMARY KEY,
  document_id TEXT NOT NULL REFERENCES stock_documents(id) ON DELETE CASCADE,
  variant_id TEXT NOT NULL REFERENCES product_variants(id),
  quantity INTEGER NOT NULL,
  unit_cost INTEGER,
  serials TEXT -- JSON mảng serial
);

-- Nhật ký biến động tồn: chỉ thêm, không sửa/xoá.
CREATE TABLE stock_movements (
  id TEXT PRIMARY KEY,
  variant_id TEXT NOT NULL REFERENCES product_variants(id),
  warehouse_id TEXT NOT NULL REFERENCES warehouses(id),
  delta_on_hand INTEGER NOT NULL DEFAULT 0,
  delta_reserved INTEGER NOT NULL DEFAULT 0,
  reason TEXT NOT NULL CHECK (reason IN ('receipt','issue','transfer_in','transfer_out','stocktake','adjustment','order_reserve','order_release','order_deduct','order_restock')),
  ref_type TEXT, ref_id TEXT,
  staff_id TEXT,
  created_at INTEGER NOT NULL
);
CREATE INDEX idx_movements_variant ON stock_movements(variant_id, created_at DESC);
CREATE INDEX idx_movements_ref ON stock_movements(ref_type, ref_id);

CREATE TABLE serials (
  serial TEXT PRIMARY KEY,
  variant_id TEXT NOT NULL REFERENCES product_variants(id),
  warehouse_id TEXT REFERENCES warehouses(id),
  status TEXT NOT NULL DEFAULT 'in_stock' CHECK (status IN ('in_stock','sold','in_warranty_repair','scrapped','dealer')),
  order_item_id TEXT,
  received_at INTEGER,
  sold_at INTEGER
);
CREATE INDEX idx_serials_variant ON serials(variant_id, status);

-- ───────────── Giỏ hàng, mã giảm giá ─────────────
CREATE TABLE carts (
  id TEXT PRIMARY KEY,
  customer_id TEXT UNIQUE REFERENCES customers(id) ON DELETE CASCADE,
  updated_at INTEGER NOT NULL
);
CREATE TABLE cart_items (
  cart_id TEXT NOT NULL REFERENCES carts(id) ON DELETE CASCADE,
  variant_id TEXT NOT NULL REFERENCES product_variants(id) ON DELETE CASCADE,
  quantity INTEGER NOT NULL CHECK (quantity > 0),
  PRIMARY KEY (cart_id, variant_id)
);

CREATE TABLE coupons (
  id TEXT PRIMARY KEY,
  code TEXT NOT NULL UNIQUE,
  kind TEXT NOT NULL CHECK (kind IN ('percent','amount','free_shipping')),
  value INTEGER NOT NULL DEFAULT 0,
  max_discount INTEGER,
  min_subtotal INTEGER NOT NULL DEFAULT 0,
  usage_limit INTEGER,
  per_customer_limit INTEGER,
  used_count INTEGER NOT NULL DEFAULT 0,
  customer_type TEXT CHECK (customer_type IN ('retail','dealer')),
  starts_at INTEGER, ends_at INTEGER,
  is_active INTEGER NOT NULL DEFAULT 1,
  created_at INTEGER NOT NULL
);

-- ───────────── Đơn hàng ─────────────
CREATE TABLE orders (
  id TEXT PRIMARY KEY,
  code TEXT NOT NULL UNIQUE,
  customer_id TEXT REFERENCES customers(id),
  channel TEXT NOT NULL CHECK (channel IN ('web','app','admin')),
  status TEXT NOT NULL,
  payment_method TEXT NOT NULL CHECK (payment_method IN ('cod','payos','vnpay','momo','bank_transfer')),
  payment_status TEXT NOT NULL DEFAULT 'unpaid' CHECK (payment_status IN ('unpaid','paid','partially_refunded','refunded')),
  subtotal INTEGER NOT NULL,
  discount INTEGER NOT NULL DEFAULT 0,
  shipping_fee INTEGER NOT NULL DEFAULT 0,
  total INTEGER NOT NULL,
  coupon_code TEXT,
  customer_name TEXT NOT NULL,
  customer_phone TEXT NOT NULL,
  customer_email TEXT,
  shipping_address TEXT NOT NULL, -- JSON bản chụp địa chỉ tại lúc đặt
  shipping_carrier TEXT,
  shipping_service TEXT,
  warehouse_id TEXT REFERENCES warehouses(id),
  invoice_info TEXT, -- JSON {companyName,taxCode,address,email}
  customer_note TEXT,
  payment_expires_at INTEGER,
  confirmed_at INTEGER, delivered_at INTEGER, cancelled_at INTEGER,
  cancel_reason TEXT,
  created_by TEXT REFERENCES staff(id),
  created_at INTEGER NOT NULL,
  updated_at INTEGER NOT NULL
);
CREATE INDEX idx_orders_status ON orders(status, created_at DESC);
CREATE INDEX idx_orders_customer ON orders(customer_id, created_at DESC);
CREATE INDEX idx_orders_phone ON orders(customer_phone);
CREATE INDEX idx_orders_created ON orders(created_at DESC);

CREATE TABLE order_items (
  id TEXT PRIMARY KEY,
  order_id TEXT NOT NULL REFERENCES orders(id) ON DELETE CASCADE,
  variant_id TEXT REFERENCES product_variants(id),
  sku TEXT NOT NULL,
  name TEXT NOT NULL,
  unit_price INTEGER NOT NULL,
  quantity INTEGER NOT NULL CHECK (quantity > 0),
  cost_price INTEGER,
  serials TEXT -- JSON
);
CREATE INDEX idx_order_items_order ON order_items(order_id);

CREATE TABLE order_events (
  id TEXT PRIMARY KEY,
  order_id TEXT NOT NULL REFERENCES orders(id) ON DELETE CASCADE,
  from_status TEXT,
  to_status TEXT NOT NULL,
  actor_type TEXT NOT NULL CHECK (actor_type IN ('customer','staff','system','webhook')),
  actor_id TEXT,
  reason TEXT,
  created_at INTEGER NOT NULL
);
CREATE INDEX idx_order_events_order ON order_events(order_id, created_at);

CREATE TABLE order_notes (
  id TEXT PRIMARY KEY,
  order_id TEXT NOT NULL REFERENCES orders(id) ON DELETE CASCADE,
  staff_id TEXT REFERENCES staff(id),
  body TEXT NOT NULL,
  created_at INTEGER NOT NULL
);

CREATE TABLE coupon_redemptions (
  id TEXT PRIMARY KEY,
  coupon_id TEXT NOT NULL REFERENCES coupons(id),
  order_id TEXT NOT NULL REFERENCES orders(id) ON DELETE CASCADE,
  customer_phone TEXT NOT NULL,
  amount INTEGER NOT NULL,
  created_at INTEGER NOT NULL
);

-- ───────────── Thanh toán ─────────────
CREATE TABLE payments (
  id TEXT PRIMARY KEY,
  order_id TEXT NOT NULL REFERENCES orders(id),
  provider TEXT NOT NULL CHECK (provider IN ('payos','vnpay','momo','cod','bank_transfer')),
  amount INTEGER NOT NULL,
  status TEXT NOT NULL CHECK (status IN ('pending','succeeded','failed','cancelled','expired')),
  provider_ref TEXT,
  checkout_url TEXT,
  qr_code TEXT,
  raw TEXT,
  paid_at INTEGER,
  created_at INTEGER NOT NULL
);
CREATE INDEX idx_payments_order ON payments(order_id);
CREATE UNIQUE INDEX idx_payments_provider_ref ON payments(provider, provider_ref) WHERE provider_ref IS NOT NULL;

CREATE TABLE refunds (
  id TEXT PRIMARY KEY,
  order_id TEXT NOT NULL REFERENCES orders(id),
  payment_id TEXT REFERENCES payments(id),
  amount INTEGER NOT NULL CHECK (amount > 0),
  method TEXT NOT NULL,
  note TEXT,
  approved_by TEXT REFERENCES staff(id),
  created_at INTEGER NOT NULL
);

-- ───────────── Vận chuyển ─────────────
CREATE TABLE shipments (
  id TEXT PRIMARY KEY,
  order_id TEXT NOT NULL REFERENCES orders(id),
  carrier TEXT NOT NULL CHECK (carrier IN ('ghn','ghtk','viettelpost','store')),
  tracking_code TEXT,
  service TEXT,
  fee INTEGER,
  cod_amount INTEGER NOT NULL DEFAULT 0,
  weight_g INTEGER,
  status TEXT NOT NULL DEFAULT 'created',
  label_r2_key TEXT,
  raw TEXT,
  cod_reconciliation_id TEXT,
  created_at INTEGER NOT NULL,
  updated_at INTEGER NOT NULL
);
CREATE INDEX idx_shipments_order ON shipments(order_id);
CREATE UNIQUE INDEX idx_shipments_tracking ON shipments(carrier, tracking_code) WHERE tracking_code IS NOT NULL;

CREATE TABLE shipment_events (
  id TEXT PRIMARY KEY,
  shipment_id TEXT NOT NULL REFERENCES shipments(id) ON DELETE CASCADE,
  carrier_status TEXT NOT NULL,
  description TEXT,
  occurred_at INTEGER NOT NULL,
  created_at INTEGER NOT NULL
);

CREATE TABLE cod_reconciliations (
  id TEXT PRIMARY KEY,
  carrier TEXT NOT NULL,
  period_from INTEGER NOT NULL,
  period_to INTEGER NOT NULL,
  total_cod INTEGER NOT NULL,
  total_fee INTEGER NOT NULL,
  received INTEGER NOT NULL,
  difference INTEGER NOT NULL,
  file_r2_key TEXT,
  note TEXT,
  created_by TEXT REFERENCES staff(id),
  created_at INTEGER NOT NULL
);

CREATE TABLE returns (
  id TEXT PRIMARY KEY,
  order_id TEXT NOT NULL REFERENCES orders(id),
  reason TEXT NOT NULL,
  status TEXT NOT NULL DEFAULT 'requested' CHECK (status IN ('requested','approved','received','rejected','refunded')),
  restock INTEGER NOT NULL DEFAULT 1,
  note TEXT,
  created_at INTEGER NOT NULL,
  updated_at INTEGER NOT NULL
);
CREATE TABLE return_items (
  id TEXT PRIMARY KEY,
  return_id TEXT NOT NULL REFERENCES returns(id) ON DELETE CASCADE,
  order_item_id TEXT NOT NULL REFERENCES order_items(id),
  quantity INTEGER NOT NULL CHECK (quantity > 0),
  condition TEXT
);

-- ───────────── Bảo hành ─────────────
CREATE TABLE warranties (
  id TEXT PRIMARY KEY,
  code TEXT NOT NULL UNIQUE,
  serial TEXT NOT NULL UNIQUE REFERENCES serials(serial),
  variant_id TEXT NOT NULL REFERENCES product_variants(id),
  customer_id TEXT REFERENCES customers(id),
  phone TEXT NOT NULL,
  source TEXT NOT NULL CHECK (source IN ('online','dealer','store')),
  order_id TEXT REFERENCES orders(id),
  activated_at INTEGER NOT NULL,
  expires_at INTEGER NOT NULL,
  reminder_sent_at INTEGER,
  created_at INTEGER NOT NULL
);
CREATE INDEX idx_warranties_phone ON warranties(phone);
CREATE INDEX idx_warranties_expires ON warranties(expires_at);

CREATE TABLE warranty_claims (
  id TEXT PRIMARY KEY,
  warranty_id TEXT NOT NULL REFERENCES warranties(id),
  description TEXT NOT NULL,
  images TEXT, -- JSON mảng khoá R2
  status TEXT NOT NULL DEFAULT 'received' CHECK (status IN ('received','repairing','done','rejected')),
  technician_id TEXT REFERENCES staff(id),
  resolution TEXT,
  created_at INTEGER NOT NULL,
  updated_at INTEGER NOT NULL
);

-- ───────────── Kế toán, hệ thống ─────────────
CREATE TABLE export_jobs (
  id TEXT PRIMARY KEY,
  type TEXT NOT NULL CHECK (type IN ('misa_sales','misa_stock_issue','misa_receipt','misa_items','misa_customers','einvoice')),
  period_from INTEGER NOT NULL,
  period_to INTEGER NOT NULL,
  status TEXT NOT NULL DEFAULT 'queued' CHECK (status IN ('queued','running','done','failed')),
  file_r2_key TEXT,
  error TEXT,
  created_by TEXT REFERENCES staff(id),
  created_at INTEGER NOT NULL,
  finished_at INTEGER
);

CREATE TABLE misa_mappings (
  entity_type TEXT NOT NULL CHECK (entity_type IN ('variant','customer','warehouse','account','payment_method')),
  entity_id TEXT NOT NULL,
  misa_code TEXT NOT NULL,
  PRIMARY KEY (entity_type, entity_id)
);

CREATE TABLE webhook_logs (
  id TEXT PRIMARY KEY,
  source TEXT NOT NULL,
  event_key TEXT, -- khoá chống xử lý trùng (mã giao dịch / mã vận đơn + trạng thái)
  signature_valid INTEGER NOT NULL,
  payload TEXT NOT NULL,
  processed_at INTEGER,
  error TEXT,
  created_at INTEGER NOT NULL
);
CREATE UNIQUE INDEX idx_webhook_event ON webhook_logs(source, event_key) WHERE event_key IS NOT NULL;

CREATE TABLE audit_logs (
  id TEXT PRIMARY KEY,
  staff_id TEXT,
  action TEXT NOT NULL,
  entity_type TEXT NOT NULL,
  entity_id TEXT,
  before_json TEXT,
  after_json TEXT,
  ip TEXT,
  created_at INTEGER NOT NULL
);
CREATE INDEX idx_audit_entity ON audit_logs(entity_type, entity_id, created_at DESC);

CREATE TABLE settings (
  key TEXT PRIMARY KEY,
  value TEXT NOT NULL,
  updated_at INTEGER NOT NULL
);

-- Dữ liệu ban đầu
INSERT INTO roles (id, name, permissions) VALUES
  ('role_owner', 'Chủ cửa hàng', '["*"]'),
  ('role_sales', 'Nhân viên bán hàng', '["orders.read","orders.write","customers.read","products.read","inventory.read","warranty.read","warranty.write"]'),
  ('role_warehouse', 'Nhân viên kho', '["orders.read","inventory.read","inventory.write","shipments.write","products.read"]'),
  ('role_accountant', 'Kế toán', '["orders.read","reports.read","exports.write","payments.read"]');
