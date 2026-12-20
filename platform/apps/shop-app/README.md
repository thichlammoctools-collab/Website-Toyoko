# App mua hàng Toyoko (Expo)

Màn hình: danh sách và tìm sản phẩm, chi tiết, giỏ hàng (lưu trên máy), đặt hàng (COD, chuyển khoản VietQR, PayOS khi bật), tra cứu và huỷ đơn.
Dùng chung API `/api/v1` với web. Mỗi lần thanh toán có một khoá chống đặt trùng.

Chạy thử: `pnpm install`, rồi trong thư mục này `npx expo install --fix` (căn phiên bản gói theo Expo SDK) và `npx expo start`.
Địa chỉ API đặt ở `app.json` → `expo.extra.apiBase` (hiện trỏ bản thử).

Chưa làm: đăng nhập khách (cần OTP/SMS), thông báo đẩy, biểu tượng và ảnh khởi động, đóng gói lên cửa hàng ứng dụng (cần tài khoản Apple/Google).
Đã kiểm tra: kiểm tra kiểu (tsc) đạt. Chưa chạy trên máy thật.
