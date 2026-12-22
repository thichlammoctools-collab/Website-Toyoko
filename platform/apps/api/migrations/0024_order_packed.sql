-- Kho đã đối chiếu hàng, dán nhãn và đóng kiện; đơn vẫn ở trạng thái packing cho tới khi giao cho bên vận chuyển.
ALTER TABLE orders ADD COLUMN packed_at INTEGER;
ALTER TABLE orders ADD COLUMN packed_by TEXT REFERENCES staff(id);
