import { GoogleGenAI, type Content, type Model } from '@google/genai';
import { env } from '../config/env.js';
import { usageRepository } from '../database/repositories.js';
import type {
  AIErrorResult,
  AIProvider,
  ApiConnectionStatus,
  GeminiModelInfo,
  GenerateChatParams,
} from '../types/ai.js';

const MODEL_CACHE_TTL_MS = 5 * 60 * 1000;

const EXCLUDED_MODEL_PATTERNS = [
  'embedding',
  'imagen',
  'veo',
  'lyria',
  '-tts',
  '-image',
  'nano-banana',
  'transcribe',
  'native-audio',
  'robotics',
  'computer-use',
  'aqa',
  'customtools',
];

function getModelPriority(model: GeminiModelInfo): number {
  const id = model.id.toLowerCase();
  if (id === 'gemini-3.5-flash-lite') return 100;
  if (id === 'gemini-flash-lite-latest') return 98;
  if (id === 'gemini-flash-latest') return 95;
  if (id === 'gemini-3.8-flash') return 92;
  if (id === 'gemini-3.5-flash') return 90;
  if (id.includes('flash-lite') && !id.includes('2.5') && !id.includes('preview') && !id.includes('omni')) return 85;
  if (id.includes('flash') && !id.includes('2.5') && !id.includes('preview') && !id.includes('omni')) return 80;
  if (id.includes('gemini-4')) return 70;
  if (id.includes('flash') && !id.includes('2.5')) return 60;
  if (model.freeTierFriendly && !id.includes('2.5')) return 50;
  if (id === 'gemini-pro-latest') return 35;
  if (id.includes('2.5')) return 10;
  return 25;
}

function stripModelsPrefix(name: string): string {
  return name.startsWith('models/') ? name.slice('models/'.length) : name;
}

function isChatCapableModel(model: Model): boolean {
  const id = stripModelsPrefix(model.name || '').toLowerCase();
  if (!id || !id.includes('gemini')) return false;
  if (EXCLUDED_MODEL_PATTERNS.some((pattern) => id.includes(pattern))) {
    return false;
  }
  const actions = model.supportedActions ?? [];
  return actions.includes('generateContent');
}

function classifyFreeTier(modelId: string): {
  freeTierFriendly: boolean;
  freeTierNote: string;
} {
  const lower = modelId.toLowerCase();
  if (lower.includes('flash-lite') || lower.includes('flash')) {
    return {
      freeTierFriendly: true,
      freeTierNote:
        'Thường được hỗ trợ trong Gemini API Free Tier với hạn mức cao hơn dòng Pro (phụ thuộc khu vực và chính sách của Google).',
    };
  }
  if (lower.includes('pro')) {
    return {
      freeTierFriendly: false,
      freeTierNote:
        'Dòng Pro tiêu tốn nhiều tài nguyên hơn và có hạn mức Free Tier thấp hoặc yêu cầu Billing ở một số khu vực.',
    };
  }
  return {
    freeTierFriendly: true,
    freeTierNote:
      'Hạn mức Free Tier phụ thuộc vào chính sách hiện hành của Google theo khu vực và tài khoản.',
  };
}

function mapRawModel(model: Model): GeminiModelInfo {
  const fullName = model.name || '';
  const id = stripModelsPrefix(fullName);
  const { freeTierFriendly, freeTierNote } = classifyFreeTier(id);

  return {
    id,
    name: fullName,
    displayName: model.displayName || id,
    description: model.description || '',
    inputTokenLimit: model.inputTokenLimit ?? null,
    outputTokenLimit: model.outputTokenLimit ?? null,
    supportsTemperature: model.maxTemperature === undefined || model.maxTemperature > 0,
    supportsMaxOutputTokens:
      model.outputTokenLimit === undefined || model.outputTokenLimit > 0,
    maxTemperature: model.maxTemperature ?? 2,
    freeTierFriendly,
    freeTierNote,
  };
}

export function mapGeminiError(error: unknown): AIErrorResult {
  if (error instanceof Error && error.name === 'AbortError') {
    return {
      code: 'ABORTED',
      message: 'Quá trình tạo câu trả lời đã được dừng theo yêu cầu của bạn.',
      statusCode: 499,
    };
  }

  const rawMessage = error instanceof Error ? error.message : String(error ?? '');
  const lower = rawMessage.toLowerCase();

  if (lower.includes('api key not valid') || lower.includes('api_key_invalid') || lower.includes('401')) {
    return {
      code: 'INVALID_API_KEY',
      message:
        'GEMINI_API_KEY không hợp lệ hoặc đã bị thu hồi. Vui lòng kiểm tra lại khóa trong backend/.env.',
      statusCode: 401,
    };
  }

  if (
    lower.includes('429') ||
    lower.includes('quota') ||
    lower.includes('resource_exhausted') ||
    lower.includes('rate limit')
  ) {
    return {
      code: 'QUOTA_EXCEEDED',
      message:
        'Đã hết hạn mức miễn phí (Quota / Rate Limit) của Gemini API cho model này. Hãy đợi ít phút, giảm tần suất gửi hoặc đổi sang model Flash/Flash-Lite khác trong Cài đặt. Hệ thống không tự động chuyển sang gói trả phí.',
      statusCode: 429,
    };
  }

  if (
    lower.includes('503') ||
    lower.includes('high demand') ||
    lower.includes('temporarily unavailable') ||
    lower.includes('overloaded')
  ) {
    return {
      code: 'MODEL_UNAVAILABLE',
      message:
        'Model Gemini đang quá tải tạm thời (503). Vui lòng thử lại sau vài giây hoặc chuyển sang model Flash-Lite khác trong Cài đặt.',
      statusCode: 503,
    };
  }

  if (lower.includes('not found') || lower.includes('404') || lower.includes('is not supported')) {
    return {
      code: 'MODEL_UNAVAILABLE',
      message:
        'Model hiện tại không còn khả dụng hoặc không hỗ trợ thao tác này. Vui lòng vào Cài đặt và nhấn "Kiểm tra & Tải lại model" để chọn model khác.',
      statusCode: 400,
    };
  }

  if (lower.includes('safety') || lower.includes('blocked')) {
    return {
      code: 'SAFETY_BLOCKED',
      message:
        'Nội dung phản hồi đã bị bộ lọc an toàn của Gemini chặn. Hãy thử diễn đạt lại câu hỏi rõ ràng hơn.',
      statusCode: 400,
    };
  }

  return {
    code: 'UNKNOWN_ERROR',
    message:
      'Không thể kết nối hoặc nhận phản hồi từ Gemini API. Vui lòng kiểm tra kết nối mạng và trạng thái API trong Cài đặt.',
    statusCode: 502,
  };
}

export class GeminiProvider implements AIProvider {
  readonly providerName = 'Google Gemini';
  private client: GoogleGenAI | null = null;
  private cachedModels: GeminiModelInfo[] = [];
  private lastModelsFetchAt = 0;

  private getClient(): GoogleGenAI | null {
    if (!env.geminiApiKey) return null;
    if (!this.client) {
      this.client = new GoogleGenAI({ apiKey: env.geminiApiKey });
    }
    return this.client;
  }

  isConfigured(): boolean {
    return Boolean(env.geminiApiKey);
  }

  async listModels(forceRefresh = false): Promise<GeminiModelInfo[]> {
    const client = this.getClient();
    if (!client) {
      return [];
    }

    const cacheValid =
      !forceRefresh &&
      this.cachedModels.length > 0 &&
      Date.now() - this.lastModelsFetchAt < MODEL_CACHE_TTL_MS;

    if (cacheValid) {
      return this.cachedModels;
    }

    const pager = await client.models.list({ config: { pageSize: 100 } });
    const collected: GeminiModelInfo[] = [];

    for await (const rawModel of pager) {
      if (isChatCapableModel(rawModel)) {
        collected.push(mapRawModel(rawModel));
      }
    }

    // Ưu tiên đưa các model Flash / Flash-Lite Free Tier lên trước
    collected.sort((a, b) => {
      const diff = getModelPriority(b) - getModelPriority(a);
      if (diff !== 0) return diff;
      return b.id.localeCompare(a.id);
    });

    this.cachedModels = collected;
    this.lastModelsFetchAt = Date.now();
    return collected;
  }

  async checkStatus(): Promise<ApiConnectionStatus> {
    const dailyRequestsUsed = usageRepository.getDailyCount();

    if (!this.isConfigured()) {
      return {
        connected: false,
        provider: this.providerName,
        keyConfigured: false,
        message:
          'Chưa cấu hình GEMINI_API_KEY trong file backend/.env. Hãy sao chép backend/.env.example thành backend/.env và dán API Key miễn phí từ Google AI Studio.',
        dailyRequestsUsed,
        dailyRequestCap: env.dailyAiRequestCap,
      };
    }

    try {
      const models = await this.listModels(false);
      return {
        connected: true,
        provider: this.providerName,
        keyConfigured: true,
        message: `Kết nối Google Gemini API thành công. Đã phát hiện ${models.length} model trò chuyện khả dụng.`,
        dailyRequestsUsed,
        dailyRequestCap: env.dailyAiRequestCap,
      };
    } catch (err) {
      const mapped = mapGeminiError(err);
      return {
        connected: false,
        provider: this.providerName,
        keyConfigured: true,
        message: mapped.message,
        dailyRequestsUsed,
        dailyRequestCap: env.dailyAiRequestCap,
      };
    }
  }

  async streamChat(
    params: GenerateChatParams,
    onChunk: (text: string) => void,
  ): Promise<string> {
    const client = this.getClient();
    if (!client) {
      const err = new Error('Chưa cấu hình GEMINI_API_KEY trong backend/.env.');
      err.name = 'MissingApiKeyError';
      throw err;
    }

    const contents = normalizeTurns(params.history);

    const availableModels = await this.listModels(false).catch(() => []);
    const modelMeta = availableModels.find((m) => m.id === params.model);

    const config: Record<string, unknown> = {};
    if (params.systemInstruction?.trim()) {
      config.systemInstruction = params.systemInstruction.trim();
    }
    if (
      params.temperature !== undefined &&
      (!modelMeta || modelMeta.supportsTemperature)
    ) {
      const maxT = modelMeta?.maxTemperature ?? 2;
      config.temperature = Math.max(0, Math.min(params.temperature, maxT));
    }
    if (
      params.maxOutputTokens !== undefined &&
      (!modelMeta || modelMeta.supportsMaxOutputTokens)
    ) {
      const limit = modelMeta?.outputTokenLimit ?? 8192;
      config.maxOutputTokens = Math.max(64, Math.min(params.maxOutputTokens, limit));
    }
    if (params.abortSignal) {
      config.abortSignal = params.abortSignal;
    }

    const stream = await client.models.generateContentStream({
      model: params.model,
      contents,
      config,
    });

    let fullText = '';
    for await (const chunk of stream) {
      if (params.abortSignal?.aborted) {
        break;
      }
      const chunkText = chunk.text ?? '';
      if (chunkText) {
        fullText += chunkText;
        onChunk(chunkText);
      }
    }

    return fullText;
  }

  async generateTitle(model: string, firstUserMessage: string): Promise<string> {
    const fallback = buildFallbackTitle(firstUserMessage);
    const client = this.getClient();
    if (!client) return fallback;

    try {
      const response = await client.models.generateContent({
        model,
        contents: `Tạo một tiêu đề rất ngắn gọn (tối đa 7 từ, không dấu ngoặc kép, cùng ngôn ngữ với nội dung) tóm tắt câu hỏi sau:\n\n${firstUserMessage.slice(0, 400)}`,
        config: {
          temperature: 0.3,
          maxOutputTokens: 32,
        },
      });
      const candidate = (response.text ?? '').replace(/["'*#\n\r]/g, '').trim();
      return candidate ? candidate.slice(0, 80) : fallback;
    } catch {
      return fallback;
    }
  }
}

function buildFallbackTitle(text: string): string {
  const cleaned = text.replace(/\s+/g, ' ').trim();
  if (!cleaned) return 'Cuộc trò chuyện mới';
  return cleaned.length > 48 ? `${cleaned.slice(0, 45)}...` : cleaned;
}

function normalizeTurns(history: GenerateChatParams['history']): Content[] {
  const merged: Array<{ role: 'user' | 'model'; text: string }> = [];
  for (const turn of history) {
    const text = turn.content.trim();
    if (!text) continue;
    const geminiRole = turn.role === 'assistant' ? 'model' : 'user';
    const last = merged[merged.length - 1];
    if (last && last.role === geminiRole) {
      last.text = `${last.text}\n\n${text}`;
    } else {
      merged.push({ role: geminiRole, text });
    }
  }
  return merged.map((item) => ({
    role: item.role,
    parts: [{ text: item.text }],
  }));
}
