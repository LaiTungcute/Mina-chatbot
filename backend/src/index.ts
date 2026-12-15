import { createApp } from './app.js';
import { env, maskApiKey } from './config/env.js';
import { closeDatabase } from './database/db.js';

const app = createApp();

const server = app.listen(env.port, env.host, () => {
  const keyStatus = env.geminiApiKey
    ? `Đã cấu hình (${maskApiKey(env.geminiApiKey)})`
    : 'Chưa cấu hình';
  console.log(`[MINA AI Backend] Đang chạy tại http://${env.host}:${env.port}`);
  console.log(`[MINA AI Backend] Gemini API Key: ${keyStatus}`);
});

function shutdown(signal: string) {
  console.log(`[MINA AI Backend] Nhận tín hiệu ${signal}, đang đóng kết nối...`);
  server.close(() => {
    closeDatabase();
    process.exit(0);
  });
}

process.on('SIGINT', () => shutdown('SIGINT'));
process.on('SIGTERM', () => shutdown('SIGTERM'));
