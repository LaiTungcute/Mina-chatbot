import cors from 'cors';
import type { NextFunction, Request, Response } from 'express';
import rateLimit from 'express-rate-limit';
import helmet from 'helmet';
import { env } from '../config/env.js';

export const helmetMiddleware = helmet({
  contentSecurityPolicy: false,
});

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
  allowedOrigins: readonly string[] = env.allowedOrigins,
  nodeEnv: string = env.nodeEnv,
): boolean {
  if (!origin) {
    return true;
  }

  const normalizedOrigin = origin.trim().replace(/\/+$/, '');
  if (allowedOrigins.includes(normalizedOrigin)) {
    return true;
  }

  if (nodeEnv !== 'production' && isLocalDevelopmentOrigin(normalizedOrigin)) {
    return true;
  }

  return false;
}

class CorsOriginError extends Error {
  readonly statusCode = 403;
  constructor() {
    super('Yêu cầu bị từ chối bởi chính sách CORS.');
  }
}

export const corsMiddleware = cors({
  origin: (origin, callback) => {
    if (isOriginAllowed(origin)) {
      callback(null, true);
      return;
    }
    callback(new CorsOriginError());
  },
  methods: ['GET', 'POST', 'PUT', 'PATCH', 'DELETE', 'OPTIONS'],
  allowedHeaders: ['Content-Type', 'Accept'],
  credentials: true,
});

export const chatRateLimiter = rateLimit({
  windowMs: env.rateLimitWindowMs,
  max: env.rateLimitMaxRequests,
  standardHeaders: true,
  legacyHeaders: false,
  message: {
    error:
      'Bạn đang gửi yêu cầu quá nhanh. Vui lòng đợi một lát để đảm bảo ổn định và tiết kiệm hạn mức Free Tier.',
  },
});

export function errorHandler(
  err: Error,
  _req: Request,
  res: Response,
  _next: NextFunction,
): void {
  if (err instanceof CorsOriginError || (err as { statusCode?: number }).statusCode === 403) {
    res.status(403).json({
      error: err.message,
    });
    return;
  }

  if (err.message?.includes('entity too large') || (err as { type?: string }).type === 'entity.too.large') {
    res.status(413).json({
      error: 'Kích thước dữ liệu gửi lên vượt quá giới hạn cho phép.',
    });
    return;
  }

  // Không in thông tin nhạy cảm hoặc stack chứa key ra client
  console.error('[AURORA API Error]:', err.message);
  res.status(500).json({
    error: 'Đã xảy ra lỗi nội bộ máy chủ. Vui lòng thử lại sau.',
  });
}
