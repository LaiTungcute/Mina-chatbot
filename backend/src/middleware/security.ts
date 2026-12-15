import cors from 'cors';
import type { NextFunction, Request, Response } from 'express';
import rateLimit from 'express-rate-limit';
import helmet from 'helmet';
import { env } from '../config/env.js';

export const helmetMiddleware = helmet({
  contentSecurityPolicy: false,
});

export const corsMiddleware = cors({
  origin: (origin, callback) => {
    if (!origin || origin === env.frontendUrl || origin.startsWith('http://localhost:') || origin.startsWith('http://127.0.0.1:')) {
      callback(null, true);
      return;
    }
    callback(new Error('Yêu cầu bị từ chối bởi chính sách CORS.'));
  },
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
