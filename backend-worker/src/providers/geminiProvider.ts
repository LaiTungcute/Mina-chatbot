import type {
  AIErrorResult,
  AIProvider,
  ApiConnectionStatus,
  ChatTurn,
  GeminiModelInfo,
  GenerateChatParams,
} from '../types/ai';

const GEMINI_API_BASE = 'https://generativelanguage.googleapis.com/v1beta';
const MODEL_CACHE_TTL_MS = 5 * 60 * 1000;
const REQUEST_TIMEOUT_MS = 25_000;
const STREAM_TIMEOUT_MS = 90_000;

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

interface RawGeminiModel {
  name?: string;
  displayName?: string;
  description?: string;
  inputTokenLimit?: number;
  outputTokenLimit?: number;
  maxTemperature?: number;
  supportedGenerationMethods?: string[];
  supportedActions?: string[];
}

interface RawGeminiStreamChunk {
  candidates?: Array<{
    content?: {
      parts?: Array<{ text?: string }>;
    };
    finishReason?: string;
  }>;
  promptFeedback?: {
    blockReason?: string;
  };
  error?: {
    code?: number;
    message?: string;
    status?: string;
  };
}

class GeminiHttpError extends Error {
  readonly status: number;
  constructor(status: number, message: string) {
    super(message);
    this.name = 'GeminiHttpError';
    this.status = status;
  }
}

class GeminiTimeoutError extends Error {
  constructor(message = 'Gemini API request timeout') {
    super(message);
    this.name = 'TimeoutError';
  }
}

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

function isChatCapableModel(model: RawGeminiModel): boolean {
  const id = stripModelsPrefix(model.name || '').toLowerCase();
  if (!id || !id.includes('gemini')) return false;
  if (EXCLUDED_MODEL_PATTERNS.some((pattern) => id.includes(pattern))) {
    return false;
  }
  const actions = model.supportedActions ?? model.supportedGenerationMethods ?? [];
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

function mapRawModel(model: RawGeminiModel): GeminiModelInfo {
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
  if (error instanceof Error && error.name === 'TimeoutError') {
    return {
      code: 'TIMEOUT',
      message:
        'Kết nối tới Gemini API bị quá thời gian chờ (timeout). Vui lòng thử lại sau.',
      statusCode: 504,
    };
  }

  if (error instanceof Error && error.name === 'AbortError') {
    return {
      code: 'ABORTED',
      message: 'Quá trình tạo câu trả lời đã được dừng theo yêu cầu của bạn.',
      statusCode: 499,
    };
  }

  const httpStatus = error instanceof GeminiHttpError ? error.status : undefined;
  const rawMessage = error instanceof Error ? error.message : String(error ?? '');
  const lower = rawMessage.toLowerCase();

  if (
    httpStatus === 401 ||
    lower.includes('api key not valid') ||
    lower.includes('api_key_invalid') ||
    lower.includes('401')
  ) {
    return {
      code: 'INVALID_API_KEY',
      message:
        'GEMINI_API_KEY không hợp lệ hoặc đã bị thu hồi. Vui lòng kiểm tra lại Cloudflare Worker Secret GEMINI_API_KEY.',
      statusCode: 401,
    };
  }

  if (
    httpStatus === 429 ||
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
    httpStatus === 503 ||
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

  if (
    httpStatus === 404 ||
    lower.includes('not found') ||
    lower.includes('404') ||
    lower.includes('is not supported')
  ) {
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

function buildFallbackTitle(text: string): string {
  const cleaned = text.replace(/\s+/g, ' ').trim();
  if (!cleaned) return 'Cuộc trò chuyện mới';
  return cleaned.length > 48 ? `${cleaned.slice(0, 45)}...` : cleaned;
}

export function normalizeTurns(history: ChatTurn[]): Array<{
  role: 'user' | 'model';
  parts: Array<{ text: string }>;
}> {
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

function createLinkedTimeoutSignal(
  timeoutMs: number,
  externalSignal?: AbortSignal,
): { signal: AbortSignal; cleanup: () => void; wasTimeout: () => boolean } {
  const controller = new AbortController();
  let timedOut = false;

  const timer = setTimeout(() => {
    timedOut = true;
    controller.abort(new GeminiTimeoutError());
  }, timeoutMs);

  const onExternalAbort = () => {
    controller.abort(externalSignal?.reason);
  };

  if (externalSignal) {
    if (externalSignal.aborted) {
      onExternalAbort();
    } else {
      externalSignal.addEventListener('abort', onExternalAbort, { once: true });
    }
  }

  return {
    signal: controller.signal,
    wasTimeout: () => timedOut,
    cleanup: () => {
      clearTimeout(timer);
      externalSignal?.removeEventListener('abort', onExternalAbort);
    },
  };
}

async function readGeminiError(response: Response): Promise<GeminiHttpError> {
  const body = (await response.json().catch(() => null)) as {
    error?: { message?: string; status?: string };
  } | null;
  const msg =
    body?.error?.message ||
    body?.error?.status ||
    `Gemini API error (${response.status})`;
  return new GeminiHttpError(response.status, `${response.status}: ${msg}`);
}

export interface GeminiProviderOptions {
  apiKey: string;
  fetchImpl?: typeof fetch;
}

/**
 * Triển khai AIProvider cho Google Gemini REST API (chạy thuần Web Standard fetch trên Cloudflare Workers).
 */
export class GeminiProvider implements AIProvider {
  readonly providerName = 'Google Gemini';
  private readonly apiKey: string;
  private readonly fetchFn: typeof fetch;
  private cachedModels: GeminiModelInfo[] = [];
  private lastModelsFetchAt = 0;

  constructor(options: GeminiProviderOptions) {
    this.apiKey = options.apiKey.trim();
    this.fetchFn = options.fetchImpl ?? ((input, init) => fetch(input, init));
  }

  isConfigured(): boolean {
    return Boolean(this.apiKey);
  }

  async listModels(forceRefresh = false): Promise<GeminiModelInfo[]> {
    if (!this.isConfigured()) {
      return [];
    }

    const cacheValid =
      !forceRefresh &&
      this.cachedModels.length > 0 &&
      Date.now() - this.lastModelsFetchAt < MODEL_CACHE_TTL_MS;

    if (cacheValid) {
      return this.cachedModels;
    }

    const collected: GeminiModelInfo[] = [];
    let pageToken: string | undefined;
    let pages = 0;

    do {
      pages += 1;
      const url = new URL(`${GEMINI_API_BASE}/models`);
      url.searchParams.set('pageSize', '100');
      if (pageToken) {
        url.searchParams.set('pageToken', pageToken);
      }

      const { signal, cleanup, wasTimeout } = createLinkedTimeoutSignal(REQUEST_TIMEOUT_MS);
      let data: { models?: RawGeminiModel[]; nextPageToken?: string };
      try {
        const res = await this.fetchFn(url.toString(), {
          method: 'GET',
          headers: {
            'x-goog-api-key': this.apiKey,
          },
          signal,
        });

        if (!res.ok) {
          throw await readGeminiError(res);
        }

        data = (await res.json()) as { models?: RawGeminiModel[]; nextPageToken?: string };
      } catch (err) {
        if (wasTimeout()) {
          throw new GeminiTimeoutError();
        }
        throw err;
      } finally {
        cleanup();
      }

      for (const rawModel of data.models ?? []) {
        if (isChatCapableModel(rawModel)) {
          collected.push(mapRawModel(rawModel));
        }
      }

      pageToken = data.nextPageToken;
    } while (pageToken && pages < 5);

    collected.sort((a, b) => {
      const diff = getModelPriority(b) - getModelPriority(a);
      if (diff !== 0) return diff;
      return b.id.localeCompare(a.id);
    });

    this.cachedModels = collected;
    this.lastModelsFetchAt = Date.now();
    return collected;
  }

  async checkStatus(
    dailyRequestsUsed: number,
    dailyRequestCap: number,
  ): Promise<ApiConnectionStatus> {
    if (!this.isConfigured()) {
      return {
        connected: false,
        provider: this.providerName,
        keyConfigured: false,
        message:
          'Chưa cấu hình GEMINI_API_KEY trên Cloudflare Worker Secret. Hãy thiết lập secret GEMINI_API_KEY cho Worker trước khi sử dụng.',
        dailyRequestsUsed,
        dailyRequestCap,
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
        dailyRequestCap,
      };
    } catch (err) {
      const mapped = mapGeminiError(err);
      return {
        connected: false,
        provider: this.providerName,
        keyConfigured: true,
        message: mapped.message,
        dailyRequestsUsed,
        dailyRequestCap,
      };
    }
  }

  async streamChat(
    params: GenerateChatParams,
    onChunk: (text: string) => void | Promise<void>,
  ): Promise<string> {
    if (!this.isConfigured()) {
      const err = new Error('Chưa cấu hình GEMINI_API_KEY.');
      err.name = 'MissingApiKeyError';
      throw err;
    }

    const normalizedModelId = stripModelsPrefix(params.model);
    const availableModels = await this.listModels(false).catch(() => []);
    const modelMeta = availableModels.find((m) => m.id === normalizedModelId);

    const generationConfig: Record<string, unknown> = {};
    if (
      params.temperature !== undefined &&
      (!modelMeta || modelMeta.supportsTemperature)
    ) {
      const maxT = modelMeta?.maxTemperature ?? 2;
      generationConfig.temperature = Math.max(0, Math.min(params.temperature, maxT));
    }
    if (
      params.maxOutputTokens !== undefined &&
      (!modelMeta || modelMeta.supportsMaxOutputTokens)
    ) {
      const limit = modelMeta?.outputTokenLimit ?? 8192;
      generationConfig.maxOutputTokens = Math.max(64, Math.min(params.maxOutputTokens, limit));
    }

    const requestBody: Record<string, unknown> = {
      contents: normalizeTurns(params.history),
    };
    if (params.systemInstruction?.trim()) {
      requestBody.systemInstruction = {
        parts: [{ text: params.systemInstruction.trim() }],
      };
    }
    if (Object.keys(generationConfig).length > 0) {
      requestBody.generationConfig = generationConfig;
    }

    const url = `${GEMINI_API_BASE}/models/${encodeURIComponent(normalizedModelId)}:streamGenerateContent?alt=sse`;
    const { signal, cleanup, wasTimeout } = createLinkedTimeoutSignal(
      STREAM_TIMEOUT_MS,
      params.abortSignal,
    );

    try {
      const res = await this.fetchFn(url, {
        method: 'POST',
        headers: {
          'Content-Type': 'application/json',
          'x-goog-api-key': this.apiKey,
        },
        body: JSON.stringify(requestBody),
        signal,
      });

      if (!res.ok) {
        throw await readGeminiError(res);
      }

      if (!res.body) {
        throw new Error('Gemini API không trả về stream dữ liệu.');
      }

      const reader = res.body.getReader();
      const decoder = new TextDecoder('utf-8');
      let buffer = '';
      let fullText = '';

      const processSseBlock = async (rawBlock: string) => {
        const lines = rawBlock.split(/\r?\n/);
        const dataLines: string[] = [];
        for (const line of lines) {
          if (line.startsWith('data:')) {
            dataLines.push(line.slice(5).trimStart());
          }
        }
        if (dataLines.length === 0) return;
        const payloadText = dataLines.join('\n').trim();
        if (!payloadText || payloadText === '[DONE]') return;

        let chunk: RawGeminiStreamChunk;
        try {
          chunk = JSON.parse(payloadText) as RawGeminiStreamChunk;
        } catch {
          return;
        }

        if (chunk.error) {
          throw new GeminiHttpError(
            chunk.error.code ?? 502,
            chunk.error.message || 'Lỗi từ Gemini streaming API',
          );
        }

        if (chunk.promptFeedback?.blockReason) {
          throw new Error(`Safety blocked: ${chunk.promptFeedback.blockReason}`);
        }

        const candidate = chunk.candidates?.[0];
        const parts = candidate?.content?.parts ?? [];
        const chunkText = parts.map((p) => p.text ?? '').join('');

        if (chunkText) {
          fullText += chunkText;
          await onChunk(chunkText);
        } else if (
          ['SAFETY', 'PROHIBITED_CONTENT', 'BLOCKLIST', 'SPII'].includes(
            candidate?.finishReason ?? '',
          ) &&
          !fullText
        ) {
          throw new Error('Safety blocked');
        }
      };

      while (true) {
        if (params.abortSignal?.aborted) {
          const abortErr = new Error('Aborted');
          abortErr.name = 'AbortError';
          throw abortErr;
        }
        const { value, done } = await reader.read();
        if (done) break;

        buffer += decoder.decode(value, { stream: true });
        const parts = buffer.split(/\r?\n\r?\n/);
        buffer = parts.pop() ?? '';
        for (const part of parts) {
          if (part.trim()) {
            await processSseBlock(part);
          }
        }
      }

      if (buffer.trim()) {
        await processSseBlock(buffer);
      }

      return fullText;
    } catch (err) {
      if (wasTimeout()) {
        throw new GeminiTimeoutError();
      }
      if (params.abortSignal?.aborted) {
        const abortErr = new Error('Aborted');
        abortErr.name = 'AbortError';
        throw abortErr;
      }
      throw err;
    } finally {
      cleanup();
    }
  }

  async generateTitle(model: string, firstUserMessage: string): Promise<string> {
    const fallback = buildFallbackTitle(firstUserMessage);
    if (!this.isConfigured()) return fallback;

    const normalizedModelId = stripModelsPrefix(model);
    const url = `${GEMINI_API_BASE}/models/${encodeURIComponent(normalizedModelId)}:generateContent`;
    const { signal, cleanup } = createLinkedTimeoutSignal(REQUEST_TIMEOUT_MS);

    try {
      const res = await this.fetchFn(url, {
        method: 'POST',
        headers: {
          'Content-Type': 'application/json',
          'x-goog-api-key': this.apiKey,
        },
        body: JSON.stringify({
          contents: [
            {
              role: 'user',
              parts: [
                {
                  text: `Tạo một tiêu đề rất ngắn gọn (tối đa 7 từ, không dấu ngoặc kép, cùng ngôn ngữ với nội dung) tóm tắt câu hỏi sau:\n\n${firstUserMessage.slice(0, 400)}`,
                },
              ],
            },
          ],
          generationConfig: {
            temperature: 0.3,
            maxOutputTokens: 32,
          },
        }),
        signal,
      });

      if (!res.ok) return fallback;
      const data = (await res.json()) as RawGeminiStreamChunk;
      const rawText =
        data.candidates?.[0]?.content?.parts?.map((p) => p.text ?? '').join('') ?? '';
      const candidate = rawText.replace(/["'*#\n\r]/g, '').trim();
      return candidate ? candidate.slice(0, 80) : fallback;
    } catch {
      return fallback;
    } finally {
      cleanup();
    }
  }
}
