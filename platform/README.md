# Toyoko platform

Hệ thống bán hàng đang chạy tại quangphugroup.com và admin.quangphugroup.com. Website cũ (HTML tĩnh, worker `toyokoquangphu`) đã xóa khỏi repo; bản cuối nằm ở commit `86070db`.

```
apps/api          Worker API (Hono + D1 + R2)
packages/shared   Trạng thái đơn, tính tiền, kiểm tra dữ liệu (dùng chung web, admin, app)
tools             Script chuyển dữ liệu từ website cũ
```

## Cấu trúc apps/api/src

| Thư mục | Nội dung |
|---|---|
| `admin/` | Trang quản trị. Mỗi mảng có `<mảng>.tsx` (đường dẫn, thao tác) và `<mảng>-views.tsx` (giao diện). `index.tsx` chỉ ghép các mảng lại. |
| `admin/views.tsx` | Khung trang, menu và các mảnh giao diện dùng chung. `admin/request.ts`: hàm đọc yêu cầu dùng chung. |
| `web/` | Trang khách hàng. `web/assets/`: CSS, JS, ảnh tĩnh. Sửa tệp nào thì tăng `?v=` ở nơi gọi tệp đó. |
| `routes/` | API JSON `/api/v1`. |
| `data/` | Đọc, ghi cơ sở dữ liệu và quy tắc nghiệp vụ, mỗi tệp một chủ đề. Không chứa giao diện. |
| `lib/` | Tiện ích không phụ thuộc nghiệp vụ. Ngày giờ Việt Nam: luôn dùng `lib/vn-time.ts`. |

Tệp nào dài quá khoảng 300 dòng hoặc ôm hai mảng việc thì tách ra.

## Chạy

```bash
cd platform
pnpm install
pnpm test          # test shared + API (D1 giả lập)
pnpm typecheck
pnpm dev:api       # http://localhost:8787/api/v1/health
cd apps/api && pnpm db:migrate:local   # tạo bảng D1 cục bộ
```

## Deploy tự động (GitHub Actions)

Workflow `.github/workflows/platform-deploy.yml` chạy khi gộp vào `main` có đổi trong `platform/`: kiểm tra kiểu, chạy test, áp dụng migration D1 rồi deploy worker `toyoko-api` (production). Có thể chạy tay ở tab Actions (Run workflow). Nếu test lỗi thì không deploy.

Cần 2 secret trong GitHub (Settings, Secrets and variables, Actions, "New repository secret"). Không để khoá trong repo:

| Secret | Giá trị |
|---|---|
| `CLOUDFLARE_ACCOUNT_ID` | ID tài khoản Cloudflare (trang Workers & Pages, cột phải) |
| `CLOUDFLARE_API_TOKEN` | Token tạo ở dash.cloudflare.com, My Profile, API Tokens, Create Token, Custom token |

Quyền tối thiểu của token (chỉ đúng tài khoản này, không chọn "All accounts"):
- Account, Workers Scripts, Edit
- Account, D1, Edit
- Account, Account Settings, Read

Nếu bước deploy báo thiếu quyền R2 hoặc Images thì thêm đúng quyền được nêu trong lỗi. Nên đặt hạn dùng cho token và thay định kỳ.

Tuỳ chọn: tạo môi trường `production` (Settings, Environments) và bật "Required reviewers" để phải bấm duyệt trước mỗi lần deploy.
