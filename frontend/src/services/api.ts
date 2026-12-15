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

async function requestJson<T>(url: string, options?: RequestInit): Promise<T> {
  const response = await fetch(`${API_BASE}${url}`, {
    headers: {
      'Content-Type': 'application/json',
      ...(options?.headers ?? {}),
    },
    ...options,
  });

  const data = await response.json().catch(() => ({}));
  if (!response.ok) {
    const message =
      (data as { error?: string; message?: string })?.error ||
      (data as { message?: string })?.message ||
      `Lỗi máy chủ (${response.status})`;
    throw new Error(message);
  }
  return data as T;
}

export const apiService = {
  // Kiểm tra trạng thái kết nối AI
  getStatus(): Promise<ApiConnectionStatus> {
    return requestJson<ApiConnectionStatus>('/health/ai');
  },

  // Lấy danh sách model thực tế từ Gemini API
  getModels(refresh = false): Promise<{
    models: GeminiModelInfo[];
    status: ApiConnectionStatus;
  }> {
    const query = refresh ? '?refresh=true' : '';
    return requestJson(`/models${query}`);
  },

  // Quản lý cài đặt
  getSettings(): Promise<AppSettings> {
    return requestJson<AppSettings>('/settings');
  },

  updateSettings(patch: Partial<AppSettings>): Promise<AppSettings> {
    return requestJson<AppSettings>('/settings', {
      method: 'PUT',
      body: JSON.stringify(patch),
    });
  },

  // Quản lý cuộc trò chuyện
  listConversations(search?: string): Promise<Conversation[]> {
    const params = search?.trim() ? `?q=${encodeURIComponent(search.trim())}` : '';
    return requestJson<Conversation[]>(`/conversations${params}`);
  },

  getConversation(id: string): Promise<ConversationDetail> {
    return requestJson<ConversationDetail>(`/conversations/${encodeURIComponent(id)}`);
  },

  createConversation(payload?: {
    title?: string;
    model?: string;
    systemInstruction?: string;
  }): Promise<Conversation> {
    return requestJson<Conversation>('/conversations', {
      method: 'POST',
      body: JSON.stringify(payload ?? {}),
    });
  },

  renameConversation(id: string, title: string): Promise<Conversation> {
    return requestJson<Conversation>(`/conversations/${encodeURIComponent(id)}`, {
      method: 'PATCH',
      body: JSON.stringify({ title }),
    });
  },

  deleteConversation(id: string): Promise<{ deleted: boolean }> {
    return requestJson<{ deleted: boolean }>(`/conversations/${encodeURIComponent(id)}`, {
      method: 'DELETE',
    });
  },

  clearAllConversations(): Promise<{ deletedCount: number }> {
    return requestJson<{ deletedCount: number }>('/conversations', {
      method: 'DELETE',
    });
  },

  rateMessage(messageId: string, rating: MessageRating): Promise<{ id: string; rating: MessageRating }> {
    return requestJson(`/messages/${encodeURIComponent(messageId)}/rating`, {
      method: 'PATCH',
      body: JSON.stringify({ rating }),
    });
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
    const errJson = await response.json().catch(() => ({}));
    const msg =
      (errJson as { error?: string })?.error || `Không thể kết nối máy chủ (${response.status})`;
    callbacks.onError?.(msg);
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
