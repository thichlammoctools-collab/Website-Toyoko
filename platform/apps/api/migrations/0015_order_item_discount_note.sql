-- Nhân viên giảm giá và ghi chú cho từng sản phẩm. unit_price là giá SAU giảm, nên mọi báo cáo hiện có vẫn đúng.
ALTER TABLE order_items ADD COLUMN unit_discount INTEGER NOT NULL DEFAULT 0 CHECK (unit_discount >= 0); -- số tiền đã giảm trên mỗi sản phẩm
ALTER TABLE order_items ADD COLUMN note TEXT;
