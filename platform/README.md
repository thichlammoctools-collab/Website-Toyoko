# Toyoko platform

Hệ thống bán hàng mới (xem tài liệu thiết kế kỹ thuật). Chưa thay thế website hiện tại ở thư mục gốc.

```
apps/api          Worker API (Hono + D1 + R2)
packages/shared   Trạng thái đơn, tính tiền, kiểm tra dữ liệu (dùng chung web, admin, app)
```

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
