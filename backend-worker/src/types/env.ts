export interface WorkerBindings {
  DB: D1Database;
  GEMINI_API_KEY?: string;
  ENVIRONMENT?: string;
  AI_PROVIDER?: string;
  FRONTEND_URL?: string;
  CORS_ORIGINS?: string;
  RATE_LIMIT_WINDOW_MS?: string;
  RATE_LIMIT_MAX_REQUESTS?: string;
  DAILY_AI_REQUEST_CAP?: string;
  MAX_REQUEST_BODY_SIZE?: string;
}

export interface WorkerConfig {
  environment: string;
  aiProvider: string;
  frontendUrl: string;
  allowedOrigins: string[];
  geminiApiKey: string;
  rateLimitWindowMs: number;
  rateLimitMaxRequests: number;
  dailyAiRequestCap: number;
  maxRequestBodyBytes: number;
}
