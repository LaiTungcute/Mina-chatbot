# Hướng dẫn Triển khai Giai đoạn 2 — AURORA-AI (MINA AI) lên Cloudflare Workers + D1

Tài liệu này hướng dẫn từng bước triển khai Backend Worker mới (`backend-worker/`) lên **Cloudflare Workers + Cloudflare D1 (Free Tier)** và kết nối với **Cloudflare Pages Frontend**, giữ nguyên `backend/` làm bản dự phòng.

> **Lưu ý trên Windows PowerShell:** Nếu PowerShell báo lỗi chặn chạy `.ps1` (*running scripts is disabled*), hãy dùng `npm.cmd` và `npx.cmd` thay cho `npm` và `npx`, hoặc chạy bằng **Command Prompt (`cmd`)**.

---

## Bước 1: Kiểm tra tài khoản Cloudflare & Wrangler CLI

Di chuyển vào thư mục `backend-worker/`:

```cmd
cd backend-worker
npx.cmd wrangler whoami
```

Nếu chưa đăng nhập Cloudflare, chạy:

```cmd
npx.cmd wrangler login
```

Kiểm tra các Worker hiện có trên tài khoản để chắc chắn tên `aurora-ai-backend` trong `wrangler.toml` không trùng hoặc ghi đè Worker cũ của bạn:

```cmd
npx.cmd wrangler deployments list
```

*(Nếu đã có Worker trùng tên `aurora-ai-backend`, hãy đổi trường `name` ở dòng 1 trong `backend-worker/wrangler.toml` sang tên khác, ví dụ `mina-ai-backend-worker`.)*

---

## Bước 2: Tạo Cloudflare D1 Database & cập nhật `wrangler.toml`

1. Tạo database D1 mới (nên tạo mới để tách biệt hoàn toàn):

```cmd
npx.cmd wrangler d1 create aurora-ai-db
```

2. Lệnh trên sẽ trả về khối cấu hình chứa `database_id` (dạng UUID, ví dụ `xxxxxxxx-xxxx-xxxx-xxxx-xxxxxxxxxxxx`).
3. Mở file `backend-worker/wrangler.toml` và cập nhật:
   - `database_id`: thay `"00000000-0000-0000-0000-000000000000"` bằng `database_id` thật vừa tạo.
   - `FRONTEND_URL`: thay `"https://aurora-frontend.pages.dev"` bằng URL thật của Frontend trên Cloudflare Pages (không có dấu `/` ở cuối).
   - `CORS_ORIGINS` (tùy chọn): nếu có nhiều domain/custom domain được phép gọi API, điền danh sách cách nhau bởi dấu phẩy (ví dụ `"https://mina.example.com,https://preview.aurora-frontend.pages.dev"`).

---

## Bước 3: Chạy Migration & Chuyển dữ liệu từ SQLite sang D1 (Remote)

### 3.1. Áp dụng schema & migration lên D1 thật

```cmd
npm.cmd run db:migrate:remote
```

Lệnh này chạy tuần tự các file trong `backend-worker/migrations/`:
- `0001_initial.sql`: tạo các bảng `conversations`, `messages`, `settings`, `usage_daily` và cấu hình mặc định.
- `0002_rate_limits.sql`: tạo bảng `rate_limits`.

### 3.2. (Tùy chọn) Xuất & nhập dữ liệu từ `backend/data/aurora.db`

Nếu bạn muốn chuyển toàn bộ lịch sử trò chuyện, cài đặt và bộ đếm ngày từ SQLite cũ sang D1:

1. Xuất dữ liệu chỉ-đọc từ `backend/data/aurora.db` thành file SQL an toàn tại `backend-worker/.generated/import-aurora.sql`:

```cmd
npm.cmd run db:export-sqlite
```

2. Nhập dữ liệu lên D1 remote:

```cmd
npm.cmd run db:import:remote
```

3. Kiểm tra đối chiếu số lượng bản ghi & toàn vẹn khóa ngoại giữa SQLite gốc và D1 remote:

```cmd
npm.cmd run db:verify:remote
```

---

## Bước 4: Cấu hình Worker Secret (`GEMINI_API_KEY`)

Tuyệt đối **không** ghi `GEMINI_API_KEY` vào `wrangler.toml`, mã nguồn hoặc Frontend. Thiết lập secret trực tiếp trên Cloudflare Worker:

```cmd
npx.cmd wrangler secret put GEMINI_API_KEY
```

Khi được hỏi, dán Gemini API Key của bạn vào (phím nhập sẽ được ẩn) và nhấn `Enter`.

---

## Bước 5: Deploy Backend Worker lên Cloudflare

Chạy lệnh kiểm tra TypeScript + build trước khi deploy:

```cmd
npm.cmd run build
```

Sau đó triển khai Worker chính thức:

```cmd
npm.cmd run deploy
```

Sau khi deploy thành công, Wrangler sẽ hiển thị URL của Worker, ví dụ:
`https://aurora-ai-backend.<subdomain>.workers.dev`

---

## Bước 6: Kết nối Frontend trên Cloudflare Pages

1. Truy cập **Cloudflare Dashboard → Workers & Pages → chọn project Frontend Pages của bạn → Settings → Variables and Secrets** (hoặc **Environment variables**).
2. Thêm / cập nhật biến môi trường cho **Production** (và **Preview** nếu dùng):
   - Name: `VITE_API_BASE_URL`
   - Value: `https://aurora-ai-backend.<subdomain>.workers.dev` *(URL Worker ở Bước 5; hàm `resolveApiBaseUrl` ở Frontend sẽ tự nối `/api`)*
   - **Không** đặt `GEMINI_API_KEY` vào biến môi trường của Cloudflare Pages.
3. Thực hiện **Retry deployment** (hoặc redeploy) trên Cloudflare Pages để Vite nạp `VITE_API_BASE_URL` mới vào bundle Frontend.

---

## Bước 7: Kiểm tra sau khi triển khai thực tế

Thay `<WORKER_URL>` và `<PAGES_ORIGIN>` bằng URL thật của bạn:

1. Kiểm tra sức khỏe Backend & D1 + Gemini API:
   - `GET <WORKER_URL>/api/health` → trả JSON `{ "status": "ok", "service": "MINA AI Backend", "runtime": "cloudflare-workers", ... }`
   - `GET <WORKER_URL>/api/health/ai` → `connected: true`, `keyConfigured: true` (không lộ API key)
   - `GET <WORKER_URL>/api/models` → trả danh sách model Gemini khả dụng
2. Kiểm tra CORS từ domain Cloudflare Pages (PowerShell):

```powershell
Invoke-WebRequest -Uri "<WORKER_URL>/api/health" -Headers @{ Origin = "<PAGES_ORIGIN>" }
```

3. Mở trang Frontend trên Cloudflare Pages và kiểm tra:
   - Tải danh sách cuộc trò chuyện, cài đặt (`GET /api/settings`, `PUT /api/settings`)
   - Gửi tin nhắn mới có SSE streaming (`POST /api/chat/stream`) và tự động đặt tiêu đề
   - Nút Dừng (Stop), Tạo lại (Regenerate), Đánh giá (`up`/`down`), Đổi tên & Xóa cuộc trò chuyện
   - Tải lại trang (F5) xác nhận dữ liệu vẫn còn trong Cloudflare D1
