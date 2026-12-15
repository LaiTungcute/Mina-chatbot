# MINA AI — Trợ lý AI trò chuyện thông minh

**MINA AI** là ứng dụng web chatbot AI lấy cảm hứng từ trải nghiệm Google Gemini, được xây dựng với **React + TypeScript + Vite + Tailwind CSS** ở Frontend và **Node.js + Express + TypeScript + SQLite + `@google/genai`** ở Backend.

---

## 1. Tính năng nổi bật

- **Giao diện hiện đại, tối giản**: Hỗ trợ chế độ Sáng/Tối, responsive trên máy tính, máy tính bảng và điện thoại.
- **Trò chuyện thời gian thực (Streaming SSE)**: Hiển thị từng phần câu trả lời, hiệu ứng đang suy nghĩ, nút **Dừng (Stop)** giữa chừng, **Tạo lại (Regenerate)**, **Sao chép** và đánh giá câu trả lời.
- **Markdown & Code Highlighting**: Hiển thị bảng, danh sách, trích dẫn và code block kèm nút sao chép nhanh.
- **Quản lý lịch sử bằng SQLite (`node:sqlite`)**: Tự động lưu cuộc trò chuyện và tin nhắn, tự động đặt tiêu đề, tìm kiếm lịch sử, đổi tên, xóa từng cuộc trò chuyện hoặc xóa toàn bộ, tự động khôi phục khi tải lại trang.
- **Tích hợp Google Gemini API thực tế (`@google/genai`)**:
  - Tự động truy vấn danh sách model khả dụng thực tế từ Gemini API (`models.list()`), không hardcode model ngừng hỗ trợ.
  - Ưu tiên các model phù hợp Free Tier (Flash / Flash-Lite) và không tự động chuyển sang gói trả phí.
  - Hỗ trợ `System Instruction`, điều chỉnh `Temperature`, `Max Output Tokens`, kiểm soát rate limit & giới hạn lượt gọi ngày (`DAILY_AI_REQUEST_CAP`).
  - Bảo mật API Key tuyệt đối ở Backend (`.env`), không gửi key về trình duyệt hoặc lưu trong mã nguồn Frontend.

---

## 2. Cấu trúc thư mục

```text
aurora-ai/
├── backend/
│   ├── src/
│   │   ├── config/          # Đọc biến môi trường & che giấu API Key
│   │   ├── controllers/     # Xử lý HTTP & SSE Streaming
│   │   ├── database/        # Khởi tạo SQLite & repositories
│   │   ├── middleware/      # Helmet, CORS, Rate Limiter, Error Handler
│   │   ├── providers/       # Tích hợp @google/genai (GeminiProvider)
│   │   ├── routes/          # Định tuyến /api/*
│   │   ├── scripts/         # Script kiểm tra kết nối Gemini thực tế
│   │   ├── services/        # Tầng nghiệp vụ AIProvider
│   │   ├── tests/           # Kiểm thử tích hợp Backend
│   │   └── types/           # Kiểu dữ liệu & interface chuẩn hóa
│   ├── .env.example
│   └── package.json
├── frontend/
│   ├── src/
│   │   ├── components/      # Sidebar, WelcomeScreen, ChatMessageItem, ChatInput...
│   │   ├── hooks/           # Hook quản lý state & SSE streaming
│   │   ├── pages/           # Trang SettingsPage
│   │   ├── services/        # Client gọi API Backend
│   │   ├── styles/          # Tailwind CSS & Highlight.js styles
│   │   └── types/           # TypeScript types
│   └── package.json
├── .gitignore
├── package.json
└── README.md
```

---

## 3. Hướng dẫn lấy Gemini API Key miễn phí (nếu chưa có)

1. Truy cập **Google AI Studio**: <https://aistudio.google.com/apikey>
2. Đăng nhập bằng tài khoản Google của bạn.
3. Nhấn **Create API key**, chọn dự án (hoặc tạo dự án mới) và sao chép khóa vừa tạo.
4. Lưu ý: Free Tier của Google Gemini API phụ thuộc vào chính sách, model và khu vực hiện hành của Google. Hệ thống MINA AI ưu tiên model dòng Flash / Flash-Lite và không tự động chuyển sang dịch vụ trả phí.

---

## 4. Cài đặt và cấu hình trên Windows 11

### Yêu cầu môi trường
- **Node.js v22.5+ hoặc v24/v26 LTS** (dự án sử dụng `node:sqlite` tích hợp sẵn trong Node.js, không cần cài Visual Studio Build Tools).

### Bước 1: Cài đặt thư viện
Mở Terminal (Command Prompt hoặc PowerShell) tại thư mục `aurora-ai`:

> **Lưu ý trên PowerShell Windows**: Nếu PowerShell báo lỗi chặn file `.ps1` (*running scripts is disabled on this system*), hãy dùng `npm.cmd` thay cho `npm`, hoặc chạy bằng **Command Prompt (`cmd`)**.

```cmd
npm.cmd run install:all
```

### Bước 2: Cấu hình file `.env` ở Backend
Sao chép `backend/.env.example` thành `backend/.env` (nếu chưa có), sau đó mở `backend/.env` và điền API Key của bạn vào biến `GEMINI_API_KEY`:

```env
PORT=3001
NODE_ENV=development
FRONTEND_URL=http://localhost:5173

GEMINI_API_KEY=DAN_API_KEY_CUA_BAN_VAO_DAY

RATE_LIMIT_WINDOW_MS=60000
RATE_LIMIT_MAX_REQUESTS=20
DAILY_AI_REQUEST_CAP=250
MAX_REQUEST_BODY_SIZE=1mb
DATABASE_PATH=./data/aurora.db
```

**Quan trọng:** Tuyệt đối không chia sẻ file `backend/.env` hoặc đẩy lên GitHub. File `.gitignore` đã cấu hình loại trừ tất cả file `.env`.

---

## 5. Hướng dẫn chạy ứng dụng

Mở **2 cửa sổ Terminal** tại thư mục `aurora-ai`:

### Terminal 1 — Khởi chạy Backend (cổng 3001)
```cmd
cd backend
npm.cmd run dev
```

### Terminal 2 — Khởi chạy Frontend (cổng 5173)
```cmd
cd frontend
npm.cmd run dev
```

Sau đó mở trình duyệt và truy cập:
**<http://localhost:5173>**

---

## 6. Kiểm tra và chạy test

### Kiểm tra kết nối Gemini API thực tế (sau khi đã điền `.env`)
```cmd
cd backend
npm.cmd run verify:gemini
```

### Chạy bộ kiểm thử tự động Backend & kiểm tra TypeScript
```cmd
cd backend
npm.cmd run typecheck
npm.cmd test
npm.cmd run build
```

```cmd
cd frontend
npm.cmd run typecheck
npm.cmd run build
```
