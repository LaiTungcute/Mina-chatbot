import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import { DatabaseSync } from 'node:sqlite';
import { test } from 'node:test';
import { fileURLToPath } from 'node:url';
import { createWorkerApp } from '../app';
import { parseAllowedOrigins } from '../config/env';
import { isOriginAllowed } from '../middleware/security';
import { GeminiProvider, mapGeminiError } from '../providers/geminiProvider';
import type { WorkerBindings } from '../types/env';

const __filename = fileURLToPath(import.meta.url);
const __dirname = path.dirname(__filename);
const migrationsDir = path.resolve(__dirname, '..', '..', 'migrations');

/**
 * Tạo D1Database giả lập chạy trên SQLite in-memory và nạp toàn bộ file migration thật.
 */
function createTestD1Database(): D1Database {
  const sqlite = new DatabaseSync(':memory:');
  sqlite.exec('PRAGMA foreign_keys = ON;');
  const migrationFiles = fs
    .readdirSync(migrationsDir)
    .filter((f) => f.endsWith('.sql'))
    .sort();

  for (const file of migrationFiles) {
    const sql = fs.readFileSync(path.join(migrationsDir, file), 'utf8');
    sqlite.exec(sql);
  }

  class MockPreparedStatement {
    private readonly sql: string;
    private params: unknown[] = [];

    constructor(sql: string) {
      this.sql = sql;
    }

    bind(...values: unknown[]) {
      const next = new MockPreparedStatement(this.sql);
      next.params = values;
      return next as unknown as D1PreparedStatement;
    }

    private toNodeParams(): Array<string | number | Uint8Array | null> {
      return this.params.map((v) => (v === undefined ? null : (v as string | number | null)));
    }

    async first<T = Record<string, unknown>>(colName?: string): Promise<T | null> {
      const stmt = sqlite.prepare(this.sql);
      const row = stmt.get(...this.toNodeParams()) as Record<string, unknown> | undefined;
      if (!row) return null;
      if (colName) return (row[colName] as T) ?? null;
      return row as T;
    }

    async all<T = Record<string, unknown>>(): Promise<D1Result<T>> {
      const stmt = sqlite.prepare(this.sql);
      const results = stmt.all(...this.toNodeParams()) as T[];
      return {
        results,
        success: true,
        meta: {
          duration: 0,
          size_after: 0,
          rows_read: results.length,
          rows_written: 0,
          last_row_id: 0,
          changed_db: false,
          changes: 0,
        },
      };
    }

    async run<T = Record<string, unknown>>(): Promise<D1Result<T>> {
      const stmt = sqlite.prepare(this.sql);
      const res = stmt.run(...this.toNodeParams());
      return {
        results: [] as T[],
        success: true,
        meta: {
          duration: 0,
          size_after: 0,
          rows_read: 0,
          rows_written: Number(res.changes ?? 0),
          last_row_id: Number(res.lastInsertRowid ?? 0),
          changed_db: Number(res.changes ?? 0) > 0,
          changes: Number(res.changes ?? 0),
        },
      };
    }

    async raw<T = unknown[]>(): Promise<T[]> {
      const { results } = await this.all<Record<string, unknown>>();
      return results.map((r) => Object.values(r)) as T[];
    }
  }

  return {
    prepare(query: string) {
      return new MockPreparedStatement(query) as unknown as D1PreparedStatement;
    },
    async batch<T = unknown>(statements: D1PreparedStatement[]): Promise<D1Result<T>[]> {
      const out: D1Result<T>[] = [];
      for (const stmt of statements) {
        out.push(await stmt.run<T>());
      }
      return out;
    },
    async exec(query: string): Promise<D1ExecResult> {
      sqlite.exec(query);
      return { count: 1, duration: 0 };
    },
    async dump(): Promise<ArrayBuffer> {
      return new ArrayBuffer(0);
    },
  } as unknown as D1Database;
}

function createMockGeminiFetch(options?: {
  failStreamStatus?: number;
  onModelsFetch?: () => void;
  onStreamBody?: (body: Record<string, unknown>) => void;
}) {
  return async (input: RequestInfo | URL, init?: RequestInit): Promise<Response> => {
    const url = typeof input === 'string' ? input : input.toString();
    const headers = new Headers(init?.headers);
    assert.equal(headers.get('x-goog-api-key'), 'test-gemini-key-123456');
    assert.ok(!url.includes('test-gemini-key-123456'), 'API key không được nằm trong URL');

    if (url.includes('/models?')) {
      options?.onModelsFetch?.();
      return Response.json({
        models: [
          {
            name: 'models/gemini-2.5-flash-lite',
            displayName: 'Gemini 2.5 Flash Lite',
            description: 'Fast model',
            inputTokenLimit: 1000000,
            outputTokenLimit: 8192,
            maxTemperature: 2,
            supportedGenerationMethods: ['generateContent'],
          },
          {
            name: 'models/text-embedding-004',
            displayName: 'Embedding',
            supportedGenerationMethods: ['embedContent'],
          },
        ],
      });
    }

    if (url.includes(':streamGenerateContent')) {
      if (init?.body && typeof init.body === 'string') {
        options?.onStreamBody?.(JSON.parse(init.body) as Record<string, unknown>);
      }
      if (options?.failStreamStatus) {
        return Response.json(
          { error: { code: options.failStreamStatus, message: 'Quota exceeded 429' } },
          { status: options.failStreamStatus },
        );
      }
      const encoder = new TextEncoder();
      const ssePayload = [
        'data: {"candidates":[{"content":{"parts":[{"text":"Xin chào "}]}}]}\n\n',
        'data: {"candidates":[{"content":{"parts":[{"text":"từ Worker!"}]}}]}\n\n',
      ];
      const stream = new ReadableStream<Uint8Array>({
        start(controller) {
          for (const chunk of ssePayload) {
            controller.enqueue(encoder.encode(chunk));
          }
          controller.close();
        },
      });
      return new Response(stream, {
        status: 200,
        headers: { 'Content-Type': 'text/event-stream' },
      });
    }

    if (url.includes(':generateContent')) {
      return Response.json({
        candidates: [{ content: { parts: [{ text: 'Chào hỏi MINA AI' }] } }],
      });
    }

    return new Response('Not Found', { status: 404 });
  };
}

function createEnv(overrides: Partial<WorkerBindings> = {}): WorkerBindings {
  return {
    DB: createTestD1Database(),
    ENVIRONMENT: 'development',
    AI_PROVIDER: 'gemini',
    FRONTEND_URL: 'https://aurora-frontend.pages.dev',
    CORS_ORIGINS: '',
    GEMINI_API_KEY: '',
    RATE_LIMIT_WINDOW_MS: '60000',
    RATE_LIMIT_MAX_REQUESTS: '20',
    DAILY_AI_REQUEST_CAP: '250',
    MAX_REQUEST_BODY_SIZE: '1mb',
    ...overrides,
  };
}

function parseSseFrames(raw: string): Array<{ event: string; data: unknown }> {
  return raw
    .split(/\r?\n\r?\n/)
    .map((block) => block.trim())
    .filter(Boolean)
    .map((block) => {
      let event = 'message';
      const dataLines: string[] = [];
      for (const line of block.split(/\r?\n/)) {
        if (line.startsWith('event:')) event = line.slice(6).trim();
        else if (line.startsWith('data:')) dataLines.push(line.slice(5).trimStart());
      }
      return { event, data: JSON.parse(dataLines.join('\n')) };
    });
}

test('GET /api/health và /api/unknown trả về JSON chuẩn (không trả HTML fallback)', async () => {
  const app = createWorkerApp();
  const env = createEnv();

  const healthRes = await app.request('/api/health', undefined, env);
  assert.equal(healthRes.status, 200);
  const body = (await healthRes.json()) as { status: string; service: string; runtime: string };
  assert.equal(body.status, 'ok');
  assert.equal(body.service, 'MINA AI Backend');
  assert.equal(body.runtime, 'cloudflare-workers');

  const notFoundRes = await app.request('/api/does-not-exist', undefined, env);
  assert.equal(notFoundRes.status, 404);
  assert.ok((notFoundRes.headers.get('content-type') ?? '').includes('application/json'));
  const notFoundBody = (await notFoundRes.json()) as { error: string };
  assert.ok(notFoundBody.error.length > 0);
});

test('GET /api/health/ai và /api/models hoạt động và không làm lộ API key', async () => {
  const app = createWorkerApp({
    createAIProvider: (cfg) =>
      new GeminiProvider({
        apiKey: cfg.geminiApiKey,
        fetchImpl: createMockGeminiFetch(),
      }),
  });
  const env = createEnv({ GEMINI_API_KEY: 'test-gemini-key-123456' });

  const statusRes = await app.request('/api/health/ai', undefined, env);
  assert.equal(statusRes.status, 200);
  const statusText = await statusRes.text();
  assert.ok(!statusText.includes('test-gemini-key-123456'));
  const status = JSON.parse(statusText) as { connected: boolean; keyConfigured: boolean };
  assert.equal(status.connected, true);
  assert.equal(status.keyConfigured, true);

  const modelsRes = await app.request('/api/models', undefined, env);
  assert.equal(modelsRes.status, 200);
  const modelsBody = (await modelsRes.json()) as { models: Array<{ id: string }> };
  assert.equal(modelsBody.models.length, 1);
  assert.equal(modelsBody.models[0].id, 'gemini-2.5-flash-lite');
});

test('GET/PUT /api/settings kiểm tra validation và lưu trong D1', async () => {
  const app = createWorkerApp();
  const env = createEnv();

  const getRes = await app.request('/api/settings', undefined, env);
  assert.equal(getRes.status, 200);
  const initial = (await getRes.json()) as { theme: string; temperature: number };
  assert.equal(initial.theme, 'dark');

  const invalidRes = await app.request(
    '/api/settings',
    {
      method: 'PUT',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ temperature: 9.5 }),
    },
    env,
  );
  assert.equal(invalidRes.status, 400);

  const putRes = await app.request(
    '/api/settings',
    {
      method: 'PUT',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ theme: 'light', temperature: 0.45, maxOutputTokens: 1024 }),
    },
    env,
  );
  assert.equal(putRes.status, 200);
  const updated = (await putRes.json()) as {
    theme: string;
    temperature: number;
    maxOutputTokens: number;
  };
  assert.equal(updated.theme, 'light');
  assert.equal(updated.temperature, 0.45);
  assert.equal(updated.maxOutputTokens, 1024);
});

test('CRUD /api/conversations và tìm kiếm lịch sử trên D1', async () => {
  const app = createWorkerApp();
  const env = createEnv();

  const createRes = await app.request(
    '/api/conversations',
    {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ title: 'Học Cloudflare D1' }),
    },
    env,
  );
  assert.equal(createRes.status, 201);
  const created = (await createRes.json()) as { id: string; title: string };
  assert.equal(created.title, 'Học Cloudflare D1');

  const searchRes = await app.request('/api/conversations?q=Cloudflare', undefined, env);
  assert.equal(searchRes.status, 200);
  const found = (await searchRes.json()) as Array<{ id: string }>;
  assert.ok(found.some((c) => c.id === created.id));

  const renameRes = await app.request(
    `/api/conversations/${created.id}`,
    {
      method: 'PATCH',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ title: 'Cloudflare Workers + D1' }),
    },
    env,
  );
  assert.equal(renameRes.status, 200);
  const renamed = (await renameRes.json()) as { title: string };
  assert.equal(renamed.title, 'Cloudflare Workers + D1');

  const delRes = await app.request(
    `/api/conversations/${created.id}`,
    { method: 'DELETE' },
    env,
  );
  assert.equal(delRes.status, 200);

  const afterDelRes = await app.request(`/api/conversations/${created.id}`, undefined, env);
  assert.equal(afterDelRes.status, 404);
});

test('POST /api/chat/stream, PATCH rating, và POST /api/chat/regenerate hoạt động với SSE + D1', async () => {
  const app = createWorkerApp({
    createAIProvider: (cfg) =>
      new GeminiProvider({
        apiKey: cfg.geminiApiKey,
        fetchImpl: createMockGeminiFetch(),
      }),
  });
  const env = createEnv({
    ENVIRONMENT: 'production',
    GEMINI_API_KEY: 'test-gemini-key-123456',
  });

  // Stream chat thành công
  const streamRes = await app.request(
    '/api/chat/stream',
    {
      method: 'POST',
      headers: {
        'Content-Type': 'application/json',
        Origin: 'https://aurora-frontend.pages.dev',
      },
      body: JSON.stringify({ message: 'Xin chào MINA AI' }),
    },
    env,
  );
  assert.equal(streamRes.status, 200);
  assert.equal(
    streamRes.headers.get('access-control-allow-origin'),
    'https://aurora-frontend.pages.dev',
  );
  assert.ok((streamRes.headers.get('content-type') ?? '').includes('text/event-stream'));

  const frames = parseSseFrames(await streamRes.text());
  const metaFrame = frames.find((f) => f.event === 'meta')?.data as {
    conversationId: string;
    assistantMessageId: string;
  };
  const chunkTexts = frames
    .filter((f) => f.event === 'chunk')
    .map((f) => (f.data as { text: string }).text)
    .join('');
  const doneFrame = frames.find((f) => f.event === 'done')?.data as { content: string };
  const titleFrame = frames.find((f) => f.event === 'title')?.data as { title: string };

  assert.ok(metaFrame.conversationId);
  assert.equal(chunkTexts, 'Xin chào từ Worker!');
  assert.equal(doneFrame.content, 'Xin chào từ Worker!');
  assert.equal(titleFrame.title, 'Chào hỏi MINA AI');

  // Đánh giá tin nhắn
  const rateRes = await app.request(
    `/api/messages/${metaFrame.assistantMessageId}/rating`,
    {
      method: 'PATCH',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ rating: 'up' }),
    },
    env,
  );
  assert.equal(rateRes.status, 200);
  assert.deepEqual(await rateRes.json(), {
    id: metaFrame.assistantMessageId,
    rating: 'up',
  });

  // Regenerate SSE
  const regenRes = await app.request(
    '/api/chat/regenerate',
    {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({
        conversationId: metaFrame.conversationId,
        assistantMessageId: metaFrame.assistantMessageId,
      }),
    },
    env,
  );
  assert.equal(regenRes.status, 200);
  const regenFrames = parseSseFrames(await regenRes.text());
  const regenDone = regenFrames.find((f) => f.event === 'done')?.data as { content: string };
  assert.equal(regenDone.content, 'Xin chào từ Worker!');

  // Xác nhận dữ liệu lưu trong D1
  const detailRes = await app.request(
    `/api/conversations/${metaFrame.conversationId}`,
    undefined,
    env,
  );
  assert.equal(detailRes.status, 200);
  const detail = (await detailRes.json()) as { title: string; messages: unknown[] };
  assert.equal(detail.title, 'Chào hỏi MINA AI');
  assert.equal(detail.messages.length, 2);
});

test('POST /api/chat/stream kiểm tra thiếu API key, giới hạn ngày và rate limit', async () => {
  const app = createWorkerApp({
    createAIProvider: (cfg) =>
      new GeminiProvider({
        apiKey: cfg.geminiApiKey,
        fetchImpl: createMockGeminiFetch(),
      }),
  });

  const noKeyEnv = createEnv({ GEMINI_API_KEY: '' });
  const noKeyRes = await app.request(
    '/api/chat/stream',
    {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ message: 'Xin chào' }),
    },
    noKeyEnv,
  );
  assert.equal(noKeyRes.status, 503);

  const limitedEnv = createEnv({
    GEMINI_API_KEY: 'test-gemini-key-123456',
    RATE_LIMIT_MAX_REQUESTS: '1',
  });
  const firstRes = await app.request(
    '/api/chat/stream',
    {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ message: 'Lượt 1' }),
    },
    limitedEnv,
  );
  assert.equal(firstRes.status, 200);
  await firstRes.text();

  const secondRes = await app.request(
    '/api/chat/stream',
    {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ message: 'Lượt 2' }),
    },
    limitedEnv,
  );
  assert.equal(secondRes.status, 429);
});

test('CORS chỉ cho phép domain hợp lệ và từ chối domain lạ', async () => {
  const app = createWorkerApp();
  const prodEnv = createEnv({
    ENVIRONMENT: 'production',
    FRONTEND_URL: 'https://aurora-frontend.pages.dev',
    CORS_ORIGINS: 'https://custom.example.com',
  });

  const allowedRes = await app.request(
    '/api/health',
    { headers: { Origin: 'https://aurora-frontend.pages.dev' } },
    prodEnv,
  );
  assert.equal(allowedRes.status, 200);
  assert.equal(
    allowedRes.headers.get('access-control-allow-origin'),
    'https://aurora-frontend.pages.dev',
  );

  const preflightRes = await app.request(
    '/api/conversations',
    {
      method: 'OPTIONS',
      headers: { Origin: 'https://aurora-frontend.pages.dev' },
    },
    prodEnv,
  );
  assert.equal(preflightRes.status, 204);

  const blockedRes = await app.request(
    '/api/health',
    { headers: { Origin: 'https://untrusted.example.com' } },
    prodEnv,
  );
  assert.equal(blockedRes.status, 403);

  const origins = parseAllowedOrigins(
    'https://aurora-frontend.pages.dev/',
    'https://app.example.com, https://aurora-frontend.pages.dev',
  );
  assert.deepEqual(origins, ['https://aurora-frontend.pages.dev', 'https://app.example.com']);
  assert.equal(isOriginAllowed('https://aurora-frontend.pages.dev', origins, 'production'), true);
  assert.equal(isOriginAllowed('http://localhost:5173', origins, 'production'), false);
  assert.equal(isOriginAllowed('http://localhost:5173', origins, 'development'), true);
});

test('Tiếp tục conversation cũ, giữ lịch sử chat, xóa toàn bộ và kiểm tra 400/404/413', async () => {
  let capturedHistoryLen = 0;
  let modelsFetchCount = 0;

  const app = createWorkerApp({
    createAIProvider: (cfg) =>
      new GeminiProvider({
        apiKey: cfg.geminiApiKey,
        fetchImpl: createMockGeminiFetch({
          onModelsFetch: () => {
            modelsFetchCount += 1;
          },
          onStreamBody: (body) => {
            const contents = Array.isArray(body.contents) ? body.contents : [];
            capturedHistoryLen = contents.length;
          },
        }),
      }),
  });
  const env = createEnv({
    GEMINI_API_KEY: 'test-gemini-key-123456',
    MAX_REQUEST_BODY_SIZE: '2kb',
  });

  // Lượt 1 tạo conversation mới
  const turn1Res = await app.request(
    '/api/chat/stream',
    {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ message: 'Câu hỏi thứ nhất' }),
    },
    env,
  );
  assert.equal(turn1Res.status, 200);
  const turn1Frames = parseSseFrames(await turn1Res.text());
  const convId = (turn1Frames.find((f) => f.event === 'meta')?.data as { conversationId: string })
    .conversationId;
  assert.equal(capturedHistoryLen, 1);

  // Lượt 2 tiếp tục conversationId đó -> history phải có 3 turns (user1, model1, user2)
  const turn2Res = await app.request(
    '/api/chat/stream',
    {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ conversationId: convId, message: 'Câu hỏi thứ hai' }),
    },
    env,
  );
  assert.equal(turn2Res.status, 200);
  await turn2Res.text();
  assert.equal(capturedHistoryLen, 3);

  // Cache model được tái sử dụng qua các request, refresh=true mới gọi lại Gemini /models
  await app.request('/api/models', undefined, env);
  assert.equal(modelsFetchCount, 1);
  await app.request('/api/models?refresh=true', undefined, env);
  assert.equal(modelsFetchCount, 2);

  // Kiểm tra lỗi 400 JSON lỗi, 404 không tìm thấy, 413 payload quá lớn
  const badJsonRes = await app.request(
    '/api/settings',
    {
      method: 'PUT',
      headers: { 'Content-Type': 'application/json' },
      body: '{invalid-json',
    },
    env,
  );
  assert.equal(badJsonRes.status, 400);

  const missingConvRes = await app.request(
    '/api/conversations/00000000-0000-0000-0000-000000000000',
    undefined,
    env,
  );
  assert.equal(missingConvRes.status, 404);

  const missingRatingRes = await app.request(
    '/api/messages/00000000-0000-0000-0000-000000000000/rating',
    {
      method: 'PATCH',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ rating: 'up' }),
    },
    env,
  );
  assert.equal(missingRatingRes.status, 404);

  const tooBigRes = await app.request(
    '/api/chat/stream',
    {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ message: 'x'.repeat(3000) }),
    },
    env,
  );
  assert.equal(tooBigRes.status, 413);

  // Xóa toàn bộ conversations
  const clearRes = await app.request('/api/conversations', { method: 'DELETE' }, env);
  assert.equal(clearRes.status, 200);
  const clearBody = (await clearRes.json()) as { deletedCount: number };
  assert.equal(clearBody.deletedCount, 1);

  const listAfterClear = await app.request('/api/conversations', undefined, env);
  assert.deepEqual(await listAfterClear.json(), []);
});

test('GeminiProvider ánh xạ lỗi 401, 429, 503, 404, safety, timeout và SSE error event', async () => {
  assert.equal(mapGeminiError(new Error('401 API_KEY_INVALID')).code, 'INVALID_API_KEY');
  assert.equal(mapGeminiError(new Error('429 RESOURCE_EXHAUSTED')).code, 'QUOTA_EXCEEDED');
  assert.equal(mapGeminiError(new Error('503 model overloaded')).code, 'MODEL_UNAVAILABLE');
  assert.equal(mapGeminiError(new Error('404 not found')).statusCode, 400);
  assert.equal(mapGeminiError(new Error('Safety blocked')).code, 'SAFETY_BLOCKED');

  const timeoutErr = new Error('Gemini API request timeout');
  timeoutErr.name = 'TimeoutError';
  const mappedTimeout = mapGeminiError(timeoutErr);
  assert.equal(mappedTimeout.code, 'TIMEOUT');
  assert.equal(mappedTimeout.statusCode, 504);

  const abortErr = new Error('Aborted');
  abortErr.name = 'AbortError';
  assert.equal(mapGeminiError(abortErr).statusCode, 499);

  // Kiểm tra stream trả về event: error khi Gemini trả 429 trong lúc stream
  const app = createWorkerApp({
    createAIProvider: (cfg) =>
      new GeminiProvider({
        apiKey: cfg.geminiApiKey,
        fetchImpl: createMockGeminiFetch({ failStreamStatus: 429 }),
      }),
  });
  const env = createEnv({ GEMINI_API_KEY: 'test-gemini-key-123456' });

  const res = await app.request(
    '/api/chat/stream',
    {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ message: 'Test 429' }),
    },
    env,
  );
  assert.equal(res.status, 200);
  const frames = parseSseFrames(await res.text());
  const errFrame = frames.find((f) => f.event === 'error')?.data as { code: string; error: string };
  assert.equal(errFrame.code, 'QUOTA_EXCEEDED');
  assert.ok(errFrame.error.includes('Quota'));
});
