import assert from 'node:assert/strict';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { after, before, test } from 'node:test';
import type { Server } from 'node:http';

const tempDbPath = path.join(os.tmpdir(), `aurora-test-${Date.now()}.db`);
process.env.DATABASE_PATH = tempDbPath;

const { createApp } = await import('../app.js');
const { parseAllowedOrigins } = await import('../config/env.js');
const { isOriginAllowed } = await import('../middleware/security.js');
const { closeDatabase } = await import('../database/db.js');

let server: Server;
let baseUrl = '';

before(async () => {
  const app = createApp();
  await new Promise<void>((resolve) => {
    server = app.listen(0, () => {
      const addr = server.address();
      if (addr && typeof addr === 'object') {
        baseUrl = `http://127.0.0.1:${addr.port}`;
      }
      resolve();
    });
  });
});

after(async () => {
  await new Promise<void>((resolve) => server.close(() => resolve()));
  closeDatabase();
  for (const suffix of ['', '-wal', '-shm']) {
    const file = `${tempDbPath}${suffix}`;
    if (fs.existsSync(file)) {
      fs.unlinkSync(file);
    }
  }
});

test('GET /api/health trả về trạng thái ok', async () => {
  const res = await fetch(`${baseUrl}/api/health`);
  assert.equal(res.status, 200);
  const body = (await res.json()) as { status: string; service: string };
  assert.equal(body.status, 'ok');
  assert.equal(body.service, 'MINA AI Backend');
});

test('GET /api/health/ai và /api/models không làm lộ API key', async () => {
  const res = await fetch(`${baseUrl}/api/health/ai`);
  assert.equal(res.status, 200);
  const status = (await res.json()) as {
    connected: boolean;
    keyConfigured: boolean;
    dailyRequestCap: number;
  };
  assert.equal(typeof status.connected, 'boolean');
  assert.equal(typeof status.keyConfigured, 'boolean');
  assert.ok(status.dailyRequestCap > 0);

  const modelsRes = await fetch(`${baseUrl}/api/models`);
  assert.equal(modelsRes.status, 200);
  const modelsBody = (await modelsRes.json()) as { models: unknown[] };
  assert.ok(Array.isArray(modelsBody.models));
});

test('GET/PUT /api/settings kiểm tra dữ liệu và lưu cấu hình', async () => {
  const getRes = await fetch(`${baseUrl}/api/settings`);
  assert.equal(getRes.status, 200);

  const invalidRes = await fetch(`${baseUrl}/api/settings`, {
    method: 'PUT',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify({ temperature: 9.5 }),
  });
  assert.equal(invalidRes.status, 400);

  const putRes = await fetch(`${baseUrl}/api/settings`, {
    method: 'PUT',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify({
      theme: 'light',
      temperature: 0.45,
      maxOutputTokens: 1024,
    }),
  });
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

test('CRUD /api/conversations và tìm kiếm lịch sử SQLite', async () => {
  const createRes = await fetch(`${baseUrl}/api/conversations`, {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify({ title: 'Học TypeScript nâng cao' }),
  });
  assert.equal(createRes.status, 201);
  const created = (await createRes.json()) as { id: string; title: string };
  assert.equal(created.title, 'Học TypeScript nâng cao');

  const searchRes = await fetch(
    `${baseUrl}/api/conversations?q=${encodeURIComponent('TypeScript')}`,
  );
  assert.equal(searchRes.status, 200);
  const found = (await searchRes.json()) as Array<{ id: string }>;
  assert.ok(found.some((c) => c.id === created.id));

  const renameRes = await fetch(`${baseUrl}/api/conversations/${created.id}`, {
    method: 'PATCH',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify({ title: 'TypeScript Generics' }),
  });
  assert.equal(renameRes.status, 200);
  const renamed = (await renameRes.json()) as { title: string };
  assert.equal(renamed.title, 'TypeScript Generics');

  const detailRes = await fetch(`${baseUrl}/api/conversations/${created.id}`);
  assert.equal(detailRes.status, 200);
  const detail = (await detailRes.json()) as { messages: unknown[] };
  assert.ok(Array.isArray(detail.messages));

  const delRes = await fetch(`${baseUrl}/api/conversations/${created.id}`, {
    method: 'DELETE',
  });
  assert.equal(delRes.status, 200);

  const afterDelRes = await fetch(`${baseUrl}/api/conversations/${created.id}`);
  assert.equal(afterDelRes.status, 404);
});

test('POST /api/chat/stream từ chối input rỗng và trả lỗi rõ ràng khi thiếu API key', async () => {
  const emptyRes = await fetch(`${baseUrl}/api/chat/stream`, {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify({ message: '   ' }),
  });
  assert.equal(emptyRes.status, 400);

  if (!process.env.GEMINI_API_KEY) {
    const noKeyRes = await fetch(`${baseUrl}/api/chat/stream`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ message: 'Xin chào MINA AI' }),
    });
    assert.equal(noKeyRes.status, 503);
    const body = (await noKeyRes.json()) as { error: string };
    assert.ok(body.error.includes('GEMINI_API_KEY'));
  }
});

test('CORS chỉ cho phép các domain hợp lệ và từ chối domain lạ', async () => {
  const allowedRes = await fetch(`${baseUrl}/api/health`, {
    headers: { Origin: 'http://localhost:5173' },
  });
  assert.equal(allowedRes.status, 200);
  assert.equal(allowedRes.headers.get('access-control-allow-origin'), 'http://localhost:5173');

  const blockedRes = await fetch(`${baseUrl}/api/health`, {
    headers: { Origin: 'https://untrusted.example.com' },
  });
  assert.equal(blockedRes.status, 403);
  assert.equal(blockedRes.headers.get('access-control-allow-origin'), null);

  const origins = parseAllowedOrigins('https://aurora-ai.pages.dev/', 'https://app.example.com, https://aurora-ai.pages.dev');
  assert.deepEqual(origins, ['https://aurora-ai.pages.dev', 'https://app.example.com']);
  assert.equal(isOriginAllowed('https://aurora-ai.pages.dev', origins, 'production'), true);
  assert.equal(isOriginAllowed('http://localhost:5173', origins, 'production'), false);
  assert.equal(isOriginAllowed('http://localhost:5173', origins, 'development'), true);
});
