import type {
  ApiConnectionStatus,
  AppSettings,
  Conversation,
  ConversationDetail,
  GeminiModelInfo,
  MessageRating,
  StreamCallbacks,
} from '../types/chat';

/**
 * Chuẩn hóa URL API gốc từ biến môi trường VITE_API_BASE_URL.
 * Khi để trống (local dev với Vite proxy hoặc cùng domain), mặc định trả về '/api'.
 */
export function resolveApiBaseUrl(rawBaseUrl?: string): string {
  const trimmed = rawBaseUrl?.trim() ?? '';
  if (!trimmed) {
    return '/api';
  }

  const withoutTrailingSlashes = trimmed.replace(/\/+$/, '');
  if (!withoutTrailingSlashes) {
    return '/api';
  }

  return withoutTrailingSlashes.endsWith('/api')
    ? withoutTrailingSlashes
    : `${withoutTrailingSlashes}/api`;
}

const rawApiBaseUrl =
  typeof import.meta !== 'undefined' && import.meta.env
    ? import.meta.env.VITE_API_BASE_URL
    : undefined;

const API_BASE = resolveApiBaseUrl(rawApiBaseUrl);

async function parseErrorMessage(response: Response, fallback: string): Promise<string> {
  const contentType = (response.headers.get('content-type') ?? '').toLowerCase();
  if (!contentType.includes('application/json')) {
    return fallback;
  }
  const data = await response.json().catch(() => null);
  if (data && typeof data === 'object') {
    const record = data as { error?: unknown; message?: unknown };
    if (typeof record.error === 'string' && record.error.trim()) return record.error;
    if (typeof record.message === 'string' && record.message.trim()) return record.message;
  }
  return fallback;
}

async function requestJson<T>(url: string, options?: RequestInit): Promise<T> {
  const response = await fetch(`${API_BASE}${url}`, {
    headers: {
      'Content-Type': 'application/json',
      ...(options?.headers ?? {}),
    },
    ...options,
  });

  if (!response.ok) {
    const message = await parseErrorMessage(response, `Lỗi máy chủ (${response.status})`);
    throw new Error(message);
  }

  const contentType = (response.headers.get('content-type') ?? '').toLowerCase();
  if (!contentType.includes('application/json')) {
    throw new Error(
      'Phản hồi từ máy chủ không phải JSON (kiểm tra kết nối Backend hoặc biến VITE_API_BASE_URL).',
    );
  }

  try {
    return (await response.json()) as T;
  } catch {
    throw new Error('Dữ liệu JSON trả về từ máy chủ không hợp lệ.');
  }
}

function assertObject(value: unknown, context: string): Record<string, unknown> {
  if (!value || typeof value !== 'object' || Array.isArray(value)) {
    throw new Error(`Dữ liệu ${context} không đúng định dạng.`);
  }
  return value as Record<string, unknown>;
}

export const apiService = {
  // Kiểm tra trạng thái kết nối AI
  async getStatus(): Promise<ApiConnectionStatus> {
    const data = await requestJson<ApiConnectionStatus>('/health/ai');
    assertObject(data, 'trạng thái AI');
    return data;
  },

  // Lấy danh sách model thực tế từ Gemini API
  async getModels(refresh = false): Promise<{
    models: GeminiModelInfo[];
    status: ApiConnectionStatus;
  }> {
    const query = refresh ? '?refresh=true' : '';
    const data = await requestJson<{
      models?: unknown;
      status: ApiConnectionStatus;
    }>(`/models${query}`);
    const obj = assertObject(data, 'danh sách model');
    return {
      models: Array.isArray(obj.models) ? (obj.models as GeminiModelInfo[]) : [],
      status: assertObject(obj.status, 'trạng thái model') as unknown as ApiConnectionStatus,
    };
  },

  // Quản lý cài đặt
  async getSettings(): Promise<AppSettings> {
    const data = await requestJson<AppSettings>('/settings');
    assertObject(data, 'cài đặt');
    return data;
  },

  async updateSettings(patch: Partial<AppSettings>): Promise<AppSettings> {
    const data = await requestJson<AppSettings>('/settings', {
      method: 'PUT',
      body: JSON.stringify(patch),
    });
    assertObject(data, 'cập nhật cài đặt');
    return data;
  },

  // Quản lý cuộc trò chuyện
  async listConversations(search?: string): Promise<Conversation[]> {
    const params = search?.trim() ? `?q=${encodeURIComponent(search.trim())}` : '';
    const data = await requestJson<unknown>(`/conversations${params}`);
    if (!Array.isArray(data)) {
      throw new Error('Danh sách cuộc trò chuyện trả về không phải mảng.');
    }
    return data as Conversation[];
  },

  async getConversation(id: string): Promise<ConversationDetail> {
    const data = await requestJson<ConversationDetail>(
      `/conversations/${encodeURIComponent(id)}`,
    );
    const obj = assertObject(data, 'chi tiết cuộc trò chuyện');
    return {
      ...(obj as unknown as ConversationDetail),
      messages: Array.isArray(obj.messages) ? (obj.messages as ConversationDetail['messages']) : [],
    };
  },

  async createConversation(payload?: {
    title?: string;
    model?: string;
    systemInstruction?: string;
  }): Promise<Conversation> {
    const data = await requestJson<Conversation>('/conversations', {
      method: 'POST',
      body: JSON.stringify(payload ?? {}),
    });
    assertObject(data, 'tạo cuộc trò chuyện');
    return data;
  },

  async renameConversation(id: string, title: string): Promise<Conversation> {
    const data = await requestJson<Conversation>(`/conversations/${encodeURIComponent(id)}`, {
      method: 'PATCH',
      body: JSON.stringify({ title }),
    });
    assertObject(data, 'đổi tên cuộc trò chuyện');
    return data;
  },

  async deleteConversation(id: string): Promise<{ deleted: boolean }> {
    const data = await requestJson<{ deleted: boolean }>(`/conversations/${encodeURIComponent(id)}`, {
      method: 'DELETE',
    });
    assertObject(data, 'xóa cuộc trò chuyện');
    return data;
  },

  async clearAllConversations(): Promise<{ deletedCount: number }> {
    const data = await requestJson<{ deletedCount: number }>('/conversations', {
      method: 'DELETE',
    });
    assertObject(data, 'xóa toàn bộ cuộc trò chuyện');
    return data;
  },

  async rateMessage(messageId: string, rating: MessageRating): Promise<{ id: string; rating: MessageRating }> {
    const data = await requestJson<{ id: string; rating: MessageRating }>(
      `/messages/${encodeURIComponent(messageId)}/rating`,
      {
        method: 'PATCH',
        body: JSON.stringify({ rating }),
      },
    );
    assertObject(data, 'đánh giá tin nhắn');
    return data;
  },

  // Gửi tin nhắn với streaming SSE
  async streamChat(
    payload: {
      conversationId?: string;
      message: string;
      model?: string;
      systemInstruction?: string;
      temperature?: number;
      maxOutputTokens?: number;
    },
    callbacks: StreamCallbacks,
    signal?: AbortSignal,
  ): Promise<void> {
    await consumeSseStream(`${API_BASE}/chat/stream`, payload, callbacks, signal);
  },

  // Tạo lại câu trả lời (Regenerate) với streaming SSE
  async regenerateStream(
    payload: {
      conversationId: string;
      assistantMessageId?: string;
      model?: string;
      systemInstruction?: string;
      temperature?: number;
      maxOutputTokens?: number;
    },
    callbacks: StreamCallbacks,
    signal?: AbortSignal,
  ): Promise<void> {
    await consumeSseStream(`${API_BASE}/chat/regenerate`, payload, callbacks, signal);
  },
};

async function consumeSseStream(
  url: string,
  body: unknown,
  callbacks: StreamCallbacks,
  signal?: AbortSignal,
): Promise<void> {
  const response = await fetch(url, {
    method: 'POST',
    headers: {
      'Content-Type': 'application/json',
      Accept: 'text/event-stream',
    },
    body: JSON.stringify(body),
    signal,
  });

  if (!response.ok) {
    const msg = await parseErrorMessage(response, `Không thể kết nối máy chủ (${response.status})`);
    callbacks.onError?.(msg);
    return;
  }

  const contentType = (response.headers.get('content-type') ?? '').toLowerCase();
  if (contentType.includes('text/html')) {
    callbacks.onError?.(
      'Không kết nối được tới API Backend (kiểm tra cấu hình VITE_API_BASE_URL).',
    );
    return;
  }

  if (!response.body) {
    callbacks.onError?.('Trình duyệt không hỗ trợ luồng dữ liệu phản hồi (ReadableStream).');
    return;
  }

  const reader = response.body.getReader();
  const decoder = new TextDecoder('utf-8');
  let buffer = '';

  const dispatchEvent = (rawEvent: string) => {
    const lines = rawEvent.split(/\r?\n/);
    let eventName = 'message';
    const dataLines: string[] = [];

    for (const line of lines) {
      if (line.startsWith('event:')) {
        eventName = line.slice(6).trim();
      } else if (line.startsWith('data:')) {
        dataLines.push(line.slice(5).trimStart());
      }
    }

    if (dataLines.length === 0) return;
    const rawData = dataLines.join('\n');

    try {
      const parsed = JSON.parse(rawData);
      if (eventName === 'meta') {
        callbacks.onMeta?.(parsed);
      } else if (eventName === 'chunk') {
        callbacks.onChunk?.(parsed.text ?? '');
      } else if (eventName === 'title') {
        callbacks.onTitle?.(parsed.title ?? '');
      } else if (eventName === 'done') {
        callbacks.onDone?.(parsed);
      } else if (eventName === 'error') {
        callbacks.onError?.(parsed.error ?? 'Đã xảy ra lỗi khi tạo phản hồi.', parsed.code);
      }
    } catch {
      // Bỏ qua frame không hợp lệ
    }
  };

  while (true) {
    const { value, done } = await reader.read();
    if (done) break;

    buffer += decoder.decode(value, { stream: true });
    const parts = buffer.split(/\r?\n\r?\n/);
    buffer = parts.pop() ?? '';
    for (const part of parts) {
      if (part.trim()) dispatchEvent(part);
    }
  }

  if (buffer.trim()) {
    dispatchEvent(buffer);
  }
}
