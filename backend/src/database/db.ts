import fs from 'node:fs';
import path from 'node:path';
import { DatabaseSync } from 'node:sqlite';
import { env } from '../config/env.js';

let dbInstance: DatabaseSync | null = null;

export function getDatabase(): DatabaseSync {
  if (dbInstance) {
    return dbInstance;
  }

  const dbDir = path.dirname(env.databasePath);
  fs.mkdirSync(dbDir, { recursive: true });

  const db = new DatabaseSync(env.databasePath);
  db.exec(`
    PRAGMA journal_mode = WAL;
    PRAGMA foreign_keys = ON;

    CREATE TABLE IF NOT EXISTS conversations (
      id TEXT PRIMARY KEY,
      title TEXT NOT NULL,
      model TEXT,
      system_instruction TEXT,
      created_at TEXT NOT NULL,
      updated_at TEXT NOT NULL
    );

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

    CREATE TABLE IF NOT EXISTS usage_daily (
      usage_date TEXT PRIMARY KEY,
      request_count INTEGER NOT NULL DEFAULT 0
    );
  `);

  const existingSettings = db
    .prepare('SELECT id FROM settings WHERE id = 1')
    .get() as { id: number } | undefined;

  if (!existingSettings) {
    const defaultSystemInstruction =
      'Bạn là MINA AI, trợ lý AI thông minh, thân thiện và chính xác. Hãy trả lời rõ ràng bằng ngôn ngữ người dùng sử dụng (ưu tiên tiếng Việt nếu người dùng hỏi tiếng Việt), trình bày mạch lạc bằng Markdown khi phù hợp.';
    db.prepare(
      `INSERT INTO settings (id, selected_model, system_instruction, temperature, max_output_tokens, theme, updated_at)
       VALUES (1, '', ?, 0.7, 2048, 'dark', ?)`,
    ).run(defaultSystemInstruction, new Date().toISOString());
  } else {
    db.prepare(
      `UPDATE settings
       SET system_instruction = REPLACE(system_instruction, 'Bạn là AURORA AI', 'Bạn là MINA AI')
       WHERE id = 1 AND system_instruction LIKE 'Bạn là AURORA AI%'`,
    ).run();
  }

  dbInstance = db;
  return db;
}

export function closeDatabase(): void {
  if (dbInstance) {
    dbInstance.close();
    dbInstance = null;
  }
}
