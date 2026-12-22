-- Ảnh đại diện nhân viên: khoá R2 dạng staff/<id>.webp, NULL thì hiện chữ cái đầu của tên.
ALTER TABLE staff ADD COLUMN avatar_key TEXT;
