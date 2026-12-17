import { Hono } from 'hono';
import { parseWorkerConfig } from './config/env';
import {
  createBodyLimitMiddleware,
  createCorsMiddleware,
  createSecurityHeadersMiddleware,
} from './middleware/security';
import {
  createApiRouter,
  type AppRuntimeContext,
  type RouteDependencies,
} from './routes/apiRoutes';

export function createWorkerApp(deps: RouteDependencies = {}) {
  const app = new Hono<AppRuntimeContext>();

  app.use('*', createSecurityHeadersMiddleware());
  app.use('*', createCorsMiddleware((c) => parseWorkerConfig(c.env)));
  app.use('*', createBodyLimitMiddleware((c) => parseWorkerConfig(c.env)));

  app.route('/api', createApiRouter(deps));

  // Luôn trả JSON cho endpoint không tồn tại, tuyệt đối không trả HTML fallback
  app.notFound((c) => {
    return c.json({ error: 'Không tìm thấy đường dẫn API.' }, 404);
  });

  app.onError((err, c) => {
    // Không in thông tin nhạy cảm hoặc secret ra log hay response
    console.error('[AURORA Worker API Error]:', err.message);
    return c.json(
      { error: 'Đã xảy ra lỗi nội bộ máy chủ. Vui lòng thử lại sau.' },
      500,
    );
  });

  return app;
}
