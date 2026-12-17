import type { WorkerBindings, WorkerConfig } from '../types/env';

function parsePositiveInt(value: string | undefined, fallback: number): number {
  const parsed = Number.parseInt(value ?? '', 10);
  return Number.isFinite(parsed) && parsed > 0 ? parsed : fallback;
}

/**
 * Chuyển chuỗi kích thước như "1mb", "512kb" thành số byte.
 */
export function parseByteSize(raw: string | undefined, fallbackBytes = 1024 * 1024): number {
  const trimmed = (raw ?? '').trim().toLowerCase();
  if (!trimmed) return fallbackBytes;

  const match = /^(\d+(?:\.\d+)?)\s*(b|kb|mb|gb)?$/.exec(trimmed);
  if (!match) return fallbackBytes;

  const num = Number.parseFloat(match[1]);
  if (!Number.isFinite(num) || num <= 0) return fallbackBytes;

  const unit = match[2] ?? 'b';
  const multipliers: Record<string, number> = {
    b: 1,
    kb: 1024,
    mb: 1024 * 1024,
    gb: 1024 * 1024 * 1024,
  };
  return Math.floor(num * (multipliers[unit] ?? 1));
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

/**
 * Đọc cấu hình từ Cloudflare Worker bindings (không dùng process.env hay dotenv).
 */
export function parseWorkerConfig(bindings: WorkerBindings): WorkerConfig {
  const environment = (bindings.ENVIRONMENT || 'production').trim().toLowerCase();
  const frontendUrl = (bindings.FRONTEND_URL || 'http://localhost:5173')
    .trim()
    .replace(/\/+$/, '');

  return {
    environment,
    aiProvider: (bindings.AI_PROVIDER || 'gemini').trim().toLowerCase(),
    frontendUrl,
    allowedOrigins: parseAllowedOrigins(frontendUrl, bindings.CORS_ORIGINS),
    geminiApiKey: (bindings.GEMINI_API_KEY || '').trim(),
    rateLimitWindowMs: parsePositiveInt(bindings.RATE_LIMIT_WINDOW_MS, 60_000),
    rateLimitMaxRequests: parsePositiveInt(bindings.RATE_LIMIT_MAX_REQUESTS, 20),
    dailyAiRequestCap: parsePositiveInt(bindings.DAILY_AI_REQUEST_CAP, 250),
    maxRequestBodyBytes: parseByteSize(bindings.MAX_REQUEST_BODY_SIZE, 1024 * 1024),
  };
}

/**
 * Che giấu API key để không bao giờ lộ toàn bộ khóa bí mật ra log hoặc giao diện.
 */
export function maskApiKey(apiKey: string): string | null {
  if (!apiKey) return null;
  if (apiKey.length <= 10) return '****';
  return `${apiKey.slice(0, 4)}...${apiKey.slice(-4)}`;
}
