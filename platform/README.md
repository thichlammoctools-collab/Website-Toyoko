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
