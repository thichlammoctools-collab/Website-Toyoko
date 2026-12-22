-- Mốc "đã đọc" của chuông thông báo, riêng từng nhân viên.
ALTER TABLE staff ADD COLUMN notif_seen_at INTEGER NOT NULL DEFAULT 0;
