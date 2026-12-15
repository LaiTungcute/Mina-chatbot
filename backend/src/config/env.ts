import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import dotenv from 'dotenv';

const __filename = fileURLToPath(import.meta.url);
const __dirname = path.dirname(__filename);
const backendRoot = path.resolve(__dirname, '..', '..');
const envFilePath = path.join(backendRoot, '.env');

// Nạp biến môi trường từ backend/.env; ưu tiên giá trị không rỗng trong .env
if (fs.existsSync(envFilePath)) {
  const parsed = dotenv.parse(fs.readFileSync(envFilePath, 'utf8'));
  for (const [key, value] of Object.entries(parsed)) {
    if (value.trim() !== '' || !(key in process.env)) {
      process.env[key] = value;
    }
  }
}

function parsePositiveInt(value: string | undefined, fallback: number): number {
  const parsed = Number.parseInt(value ?? '', 10);
  return Number.isFinite(parsed) && parsed > 0 ? parsed : fallback;
}

export const env = {
  port: parsePositiveInt(process.env.PORT, 3001),
  nodeEnv: process.env.NODE_ENV || 'development',
  frontendUrl: process.env.FRONTEND_URL || 'http://localhost:5173',
  geminiApiKey: (process.env.GEMINI_API_KEY || '').trim(),
  rateLimitWindowMs: parsePositiveInt(process.env.RATE_LIMIT_WINDOW_MS, 60_000),
  rateLimitMaxRequests: parsePositiveInt(process.env.RATE_LIMIT_MAX_REQUESTS, 20),
  dailyAiRequestCap: parsePositiveInt(process.env.DAILY_AI_REQUEST_CAP, 250),
  maxRequestBodySize: process.env.MAX_REQUEST_BODY_SIZE || '1mb',
  databasePath: path.resolve(
    backendRoot,
    process.env.DATABASE_PATH || './data/aurora.db',
  ),
};

/**
 * Che giấu API key để không bao giờ lộ toàn bộ khóa bí mật ra log hoặc giao diện.
 */
export function maskApiKey(apiKey: string): string | null {
  if (!apiKey) return null;
  if (apiKey.length <= 10) return '****';
  return `${apiKey.slice(0, 4)}...${apiKey.slice(-4)}`;
}
