import { createWorkerApp } from './app';
import type { WorkerBindings } from './types/env';

const app = createWorkerApp();

export default {
  fetch(request: Request, env: WorkerBindings, ctx: ExecutionContext): Promise<Response> | Response {
    return app.fetch(request, env, ctx);
  },
};
