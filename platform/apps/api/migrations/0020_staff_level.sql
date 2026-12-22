-- Phân cấp nhân sự: 1 là cao nhất. Người quản lý trực tiếp luôn ở cấp cao hơn (số nhỏ hơn) nên không thể quản lý vòng tròn.
ALTER TABLE staff ADD COLUMN level INTEGER NOT NULL DEFAULT 4 CHECK (level BETWEEN 1 AND 5);
ALTER TABLE staff ADD COLUMN manager_id TEXT REFERENCES staff(id);
CREATE INDEX idx_staff_manager ON staff(manager_id);
UPDATE staff SET level = 1 WHERE role_id IN (SELECT id FROM roles WHERE permissions LIKE '%"*"%');
