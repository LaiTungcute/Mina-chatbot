import type { MiddlewareHandler } from 'hono';
import type { Repositories } from '../database/repositories';
import type { WorkerConfig } from '../types/env';

function isLocalDevelopmentOrigin(origin: string): boolean {
  return (
    origin === 'http://localhost' ||
    origin === 'http://127.0.0.1' ||
    origin.startsWith('http://localhost:') ||
    origin.startsWith('http://127.0.0.1:')
  );
}

/**
 * Kiểm tra origin có nằm trong danh sách domain được phép hay không.
 * Ở môi trường production chỉ cho phép các domain khai báo trong FRONTEND_URL / CORS_ORIGINS.
 */
export function isOriginAllowed(
  origin: string | undefined,
  allowedOrigins: readonly string[],
  environment = 'production',
): boolean {
  if (!origin) {
    return true;
  }

  const normalizedOrigin = origin.trim().replace(/\/+$/, '');
  if (allowedOrigins.includes(normalizedOrigin)) {
    return true;
  }

  if (environment !== 'production' && isLocalDevelopmentOrigin(normalizedOrigin)) {
    return true;
  }

  return false;
}

export function createSecurityHeadersMiddleware(): MiddlewareHandler {
  return async (c, next) => {
    await next();
    c.header('X-Content-Type-Options', 'nosniff');
    c.header('X-Frame-Options', 'DENY');
    c.header('Referrer-Policy', 'strict-origin-when-cross-origin');
  };
}

export function createCorsMiddleware(
  getConfig: (c: Parameters<MiddlewareHandler>[0]) => WorkerConfig,
): MiddlewareHandler {
  return async (c, next) => {
    const config = getConfig(c);
    const origin = c.req.header('origin');

    if (origin && !isOriginAllowed(origin, config.allowedOrigins, config.environment)) {
      return c.json({ error: 'Yêu cầu bị từ chối bởi chính sách CORS.' }, 403);
    }

    if (origin) {
      const normalizedOrigin = origin.trim().replace(/\/+$/, '');
      c.header('Access-Control-Allow-Origin', normalizedOrigin);
      c.header('Vary', 'Origin');
      c.header('Access-Control-Allow-Credentials', 'true');
      c.header('Access-Control-Allow-Methods', 'GET, POST, PUT, PATCH, DELETE, OPTIONS');
      c.header('Access-Control-Allow-Headers', 'Content-Type, Accept');
      c.header('Access-Control-Max-Age', '86400');
    }

    if (c.req.method === 'OPTIONS') {
      return c.body(null, 204);
    }

    await next();
  };
}

export function createBodyLimitMiddleware(
  getConfig: (c: Parameters<MiddlewareHandler>[0]) => WorkerConfig,
): MiddlewareHandler {
  return async (c, next) => {
    const method = c.req.method.toUpperCase();
    if (method === 'GET' || method === 'HEAD' || method === 'OPTIONS') {
      await next();
      return;
    }

    const config = getConfig(c);
    const rawContentLength = c.req.header('content-length');
    if (rawContentLength) {
      const len = Number.parseInt(rawContentLength, 10);
      if (Number.isFinite(len) && len > config.maxRequestBodyBytes) {
        return c.json(
          { error: 'Kích thước dữ liệu gửi lên vượt quá giới hạn cho phép.' },
          413,
        );
      }
    }

    await next();
  };
}

/**
 * Kiểm tra giới hạn tần suất (rate limit) dựa trên Cloudflare D1.
 */
export async function checkChatRateLimit(
  repositories: Repositories,
  clientIp: string,
  config: WorkerConfig,
): Promise<{ allowed: boolean; resetAt: number }> {
  const result = await repositories.rateLimits.consume(
    `chat:${clientIp || 'anonymous'}`,
    config.rateLimitWindowMs,
    config.rateLimitMaxRequests,
  );
  return {
    allowed: result.allowed,
    resetAt: result.resetAt,
  };
}
