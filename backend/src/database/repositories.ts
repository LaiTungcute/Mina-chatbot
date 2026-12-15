import crypto from 'node:crypto';
import type { MessageRating, MessageRole, ThemeMode } from '../types/ai.js';
import { getDatabase } from './db.js';

export interface ConversationRecord {
  id: string;
  title: string;
  model: string | null;
  systemInstruction: string | null;
  createdAt: string;
  updatedAt: string;
  messageCount?: number;
}

export interface MessageRecord {
  id: string;
  conversationId: string;
  role: MessageRole;
  content: string;
  model: string | null;
  rating: MessageRating;
  error: string | null;
  createdAt: string;
}

export interface SettingsRecord {
  selectedModel: string;
  systemInstruction: string;
  temperature: number;
  maxOutputTokens: number;
  theme: ThemeMode;
}

function getTodayUtcKey(): string {
  return new Date().toISOString().slice(0, 10);
}

export const conversationRepository = {
  list(search?: string): ConversationRecord[] {
    const db = getDatabase();
    const keyword = search?.trim();

    if (keyword) {
      const pattern = `%${keyword}%`;
      const rows = db
        .prepare(
          `SELECT DISTINCT c.id, c.title, c.model, c.system_instruction, c.created_at, c.updated_at,
                  (SELECT COUNT(*) FROM messages m2 WHERE m2.conversation_id = c.id) AS message_count
           FROM conversations c
           LEFT JOIN messages m ON m.conversation_id = c.id
           WHERE c.title LIKE ? OR m.content LIKE ?
           ORDER BY c.updated_at DESC
           LIMIT 100`,
        )
        .all(pattern, pattern) as Array<Record<string, unknown>>;
      return rows.map(mapConversationRow);
    }

    const rows = db
      .prepare(
        `SELECT c.id, c.title, c.model, c.system_instruction, c.created_at, c.updated_at,
                (SELECT COUNT(*) FROM messages m WHERE m.conversation_id = c.id) AS message_count
         FROM conversations c
         ORDER BY c.updated_at DESC
         LIMIT 100`,
      )
      .all() as Array<Record<string, unknown>>;

    return rows.map(mapConversationRow);
  },

  findById(id: string): ConversationRecord | null {
    const db = getDatabase();
    const row = db
      .prepare(
        `SELECT id, title, model, system_instruction, created_at, updated_at
         FROM conversations
         WHERE id = ?`,
      )
      .get(id) as Record<string, unknown> | undefined;
    return row ? mapConversationRow(row) : null;
  },

  create(params?: {
    title?: string;
    model?: string | null;
    systemInstruction?: string | null;
  }): ConversationRecord {
    const db = getDatabase();
    const now = new Date().toISOString();
    const id = crypto.randomUUID();
    const title = params?.title?.trim() || 'Cuộc trò chuyện mới';
    const model = params?.model ?? null;
    const systemInstruction = params?.systemInstruction ?? null;

    db.prepare(
      `INSERT INTO conversations (id, title, model, system_instruction, created_at, updated_at)
       VALUES (?, ?, ?, ?, ?, ?)`,
    ).run(id, title, model, systemInstruction, now, now);

    return {
      id,
      title,
      model,
      systemInstruction,
      createdAt: now,
      updatedAt: now,
      messageCount: 0,
    };
  },

  rename(id: string, title: string): ConversationRecord | null {
    const db = getDatabase();
    const now = new Date().toISOString();
    const result = db
      .prepare('UPDATE conversations SET title = ?, updated_at = ? WHERE id = ?')
      .run(title.trim(), now, id);
    if (result.changes === 0) return null;
    return this.findById(id);
  },

  touch(id: string, model?: string | null): void {
    const db = getDatabase();
    const now = new Date().toISOString();
    if (model !== undefined) {
      db.prepare('UPDATE conversations SET updated_at = ?, model = ? WHERE id = ?').run(
        now,
        model,
        id,
      );
    } else {
      db.prepare('UPDATE conversations SET updated_at = ? WHERE id = ?').run(now, id);
    }
  },

  delete(id: string): boolean {
    const db = getDatabase();
    const result = db.prepare('DELETE FROM conversations WHERE id = ?').run(id);
    return Number(result.changes) > 0;
  },

  clearAll(): number {
    const db = getDatabase();
    const result = db.prepare('DELETE FROM conversations').run();
    return Number(result.changes);
  },
};

export const messageRepository = {
  listByConversation(conversationId: string): MessageRecord[] {
    const db = getDatabase();
    const rows = db
      .prepare(
        `SELECT id, conversation_id, role, content, model, rating, error, created_at
         FROM messages
         WHERE conversation_id = ?
         ORDER BY created_at ASC, rowid ASC`,
      )
      .all(conversationId) as Array<Record<string, unknown>>;
    return rows.map(mapMessageRow);
  },

  findById(id: string): MessageRecord | null {
    const db = getDatabase();
    const row = db
      .prepare(
        `SELECT id, conversation_id, role, content, model, rating, error, created_at
         FROM messages
         WHERE id = ?`,
      )
      .get(id) as Record<string, unknown> | undefined;
    return row ? mapMessageRow(row) : null;
  },

  create(params: {
    conversationId: string;
    role: MessageRole;
    content: string;
    model?: string | null;
    error?: string | null;
  }): MessageRecord {
    const db = getDatabase();
    const id = crypto.randomUUID();
    const now = new Date().toISOString();
    db.prepare(
      `INSERT INTO messages (id, conversation_id, role, content, model, rating, error, created_at)
       VALUES (?, ?, ?, ?, ?, NULL, ?, ?)`,
    ).run(
      id,
      params.conversationId,
      params.role,
      params.content,
      params.model ?? null,
      params.error ?? null,
      now,
    );

    return {
      id,
      conversationId: params.conversationId,
      role: params.role,
      content: params.content,
      model: params.model ?? null,
      rating: null,
      error: params.error ?? null,
      createdAt: now,
    };
  },

  updateContent(
    id: string,
    params: { content: string; model?: string | null; error?: string | null },
  ): void {
    const db = getDatabase();
    db.prepare(
      `UPDATE messages
       SET content = ?, model = COALESCE(?, model), error = ?
       WHERE id = ?`,
    ).run(params.content, params.model ?? null, params.error ?? null, id);
  },

  updateRating(id: string, rating: MessageRating): MessageRecord | null {
    const db = getDatabase();
    const result = db
      .prepare('UPDATE messages SET rating = ? WHERE id = ?')
      .run(rating, id);
    if (result.changes === 0) return null;
    return this.findById(id);
  },

  deleteById(id: string): boolean {
    const db = getDatabase();
    const result = db.prepare('DELETE FROM messages WHERE id = ?').run(id);
    return Number(result.changes) > 0;
  },
};

export const settingsRepository = {
  get(): SettingsRecord {
    const db = getDatabase();
    const row = db
      .prepare(
        `SELECT selected_model, system_instruction, temperature, max_output_tokens, theme
         FROM settings
         WHERE id = 1`,
      )
      .get() as Record<string, unknown>;

    return {
      selectedModel: String(row.selected_model ?? ''),
      systemInstruction: String(row.system_instruction ?? ''),
      temperature: Number(row.temperature ?? 0.7),
      maxOutputTokens: Number(row.max_output_tokens ?? 2048),
      theme: row.theme === 'light' ? 'light' : 'dark',
    };
  },

  update(patch: Partial<SettingsRecord>): SettingsRecord {
    const current = this.get();
    const next: SettingsRecord = {
      selectedModel: patch.selectedModel ?? current.selectedModel,
      systemInstruction: patch.systemInstruction ?? current.systemInstruction,
      temperature:
        patch.temperature !== undefined ? patch.temperature : current.temperature,
      maxOutputTokens:
        patch.maxOutputTokens !== undefined
          ? patch.maxOutputTokens
          : current.maxOutputTokens,
      theme: patch.theme ?? current.theme,
    };

    const db = getDatabase();
    db.prepare(
      `UPDATE settings
       SET selected_model = ?, system_instruction = ?, temperature = ?, max_output_tokens = ?, theme = ?, updated_at = ?
       WHERE id = 1`,
    ).run(
      next.selectedModel,
      next.systemInstruction,
      next.temperature,
      next.maxOutputTokens,
      next.theme,
      new Date().toISOString(),
    );

    return next;
  },
};

export const usageRepository = {
  getDailyCount(): number {
    const db = getDatabase();
    const today = getTodayUtcKey();
    const row = db
      .prepare('SELECT request_count FROM usage_daily WHERE usage_date = ?')
      .get(today) as { request_count: number } | undefined;
    return row ? Number(row.request_count) : 0;
  },

  incrementDailyCount(): number {
    const db = getDatabase();
    const today = getTodayUtcKey();
    db.prepare(
      `INSERT INTO usage_daily (usage_date, request_count)
       VALUES (?, 1)
       ON CONFLICT(usage_date) DO UPDATE SET request_count = request_count + 1`,
    ).run(today);
    return this.getDailyCount();
  },
};

function mapConversationRow(row: Record<string, unknown>): ConversationRecord {
  return {
    id: String(row.id),
    title: String(row.title),
    model: row.model ? String(row.model) : null,
    systemInstruction: row.system_instruction ? String(row.system_instruction) : null,
    createdAt: String(row.created_at),
    updatedAt: String(row.updated_at),
    ...(row.message_count !== undefined ? { messageCount: Number(row.message_count) } : {}),
  };
}

function mapMessageRow(row: Record<string, unknown>): MessageRecord {
  const rawRating = row.rating;
  return {
    id: String(row.id),
    conversationId: String(row.conversation_id),
    role: row.role === 'user' ? 'user' : 'assistant',
    content: String(row.content ?? ''),
    model: row.model ? String(row.model) : null,
    rating: rawRating === 'up' || rawRating === 'down' ? rawRating : null,
    error: row.error ? String(row.error) : null,
    createdAt: String(row.created_at),
  };
}
