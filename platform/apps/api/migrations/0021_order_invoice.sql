-- Số hóa đơn VAT đã xuất cho đơn. Một hóa đơn có thể gộp nhiều đơn nên không đặt UNIQUE.
ALTER TABLE orders ADD COLUMN invoice_no TEXT;
ALTER TABLE orders ADD COLUMN invoice_date INTEGER; -- 00:00 giờ VN của ngày hóa đơn
