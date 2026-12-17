import { Hono, type Context } from 'hono';
import { z } from 'zod';
import { parseWorkerConfig } from '../config/env';
import { createRepositories, type Repositories } from '../database/repositories';
import { checkChatRateLimit } from '../middleware/security';
import { AIService, createAIService } from '../services/aiService';
import type { AIProvider, ChatTurn } from '../types/ai';
import type { WorkerBindings, WorkerConfig } from '../types/env';

const createConversationSchema = z.object({
  title: z.string().trim().min(1).max(120).optional(),
  model: z.string().max(120).optional(),
  systemInstruction: z.string().max(8000).optional(),
});

const renameConversationSchema = z.object({
  title: z.string().trim().min(1, 'Tiêu đề không được để trống').max(120),
});

const rateMessageSchema = z.object({
  rating: z.enum(['up', 'down']).nullable(),
});

const updateSettingsSchema = z.object({
  selectedModel: z.string().max(120).optional(),
  systemInstruction: z.string().max(8000).optional(),
  temperature: z.number().min(0).max(2).optional(),
  maxOutputTokens: z.number().int().min(64).max(65536).optional(),
  theme: z.enum(['light', 'dark']).optional(),
});

const chatStreamSchema = z.object({
  conversationId: z.string().uuid().optional(),
  message: z.string().trim().min(1, 'Tin nhắn không được để trống').max(32000),
  model: z.string().max(120).optional(),
  systemInstruction: z.string().max(8000).optional(),
  temperature: z.number().min(0).max(2).optional(),
  maxOutputTokens: z.number().int().min(64).max(65536).optional(),
});

const regenerateSchema = z.object({
  conversationId: z.string().uuid(),
  assistantMessageId: z.string().uuid().optional(),
  model: z.string().max(120).optional(),
  systemInstruction: z.string().max(8000).optional(),
  temperature: z.number().min(0).max(2).optional(),
  maxOutputTokens: z.number().int().min(64).max(65536).optional(),
});

export interface AppRuntimeContext {
  Bindings: WorkerBindings;
}

export interface RouteDependencies {
  createAIProvider?: (config: WorkerConfig) => AIProvider;
}

async function readJsonBody(
  c: Context<AppRuntimeContext>,
  maxBytes: number,
  allowEmpty = false,
): Promise<{ ok: true; data: unknown } | { ok: false; status: 400 | 413; error: string }> {
  const rawText = await c.req.text();
  const byteLen = new TextEncoder().encode(rawText).byteLength;
  if (byteLen > maxBytes) {
    return {
      ok: false,
      status: 413,
      error: 'Kích thước dữ liệu gửi lên vượt quá giới hạn cho phép.',
    };
  }

  if (!rawText.trim()) {
    if (allowEmpty) {
      return { ok: true, data: {} };
    }
    return { ok: false, status: 400, error: 'Dữ liệu JSON không hợp lệ.' };
  }

  try {
    return { ok: true, data: JSON.parse(rawText) };
  } catch {
    return { ok: false, status: 400, error: 'Dữ liệu JSON không hợp lệ.' };
  }
}

function getClientIp(c: Context<AppRuntimeContext>): string {
  return (
    c.req.header('cf-connecting-ip') ||
    c.req.header('x-forwarded-for')?.split(',')[0]?.trim() ||
    'local'
  );
}

function createSseStreamResponse(
  c: Context<AppRuntimeContext>,
  handler: (sendEvent: (event: string, data: unknown) => void, abortSignal: AbortSignal) => Promise<void>,
): Response {
  const encoder = new TextEncoder();
  const abortController = new AbortController();

  const onRequestAbort = () => {
    abortController.abort();
  };
  if (c.req.raw.signal.aborted) {
    abortController.abort();
  } else {
    c.req.raw.signal.addEventListener('abort', onRequestAbort, { once: true });
  }

  const stream = new ReadableStream<Uint8Array>({
    async start(controller) {
      let closed = false;
      const sendEvent = (event: string, data: unknown) => {
        if (closed || abortController.signal.aborted) return;
        const frame = `event: ${event}\ndata: ${JSON.stringify(data)}\n\n`;
        try {
          controller.enqueue(encoder.encode(frame));
        } catch {
          closed = true;
          abortController.abort();
        }
      };

      try {
        await handler(sendEvent, abortController.signal);
      } finally {
        c.req.raw.signal.removeEventListener('abort', onRequestAbort);
        if (!closed) {
          closed = true;
          try {
            controller.close();
          } catch {
            // Stream đã được đóng bởi client
          }
        }
      }
    },
    cancel() {
      abortController.abort();
    },
  });

  c.header('Content-Type', 'text/event-stream; charset=utf-8');
  c.header('Cache-Control', 'no-cache, no-transform');
  c.header('X-Accel-Buffering', 'no');
  return c.body(stream, 200);
}

export function createApiRouter(deps: RouteDependencies = {}) {
  const api = new Hono<AppRuntimeContext>();
  // Cache provider theo isolate + (aiProvider, apiKey) để giữ bộ nhớ đệm danh sách model qua các request
  const providerCache = new Map<string, AIProvider>();

  const getCachedProvider = (config: WorkerConfig): AIProvider | undefined => {
    const cacheKey = `${config.aiProvider}:${config.geminiApiKey}`;
    const existing = providerCache.get(cacheKey);
    if (existing) return existing;

    if (deps.createAIProvider) {
      const custom = deps.createAIProvider(config);
      providerCache.set(cacheKey, custom);
      return custom;
    }
    return undefined;
  };

  const buildServices = (c: Context<AppRuntimeContext>): {
    config: WorkerConfig;
    repositories: Repositories;
    aiService: AIService;
  } => {
    const config = parseWorkerConfig(c.env);
    const repositories = createRepositories(c.env.DB);
    const cached = getCachedProvider(config);
    const aiService = createAIService(config, repositories, cached);
    if (!cached) {
      providerCache.set(`${config.aiProvider}:${config.geminiApiKey}`, aiService.getProvider());
    }
    return { config, repositories, aiService };
  };

  // Kiểm tra sức khỏe hệ thống & kết nối AI
  api.get('/health', (c) => {
    return c.json({
      status: 'ok',
      service: 'MINA AI Backend',
      runtime: 'cloudflare-workers',
      timestamp: new Date().toISOString(),
    });
  });

  api.get('/health/ai', async (c) => {
    const { aiService } = buildServices(c);
    const status = await aiService.checkStatus();
    return c.json(status);
  });

  // Danh sách model khả dụng thực tế từ Gemini API
  api.get('/models', async (c) => {
    const refresh = c.req.query('refresh') === 'true';
    const { aiService } = buildServices(c);
    try {
      const [models, status] = await Promise.all([
        aiService.listModels(refresh).catch(() => []),
        aiService.checkStatus(),
      ]);
      return c.json({ models, status });
    } catch (err) {
      const mapped = aiService.mapError(err);
      return c.json({ error: mapped.message }, mapped.statusCode as 400);
    }
  });

  // Cài đặt ứng dụng
  api.get('/settings', async (c) => {
    const { repositories } = buildServices(c);
    const settings = await repositories.settings.get();
    return c.json(settings);
  });

  api.put('/settings', async (c) => {
    const { config, repositories } = buildServices(c);
    const bodyResult = await readJsonBody(c, config.maxRequestBodyBytes);
    if (!bodyResult.ok) {
      return c.json({ error: bodyResult.error }, bodyResult.status);
    }

    const parsed = updateSettingsSchema.safeParse(bodyResult.data);
    if (!parsed.success) {
      return c.json(
        {
          error: 'Dữ liệu cài đặt không hợp lệ.',
          details: parsed.error.flatten().fieldErrors,
        },
        400,
      );
    }

    const updated = await repositories.settings.update(parsed.data);
    return c.json(updated);
  });

  // Quản lý cuộc trò chuyện và đánh giá tin nhắn
  api.get('/conversations', async (c) => {
    const { repositories } = buildServices(c);
    const q = c.req.query('q');
    const list = await repositories.conversations.list(q);
    return c.json(list);
  });

  api.post('/conversations', async (c) => {
    const { config, repositories } = buildServices(c);
    const bodyResult = await readJsonBody(c, config.maxRequestBodyBytes, true);
    if (!bodyResult.ok) {
      return c.json({ error: bodyResult.error }, bodyResult.status);
    }

    const parsed = createConversationSchema.safeParse(bodyResult.data ?? {});
    if (!parsed.success) {
      return c.json({ error: 'Dữ liệu tạo cuộc trò chuyện không hợp lệ.' }, 400);
    }

    const created = await repositories.conversations.create(parsed.data);
    return c.json(created, 201);
  });

  api.delete('/conversations', async (c) => {
    const { repositories } = buildServices(c);
    const deletedCount = await repositories.conversations.clearAll();
    return c.json({ deletedCount });
  });

  api.get('/conversations/:id', async (c) => {
    const { repositories } = buildServices(c);
    const id = c.req.param('id');
    const conv = await repositories.conversations.findById(id);
    if (!conv) {
      return c.json({ error: 'Không tìm thấy cuộc trò chuyện.' }, 404);
    }
    const messages = await repositories.messages.listByConversation(conv.id);
    return c.json({ ...conv, messages });
  });

  api.patch('/conversations/:id', async (c) => {
    const { config, repositories } = buildServices(c);
    const id = c.req.param('id');
    const bodyResult = await readJsonBody(c, config.maxRequestBodyBytes);
    if (!bodyResult.ok) {
      return c.json({ error: bodyResult.error }, bodyResult.status);
    }

    const parsed = renameConversationSchema.safeParse(bodyResult.data);
    if (!parsed.success) {
      return c.json({ error: 'Tiêu đề mới không hợp lệ (1–120 ký tự).' }, 400);
    }

    const updated = await repositories.conversations.rename(id, parsed.data.title);
    if (!updated) {
      return c.json({ error: 'Không tìm thấy cuộc trò chuyện.' }, 404);
    }
    return c.json(updated);
  });

  api.delete('/conversations/:id', async (c) => {
    const { repositories } = buildServices(c);
    const id = c.req.param('id');
    const deleted = await repositories.conversations.delete(id);
    if (!deleted) {
      return c.json({ error: 'Không tìm thấy cuộc trò chuyện.' }, 404);
    }
    return c.json({ deleted: true });
  });

  api.patch('/messages/:id/rating', async (c) => {
    const { config, repositories } = buildServices(c);
    const id = c.req.param('id');
    const bodyResult = await readJsonBody(c, config.maxRequestBodyBytes);
    if (!bodyResult.ok) {
      return c.json({ error: bodyResult.error }, bodyResult.status);
    }

    const parsed = rateMessageSchema.safeParse(bodyResult.data);
    if (!parsed.success) {
      return c.json({ error: 'Giá trị đánh giá không hợp lệ.' }, 400);
    }

    const updated = await repositories.messages.updateRating(id, parsed.data.rating);
    if (!updated) {
      return c.json({ error: 'Không tìm thấy tin nhắn.' }, 404);
    }
    return c.json({ id: updated.id, rating: updated.rating });
  });

  // Trò chuyện AI với SSE Streaming
  api.post('/chat/stream', async (c) => {
    const { config, repositories, aiService } = buildServices(c);

    const rateResult = await checkChatRateLimit(repositories, getClientIp(c), config);
    if (!rateResult.allowed) {
      return c.json(
        {
          error:
            'Bạn đang gửi yêu cầu quá nhanh. Vui lòng đợi một lát để đảm bảo ổn định và tiết kiệm hạn mức Free Tier.',
        },
        429,
      );
    }

    const bodyResult = await readJsonBody(c, config.maxRequestBodyBytes);
    if (!bodyResult.ok) {
      return c.json({ error: bodyResult.error }, bodyResult.status);
    }

    const parsed = chatStreamSchema.safeParse(bodyResult.data);
    if (!parsed.success) {
      return c.json(
        {
          error: 'Yêu cầu trò chuyện không hợp lệ.',
          details: parsed.error.flatten().fieldErrors,
        },
        400,
      );
    }

    if (!aiService.isConfigured()) {
      return c.json(
        {
          error:
            'Chưa cấu hình GEMINI_API_KEY trên Cloudflare Worker Secret. Vui lòng thiết lập API Key miễn phí từ Google AI Studio trước khi trò chuyện.',
        },
        503,
      );
    }

    try {
      await aiService.assertDailyCapNotExceeded();
    } catch (capErr) {
      const mapped = aiService.mapError(capErr);
      return c.json({ error: mapped.message }, mapped.statusCode as 429);
    }

    const savedSettings = await repositories.settings.get();
    let resolvedModel: string;
    try {
      resolvedModel = await aiService.resolveModel(
        parsed.data.model || savedSettings.selectedModel || undefined,
      );
    } catch (err) {
      const mapped = aiService.mapError(err);
      return c.json({ error: mapped.message }, mapped.statusCode as 400);
    }

    let conversation = parsed.data.conversationId
      ? await repositories.conversations.findById(parsed.data.conversationId)
      : null;

    const isNewConversation = !conversation;
    if (!conversation) {
      conversation = await repositories.conversations.create({
        title: 'Cuộc trò chuyện mới',
        model: resolvedModel,
        systemInstruction:
          parsed.data.systemInstruction ?? savedSettings.systemInstruction,
      });
    }

    const existingMessages = await repositories.messages.listByConversation(
      conversation.id,
    );
    const isFirstTurn = existingMessages.length === 0;

    const userMsg = await repositories.messages.create({
      conversationId: conversation.id,
      role: 'user',
      content: parsed.data.message,
    });

    const assistantMsg = await repositories.messages.create({
      conversationId: conversation.id,
      role: 'assistant',
      content: '',
      model: resolvedModel,
    });

    await repositories.conversations.touch(conversation.id, resolvedModel);

    const history: ChatTurn[] = [
      ...existingMessages
        .filter((m) => !m.error && m.content.trim().length > 0)
        .map((m) => ({ role: m.role, content: m.content })),
      { role: 'user', content: parsed.data.message },
    ];

    const convId = conversation.id;

    return createSseStreamResponse(c, async (sendEvent, abortSignal) => {
      sendEvent('meta', {
        conversationId: convId,
        userMessageId: userMsg.id,
        assistantMessageId: assistantMsg.id,
        model: resolvedModel,
      });

      let accumulated = '';
      try {
        accumulated = await aiService.streamChat(
          {
            model: resolvedModel,
            history,
            systemInstruction:
              parsed.data.systemInstruction ?? savedSettings.systemInstruction,
            temperature: parsed.data.temperature ?? savedSettings.temperature,
            maxOutputTokens:
              parsed.data.maxOutputTokens ?? savedSettings.maxOutputTokens,
            abortSignal,
          },
          (chunkText) => {
            accumulated += chunkText;
            sendEvent('chunk', { text: chunkText });
          },
        );

        await repositories.messages.updateContent(assistantMsg.id, {
          content: accumulated,
          model: resolvedModel,
          error: null,
        });
        await repositories.conversations.touch(convId, resolvedModel);

        if (!abortSignal.aborted) {
          sendEvent('done', {
            messageId: assistantMsg.id,
            content: accumulated,
            model: resolvedModel,
          });

          if (isNewConversation || isFirstTurn) {
            const autoTitle = await aiService.generateTitle(
              resolvedModel,
              parsed.data.message,
            );
            await repositories.conversations.rename(convId, autoTitle);
            sendEvent('title', { title: autoTitle });
          }
        }
      } catch (err) {
        if (abortSignal.aborted) {
          await repositories.messages.updateContent(assistantMsg.id, {
            content: accumulated,
            model: resolvedModel,
            error: accumulated ? null : 'Đã dừng tạo câu trả lời.',
          });
        } else {
          const mapped = aiService.mapError(err);
          await repositories.messages.updateContent(assistantMsg.id, {
            content: accumulated,
            model: resolvedModel,
            error: mapped.message,
          });
          sendEvent('error', {
            code: mapped.code,
            error: mapped.message,
          });
        }
      }
    });
  });

  // Tạo lại câu trả lời (Regenerate) với SSE Streaming
  api.post('/chat/regenerate', async (c) => {
    const { config, repositories, aiService } = buildServices(c);

    const rateResult = await checkChatRateLimit(repositories, getClientIp(c), config);
    if (!rateResult.allowed) {
      return c.json(
        {
          error:
            'Bạn đang gửi yêu cầu quá nhanh. Vui lòng đợi một lát để đảm bảo ổn định và tiết kiệm hạn mức Free Tier.',
        },
        429,
      );
    }

    const bodyResult = await readJsonBody(c, config.maxRequestBodyBytes);
    if (!bodyResult.ok) {
      return c.json({ error: bodyResult.error }, bodyResult.status);
    }

    const parsed = regenerateSchema.safeParse(bodyResult.data);
    if (!parsed.success) {
      return c.json({ error: 'Yêu cầu tạo lại câu trả lời không hợp lệ.' }, 400);
    }

    if (!aiService.isConfigured()) {
      return c.json(
        {
          error:
            'Chưa cấu hình GEMINI_API_KEY trên Cloudflare Worker Secret. Vui lòng thiết lập API Key trước khi tiếp tục.',
        },
        503,
      );
    }

    const conv = await repositories.conversations.findById(parsed.data.conversationId);
    if (!conv) {
      return c.json({ error: 'Không tìm thấy cuộc trò chuyện.' }, 404);
    }

    const allMessages = await repositories.messages.listByConversation(conv.id);
    const targetAssistant = parsed.data.assistantMessageId
      ? allMessages.find(
          (m) => m.id === parsed.data.assistantMessageId && m.role === 'assistant',
        )
      : [...allMessages].reverse().find((m) => m.role === 'assistant');

    if (!targetAssistant) {
      return c.json({ error: 'Không tìm thấy tin nhắn cần tạo lại.' }, 404);
    }

    const targetIndex = allMessages.findIndex((m) => m.id === targetAssistant.id);
    const priorMessages = allMessages.slice(0, targetIndex);
    const history: ChatTurn[] = priorMessages
      .filter((m) => !m.error && m.content.trim().length > 0)
      .map((m) => ({ role: m.role, content: m.content }));

    if (history.length === 0) {
      return c.json(
        { error: 'Không có ngữ cảnh tin nhắn người dùng để tạo lại.' },
        400,
      );
    }

    try {
      await aiService.assertDailyCapNotExceeded();
    } catch (capErr) {
      const mapped = aiService.mapError(capErr);
      return c.json({ error: mapped.message }, mapped.statusCode as 429);
    }

    const savedSettings = await repositories.settings.get();
    let resolvedModel: string;
    try {
      resolvedModel = await aiService.resolveModel(
        parsed.data.model || savedSettings.selectedModel || undefined,
      );
    } catch (err) {
      const mapped = aiService.mapError(err);
      return c.json({ error: mapped.message }, mapped.statusCode as 400);
    }

    await repositories.messages.updateContent(targetAssistant.id, {
      content: '',
      model: resolvedModel,
      error: null,
    });

    return createSseStreamResponse(c, async (sendEvent, abortSignal) => {
      sendEvent('meta', {
        conversationId: conv.id,
        assistantMessageId: targetAssistant.id,
        model: resolvedModel,
      });

      let accumulated = '';
      try {
        accumulated = await aiService.streamChat(
          {
            model: resolvedModel,
            history,
            systemInstruction:
              parsed.data.systemInstruction ?? savedSettings.systemInstruction,
            temperature: parsed.data.temperature ?? savedSettings.temperature,
            maxOutputTokens:
              parsed.data.maxOutputTokens ?? savedSettings.maxOutputTokens,
            abortSignal,
          },
          (chunkText) => {
            accumulated += chunkText;
            sendEvent('chunk', { text: chunkText });
          },
        );

        await repositories.messages.updateContent(targetAssistant.id, {
          content: accumulated,
          model: resolvedModel,
          error: null,
        });
        await repositories.conversations.touch(conv.id, resolvedModel);

        if (!abortSignal.aborted) {
          sendEvent('done', {
            messageId: targetAssistant.id,
            content: accumulated,
            model: resolvedModel,
          });
        }
      } catch (err) {
        if (abortSignal.aborted) {
          await repositories.messages.updateContent(targetAssistant.id, {
            content: accumulated,
            model: resolvedModel,
            error: accumulated ? null : 'Đã dừng tạo câu trả lời.',
          });
        } else {
          const mapped = aiService.mapError(err);
          await repositories.messages.updateContent(targetAssistant.id, {
            content: accumulated,
            model: resolvedModel,
            error: mapped.message,
          });
          sendEvent('error', {
            code: mapped.code,
            error: mapped.message,
          });
        }
      }
    });
  });

  return api;
}
