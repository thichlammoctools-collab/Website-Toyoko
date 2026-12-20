# App quản lý Toyoko (Expo, cho nhân viên)

Đăng nhập bằng tài khoản nhân viên của trang quản trị (quyền theo vai trò). Màn hình: danh sách đơn (lọc trạng thái, tìm kiếm, kéo để làm mới), chi tiết đơn với các nút xử lý theo trạng thái (xác nhận, đóng gói, bàn giao, đang giao, giao thành công, hoàn tất, huỷ, ghi nhận nhận tiền), tồn kho (nhập kho, kiểm kê).
Dùng API `/api/v1/staff/*` (Bearer token, cùng bảng phiên với trang quản trị, hết hạn sau 12 giờ).

Chạy thử: `pnpm install`, trong thư mục này `npx expo install --fix` rồi `npx expo start`. Địa chỉ API ở `app.json` → `expo.extra.apiBase`.
Chưa làm: thông báo đẩy khi có đơn mới (cần cấu hình Expo push và tài khoản Apple/Google), tạo vận đơn GHN từ app, hoàn tiền.
Đã kiểm tra: tsc đạt, API có test. Chưa chạy trên máy thật.
