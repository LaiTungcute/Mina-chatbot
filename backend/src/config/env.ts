import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import dotenv from 'dotenv';

const __filename = fileURLToPath(import.meta.url);
const __dirname = path.dirname(__filename);
const backendRoot = path.resolve(__dirname, '..', '..');
const envFilePath = path.join(backendRoot, '.env');

// Nạp biến môi trường từ backend/.env nếu biến chưa được thiết lập (hoặc rỗng) trong process.env
if (fs.existsSync(envFilePath)) {
  const parsed = dotenv.parse(fs.readFileSync(envFilePath, 'utf8'));
  for (const [key, value] of Object.entries(parsed)) {
    const existing = process.env[key];
    if ((!existing || existing.trim() === '') && value.trim() !== '') {
      process.env[key] = value;
    } else if (!(key in process.env)) {
      process.env[key] = value;
    }
  }
}

function parsePositiveInt(value: string | undefined, fallback: number): number {
  const parsed = Number.parseInt(value ?? '', 10);
  return Number.isFinite(parsed) && parsed > 0 ? parsed : fallback;
}

/**
 * Chuẩn hóa danh sách origin cho phép từ chuỗi phân tách bởi dấu phẩy.
 */
export function parseAllowedOrigins(...rawValues: Array<string | undefined>): string[] {
  const origins = new Set<string>();
  for (const raw of rawValues) {
    if (!raw) continue;
    for (const entry of raw.split(',')) {
      const normalized = entry.trim().replace(/\/+$/, '');
      if (normalized) {
        origins.add(normalized);
      }
    }
  }
  return [...origins];
}

const nodeEnv = process.env.NODE_ENV || 'development';
const frontendUrl = (process.env.FRONTEND_URL || 'http://localhost:5173').trim().replace(/\/+$/, '');

export const env = {
  port: parsePositiveInt(process.env.PORT, 3001),
  host: (process.env.HOST || '0.0.0.0').trim() || '0.0.0.0',
  nodeEnv,
  trustProxy: process.env.TRUST_PROXY === 'true' || nodeEnv === 'production',
  frontendUrl,
  allowedOrigins: parseAllowedOrigins(frontendUrl, process.env.CORS_ORIGINS),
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
