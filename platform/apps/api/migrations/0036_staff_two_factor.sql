-- Xác thực hai lớp cho nhân viên: mỗi người tự bật ở trang Tài khoản của tôi.
ALTER TABLE staff ADD COLUMN totp_secret TEXT;      -- khoá TOTP đã mã hoá bằng SETTINGS_KEY (JSON {iv, ct})
ALTER TABLE staff ADD COLUMN totp_on_at INTEGER;    -- lúc bật; NULL là chưa bật (có thể đang cài dở)
ALTER TABLE staff ADD COLUMN totp_step INTEGER;     -- bước 30 giây của mã dùng gần nhất, để một mã không dùng được hai lần
ALTER TABLE staff ADD COLUMN totp_recovery TEXT;    -- JSON các mã dự phòng còn lại, chỉ lưu bản băm
