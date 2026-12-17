-- Migration 0001: Khởi tạo schema MINA AI trên Cloudflare D1 (tương thích schema SQLite cũ)
-- Lưu ý: Cloudflare D1 bật foreign keys mặc định và thực thi migration trong transaction ngầm,
-- nên không dùng PRAGMA foreign_keys trong file SQL migration.

CREATE TABLE IF NOT EXISTS conversations (
  id TEXT PRIMARY KEY,
  title TEXT NOT NULL,
  model TEXT,
  system_instruction TEXT,
  created_at TEXT NOT NULL,
  updated_at TEXT NOT NULL
);

CREATE INDEX IF NOT EXISTS idx_conversations_updated_at
  ON conversations(updated_at DESC);

CREATE TABLE IF NOT EXISTS messages (
  id TEXT PRIMARY KEY,
  conversation_id TEXT NOT NULL,
  role TEXT NOT NULL CHECK(role IN ('user', 'assistant')),
  content TEXT NOT NULL,
  model TEXT,
  rating TEXT CHECK(rating IN ('up', 'down') OR rating IS NULL),
  error TEXT,
  created_at TEXT NOT NULL,
  FOREIGN KEY (conversation_id) REFERENCES conversations(id) ON DELETE CASCADE
);

CREATE INDEX IF NOT EXISTS idx_messages_conversation_created
  ON messages(conversation_id, created_at);

CREATE TABLE IF NOT EXISTS settings (
  id INTEGER PRIMARY KEY CHECK (id = 1),
  selected_model TEXT NOT NULL DEFAULT '',
  system_instruction TEXT NOT NULL,
  temperature REAL NOT NULL DEFAULT 0.7,
  max_output_tokens INTEGER NOT NULL DEFAULT 2048,
  theme TEXT NOT NULL DEFAULT 'dark' CHECK(theme IN ('light', 'dark')),
  updated_at TEXT NOT NULL
);

INSERT OR IGNORE INTO settings (
  id,
  selected_model,
  system_instruction,
  temperature,
  max_output_tokens,
  theme,
  updated_at
) VALUES (
  1,
  '',
  'Bạn là MINA AI, trợ lý AI thông minh, thân thiện và chính xác. Hãy trả lời rõ ràng bằng ngôn ngữ người dùng sử dụng (ưu tiên tiếng Việt nếu người dùng hỏi tiếng Việt), trình bày mạch lạc bằng Markdown khi phù hợp.',
  0.7,
  2048,
  'dark',
  strftime('%Y-%m-%dT%H:%M:%fZ', 'now')
);

CREATE TABLE IF NOT EXISTS usage_daily (
  usage_date TEXT PRIMARY KEY,
  request_count INTEGER NOT NULL DEFAULT 0
);
