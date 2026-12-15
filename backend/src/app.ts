import express from 'express';
import { env } from './config/env.js';
import { getDatabase } from './database/db.js';
import {
  corsMiddleware,
  errorHandler,
  helmetMiddleware,
} from './middleware/security.js';
import { apiRouter } from './routes/apiRoutes.js';

export function createApp() {
  // Khởi tạo SQLite ngay khi nạp ứng dụng
  getDatabase();

  const app = express();
  if (env.trustProxy) {
    app.set('trust proxy', 1);
  }
  app.use(helmetMiddleware);
  app.use(corsMiddleware);
  app.use(express.json({ limit: env.maxRequestBodySize }));

  app.use('/api', apiRouter);

  app.use(errorHandler);
  return app;
}
