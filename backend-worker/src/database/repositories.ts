import type { MessageRating, MessageRole, ThemeMode } from '../types/ai';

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

const DEFAULT_SYSTEM_INSTRUCTION =
  'Bạn là MINA AI, trợ lý AI thông minh, thân thiện và chính xác. Hãy trả lời rõ ràng bằng ngôn ngữ người dùng sử dụng (ưu tiên tiếng Việt nếu người dùng hỏi tiếng Việt), trình bày mạch lạc bằng Markdown khi phù hợp.';

function getTodayUtcKey(): string {
  return new Date().toISOString().slice(0, 10);
}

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

/**
 * Tạo tập repository bất đồng bộ làm việc trực tiếp với Cloudflare D1.
 */
export function createRepositories(db: D1Database) {
  const conversations = {
    async list(search?: string): Promise<ConversationRecord[]> {
      const keyword = search?.trim();

      if (keyword) {
        const pattern = `%${keyword}%`;
        const { results } = await db
          .prepare(
            `SELECT DISTINCT c.id, c.title, c.model, c.system_instruction, c.created_at, c.updated_at,
                    (SELECT COUNT(*) FROM messages m2 WHERE m2.conversation_id = c.id) AS message_count
             FROM conversations c
             LEFT JOIN messages m ON m.conversation_id = c.id
             WHERE c.title LIKE ?1 OR m.content LIKE ?2
             ORDER BY c.updated_at DESC
             LIMIT 100`,
          )
          .bind(pattern, pattern)
          .all<Record<string, unknown>>();
        return (results ?? []).map(mapConversationRow);
      }

      const { results } = await db
        .prepare(
          `SELECT c.id, c.title, c.model, c.system_instruction, c.created_at, c.updated_at,
                  (SELECT COUNT(*) FROM messages m WHERE m.conversation_id = c.id) AS message_count
           FROM conversations c
           ORDER BY c.updated_at DESC
           LIMIT 100`,
        )
        .all<Record<string, unknown>>();

      return (results ?? []).map(mapConversationRow);
    },

    async findById(id: string): Promise<ConversationRecord | null> {
      const row = await db
        .prepare(
          `SELECT id, title, model, system_instruction, created_at, updated_at
           FROM conversations
           WHERE id = ?1`,
        )
        .bind(id)
        .first<Record<string, unknown>>();
      return row ? mapConversationRow(row) : null;
    },

    async create(params?: {
      title?: string;
      model?: string | null;
      systemInstruction?: string | null;
    }): Promise<ConversationRecord> {
      const now = new Date().toISOString();
      const id = crypto.randomUUID();
      const title = params?.title?.trim() || 'Cuộc trò chuyện mới';
      const model = params?.model ?? null;
      const systemInstruction = params?.systemInstruction ?? null;

      await db
        .prepare(
          `INSERT INTO conversations (id, title, model, system_instruction, created_at, updated_at)
           VALUES (?1, ?2, ?3, ?4, ?5, ?6)`,
        )
        .bind(id, title, model, systemInstruction, now, now)
        .run();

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

    async rename(id: string, title: string): Promise<ConversationRecord | null> {
      const now = new Date().toISOString();
      const res = await db
        .prepare('UPDATE conversations SET title = ?1, updated_at = ?2 WHERE id = ?3')
        .bind(title.trim(), now, id)
        .run();
      if ((res.meta?.changes ?? 0) === 0) return null;
      return this.findById(id);
    },

    async touch(id: string, model?: string | null): Promise<void> {
      const now = new Date().toISOString();
      if (model !== undefined) {
        await db
          .prepare('UPDATE conversations SET updated_at = ?1, model = ?2 WHERE id = ?3')
          .bind(now, model, id)
          .run();
      } else {
        await db
          .prepare('UPDATE conversations SET updated_at = ?1 WHERE id = ?2')
          .bind(now, id)
          .run();
      }
    },

    async delete(id: string): Promise<boolean> {
      // Xóa messages trước trong cùng batch để an toàn bất kể trạng thái PRAGMA foreign_keys trên D1
      const [, convRes] = await db.batch([
        db.prepare('DELETE FROM messages WHERE conversation_id = ?1').bind(id),
        db.prepare('DELETE FROM conversations WHERE id = ?1').bind(id),
      ]);
      return Number(convRes.meta?.changes ?? 0) > 0;
    },

    async clearAll(): Promise<number> {
      const [, convRes] = await db.batch([
        db.prepare('DELETE FROM messages'),
        db.prepare('DELETE FROM conversations'),
      ]);
      return Number(convRes.meta?.changes ?? 0);
    },
  };

  const messages = {
    async listByConversation(conversationId: string): Promise<MessageRecord[]> {
      const { results } = await db
        .prepare(
          `SELECT id, conversation_id, role, content, model, rating, error, created_at
           FROM messages
           WHERE conversation_id = ?1
           ORDER BY created_at ASC, rowid ASC`,
        )
        .bind(conversationId)
        .all<Record<string, unknown>>();
      return (results ?? []).map(mapMessageRow);
    },

    async findById(id: string): Promise<MessageRecord | null> {
      const row = await db
        .prepare(
          `SELECT id, conversation_id, role, content, model, rating, error, created_at
           FROM messages
           WHERE id = ?1`,
        )
        .bind(id)
        .first<Record<string, unknown>>();
      return row ? mapMessageRow(row) : null;
    },

    async create(params: {
      conversationId: string;
      role: MessageRole;
      content: string;
      model?: string | null;
      error?: string | null;
    }): Promise<MessageRecord> {
      const id = crypto.randomUUID();
      const now = new Date().toISOString();
      await db
        .prepare(
          `INSERT INTO messages (id, conversation_id, role, content, model, rating, error, created_at)
           VALUES (?1, ?2, ?3, ?4, ?5, NULL, ?6, ?7)`,
        )
        .bind(
          id,
          params.conversationId,
          params.role,
          params.content,
          params.model ?? null,
          params.error ?? null,
          now,
        )
        .run();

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

    async updateContent(
      id: string,
      params: { content: string; model?: string | null; error?: string | null },
    ): Promise<void> {
      await db
        .prepare(
          `UPDATE messages
           SET content = ?1, model = COALESCE(?2, model), error = ?3
           WHERE id = ?4`,
        )
        .bind(params.content, params.model ?? null, params.error ?? null, id)
        .run();
    },

    async updateRating(id: string, rating: MessageRating): Promise<MessageRecord | null> {
      const res = await db
        .prepare('UPDATE messages SET rating = ?1 WHERE id = ?2')
        .bind(rating, id)
        .run();
      if ((res.meta?.changes ?? 0) === 0) return null;
      return this.findById(id);
    },
  };

  const settings = {
    async ensureDefault(): Promise<void> {
      await db
        .prepare(
          `INSERT OR IGNORE INTO settings (
             id, selected_model, system_instruction, temperature, max_output_tokens, theme, updated_at
           ) VALUES (1, '', ?1, 0.7, 2048, 'dark', ?2)`,
        )
        .bind(DEFAULT_SYSTEM_INSTRUCTION, new Date().toISOString())
        .run();
    },

    async get(): Promise<SettingsRecord> {
      let row = await db
        .prepare(
          `SELECT selected_model, system_instruction, temperature, max_output_tokens, theme
           FROM settings
           WHERE id = 1`,
        )
        .first<Record<string, unknown>>();

      if (!row) {
        await this.ensureDefault();
        row = await db
          .prepare(
            `SELECT selected_model, system_instruction, temperature, max_output_tokens, theme
             FROM settings
             WHERE id = 1`,
          )
          .first<Record<string, unknown>>();
      }

      if (!row) {
        return {
          selectedModel: '',
          systemInstruction: DEFAULT_SYSTEM_INSTRUCTION,
          temperature: 0.7,
          maxOutputTokens: 2048,
          theme: 'dark',
        };
      }

      return {
        selectedModel: String(row.selected_model ?? ''),
        systemInstruction: String(row.system_instruction ?? DEFAULT_SYSTEM_INSTRUCTION),
        temperature: Number(row.temperature ?? 0.7),
        maxOutputTokens: Number(row.max_output_tokens ?? 2048),
        theme: row.theme === 'light' ? 'light' : 'dark',
      };
    },

    async update(patch: Partial<SettingsRecord>): Promise<SettingsRecord> {
      const current = await this.get();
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

      await db
        .prepare(
          `INSERT INTO settings (
             id, selected_model, system_instruction, temperature, max_output_tokens, theme, updated_at
           ) VALUES (1, ?1, ?2, ?3, ?4, ?5, ?6)
           ON CONFLICT(id) DO UPDATE SET
             selected_model = excluded.selected_model,
             system_instruction = excluded.system_instruction,
             temperature = excluded.temperature,
             max_output_tokens = excluded.max_output_tokens,
             theme = excluded.theme,
             updated_at = excluded.updated_at`,
        )
        .bind(
          next.selectedModel,
          next.systemInstruction,
          next.temperature,
          next.maxOutputTokens,
          next.theme,
          new Date().toISOString(),
        )
        .run();

      return next;
    },
  };

  const usage = {
    async getDailyCount(): Promise<number> {
      const today = getTodayUtcKey();
      const row = await db
        .prepare('SELECT request_count FROM usage_daily WHERE usage_date = ?1')
        .bind(today)
        .first<{ request_count: number }>();
      return row ? Number(row.request_count) : 0;
    },

    async incrementDailyCount(): Promise<number> {
      const today = getTodayUtcKey();
      await db
        .prepare(
          `INSERT INTO usage_daily (usage_date, request_count)
           VALUES (?1, 1)
           ON CONFLICT(usage_date) DO UPDATE SET request_count = request_count + 1`,
        )
        .bind(today)
        .run();
      return this.getDailyCount();
    },
  };

  const rateLimits = {
    async consume(
      clientKey: string,
      windowMs: number,
      maxRequests: number,
    ): Promise<{ allowed: boolean; remaining: number; resetAt: number }> {
      const now = Date.now();
      const windowBucket = Math.floor(now / windowMs);
      const bucketKey = `${clientKey}:${windowBucket}`;
      const resetAt = (windowBucket + 1) * windowMs;

      const row = await db
        .prepare(
          `INSERT INTO rate_limits (bucket_key, request_count, reset_at)
           VALUES (?1, 1, ?2)
           ON CONFLICT(bucket_key) DO UPDATE SET request_count = request_count + 1
           RETURNING request_count, reset_at`,
        )
        .bind(bucketKey, resetAt)
        .first<{ request_count: number; reset_at: number }>();

      // Dọn các bucket đã hết hạn (không làm hỏng luồng chính nếu bảng chưa có nhiều dòng)
      await db
        .prepare('DELETE FROM rate_limits WHERE reset_at < ?1')
        .bind(now - windowMs)
        .run()
        .catch(() => undefined);

      const count = row ? Number(row.request_count) : 1;
      return {
        allowed: count <= maxRequests,
        remaining: Math.max(0, maxRequests - count),
        resetAt: row ? Number(row.reset_at) : resetAt,
      };
    },
  };

  return {
    conversations,
    messages,
    settings,
    usage,
    rateLimits,
  };
}

export type Repositories = ReturnType<typeof createRepositories>;
