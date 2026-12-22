-- Bảo hành mua qua đại lý thì ghi rõ đại lý nào đã bán. Phiếu cũ để trống.
ALTER TABLE warranties ADD COLUMN dealer_id TEXT REFERENCES customer_accounts(id);
CREATE INDEX idx_warranties_dealer ON warranties(dealer_id);
-- Ảnh sản phẩm khi mua (tối đa 2), JSON mảng khoá R2 dạng warranty/*. Không phục vụ công khai, chỉ nhân viên xem.
ALTER TABLE warranties ADD COLUMN images TEXT;
