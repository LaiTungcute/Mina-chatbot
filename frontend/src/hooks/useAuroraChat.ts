import { useCallback, useEffect, useRef, useState } from 'react';
import { apiService } from '../services/api';
import type {
  ApiConnectionStatus,
  AppSettings,
  ChatMessage,
  Conversation,
  GeminiModelInfo,
  MessageRating,
} from '../types/chat';

const DEFAULT_SETTINGS: AppSettings = {
  selectedModel: '',
  systemInstruction:
    'Bạn là MINA AI, trợ lý AI thông minh, thân thiện và chính xác. Hãy trả lời rõ ràng bằng ngôn ngữ người dùng sử dụng (ưu tiên tiếng Việt nếu người dùng hỏi tiếng Việt), trình bày mạch lạc bằng Markdown khi phù hợp.',
  temperature: 0.7,
  maxOutputTokens: 2048,
  theme: 'dark',
};

const ACTIVE_CONV_STORAGE_KEY = 'aurora_active_conversation_id';
const THEME_STORAGE_KEY = 'aurora_theme';

function safeStorageGet(key: string): string | null {
  try {
    return localStorage.getItem(key);
  } catch {
    return null;
  }
}

function safeStorageSet(key: string, value: string): void {
  try {
    localStorage.setItem(key, value);
  } catch {
    // Bỏ qua khi trình duyệt chặn localStorage
  }
}

function safeStorageRemove(key: string): void {
  try {
    localStorage.removeItem(key);
  } catch {
    // Bỏ qua khi trình duyệt chặn localStorage
  }
}

function toArray<T>(value: unknown): T[] {
  return Array.isArray(value) ? (value as T[]) : [];
}

function normalizeSettings(raw: unknown, fallback: AppSettings = DEFAULT_SETTINGS): AppSettings {
  if (!raw || typeof raw !== 'object' || Array.isArray(raw)) {
    return fallback;
  }
  const obj = raw as Partial<AppSettings>;
  return {
    selectedModel: typeof obj.selectedModel === 'string' ? obj.selectedModel : fallback.selectedModel,
    systemInstruction:
      typeof obj.systemInstruction === 'string'
        ? obj.systemInstruction
        : fallback.systemInstruction,
    temperature:
      typeof obj.temperature === 'number' && Number.isFinite(obj.temperature)
        ? obj.temperature
        : fallback.temperature,
    maxOutputTokens:
      typeof obj.maxOutputTokens === 'number' && Number.isFinite(obj.maxOutputTokens)
        ? obj.maxOutputTokens
        : fallback.maxOutputTokens,
    theme: obj.theme === 'light' || obj.theme === 'dark' ? obj.theme : fallback.theme,
  };
}

export function useAuroraChat() {
  const [conversations, setConversations] = useState<Conversation[]>([]);
  const [activeConversationId, setActiveConversationId] = useState<string | null>(() =>
    safeStorageGet(ACTIVE_CONV_STORAGE_KEY),
  );
  const [messages, setMessages] = useState<ChatMessage[]>([]);
  const [searchQuery, setSearchQuery] = useState('');
  const [inputText, setInputText] = useState('');
  const [isStreaming, setIsStreaming] = useState(false);
  const [streamingMessageId, setStreamingMessageId] = useState<string | null>(null);
  const [settings, setSettings] = useState<AppSettings>(() => {
    const savedTheme = safeStorageGet(THEME_STORAGE_KEY);
    return {
      ...DEFAULT_SETTINGS,
      theme: savedTheme === 'light' || savedTheme === 'dark' ? savedTheme : 'dark',
    };
  });
  const [models, setModels] = useState<GeminiModelInfo[]>([]);
  const [aiStatus, setAiStatus] = useState<ApiConnectionStatus | null>(null);
  const [isRefreshingModels, setIsRefreshingModels] = useState(false);
  const [isSettingsOpen, setIsSettingsOpen] = useState(false);

  const abortControllerRef = useRef<AbortController | null>(null);

  // Áp dụng class dark lên thẻ html
  useEffect(() => {
    const root = document.documentElement;
    if (settings.theme === 'dark') {
      root.classList.add('dark');
    } else {
      root.classList.remove('dark');
    }
    safeStorageSet(THEME_STORAGE_KEY, settings.theme);
  }, [settings.theme]);

  // Lưu conversation đang chọn để khôi phục sau khi tải lại trang
  useEffect(() => {
    if (activeConversationId) {
      safeStorageSet(ACTIVE_CONV_STORAGE_KEY, activeConversationId);
    } else {
      safeStorageRemove(ACTIVE_CONV_STORAGE_KEY);
    }
  }, [activeConversationId]);

  const loadConversations = useCallback(async (query?: string) => {
    try {
      const list = await apiService.listConversations(query);
      setConversations(toArray<Conversation>(list));
    } catch {
      // Bỏ qua lỗi tạm thời khi backend chưa sẵn sàng
    }
  }, []);

  const refreshModelsAndStatus = useCallback(async (forceRefresh = false) => {
    setIsRefreshingModels(true);
    try {
      const result = await apiService.getModels(forceRefresh);
      const safeModels = toArray<GeminiModelInfo>(result?.models);
      setModels(safeModels);
      setAiStatus(result?.status ?? null);
      return { models: safeModels, status: result?.status };
    } catch (err) {
      setModels([]);
      setAiStatus({
        connected: false,
        provider: 'Google Gemini',
        keyConfigured: false,
        message:
          err instanceof Error
            ? err.message
            : 'Không thể kết nối tới Backend MINA AI.',
        dailyRequestsUsed: 0,
        dailyRequestCap: 250,
      });
      return null;
    } finally {
      setIsRefreshingModels(false);
    }
  }, []);

  // Khởi tạo dữ liệu ban đầu
  useEffect(() => {
    const init = async () => {
      try {
        const [settingsRes, modelsRes, convRes] = await Promise.allSettled([
          apiService.getSettings(),
          refreshModelsAndStatus(false),
          apiService.listConversations(),
        ]);

        const convList =
          convRes.status === 'fulfilled' ? toArray<Conversation>(convRes.value) : [];
        if (convRes.status === 'fulfilled') {
          setConversations(convList);
        }

        const loadedSettings =
          settingsRes.status === 'fulfilled'
            ? normalizeSettings(settingsRes.value)
            : DEFAULT_SETTINGS;
        const modelsResult = modelsRes.status === 'fulfilled' ? modelsRes.value : null;

        let nextSettings = loadedSettings;
        // Nếu chưa chọn model hoặc model cũ không còn trong danh sách khả dụng, chọn model Free Tier phù hợp đầu tiên
        if (modelsResult && modelsResult.models.length > 0) {
          const exists = modelsResult.models.some((m) => m.id === loadedSettings.selectedModel);
          if (!loadedSettings.selectedModel || !exists) {
            const preferred =
              modelsResult.models.find((m) => m.freeTierFriendly) ?? modelsResult.models[0];
            try {
              nextSettings = normalizeSettings(
                await apiService.updateSettings({ selectedModel: preferred.id }),
                loadedSettings,
              );
            } catch {
              nextSettings = { ...loadedSettings, selectedModel: preferred.id };
            }
          }
        }
        if (settingsRes.status === 'fulfilled') {
          setSettings(nextSettings);
        }

        const savedConvId = safeStorageGet(ACTIVE_CONV_STORAGE_KEY);
        if (savedConvId && convList.some((c) => c.id === savedConvId)) {
          const detail = await apiService.getConversation(savedConvId);
          if (detail && typeof detail.id === 'string') {
            setActiveConversationId(detail.id);
            setMessages(toArray<ChatMessage>(detail.messages));
          }
        } else if (savedConvId && convRes.status === 'fulfilled') {
          setActiveConversationId(null);
          setMessages([]);
        }
      } catch {
        // Backend chưa chạy
      }
    };
    void init();
  }, [refreshModelsAndStatus]);

  // Tìm kiếm lịch sử với debounce nhẹ
  useEffect(() => {
    const timer = setTimeout(() => {
      void loadConversations(searchQuery);
    }, 180);
    return () => clearTimeout(timer);
  }, [searchQuery, loadConversations]);

  const selectConversation = useCallback(async (id: string) => {
    if (abortControllerRef.current) {
      abortControllerRef.current.abort();
      abortControllerRef.current = null;
      setIsStreaming(false);
      setStreamingMessageId(null);
    }
    setIsSettingsOpen(false);
    setActiveConversationId(id);
    try {
      const detail = await apiService.getConversation(id);
      setMessages(toArray<ChatMessage>(detail?.messages));
    } catch {
      setMessages([]);
    }
  }, []);

  const startNewChat = useCallback(() => {
    if (abortControllerRef.current) {
      abortControllerRef.current.abort();
      abortControllerRef.current = null;
      setIsStreaming(false);
      setStreamingMessageId(null);
    }
    setIsSettingsOpen(false);
    setActiveConversationId(null);
    setMessages([]);
  }, []);

  const stopGeneration = useCallback(() => {
    if (abortControllerRef.current) {
      abortControllerRef.current.abort();
      abortControllerRef.current = null;
    }
    setIsStreaming(false);
    setStreamingMessageId(null);
  }, []);

  const sendMessage = useCallback(
    async (overridePrompt?: string) => {
      const text = (overridePrompt ?? inputText).trim();
      if (!text || isStreaming) return;

      if (!overridePrompt) {
        setInputText('');
      }
      setIsSettingsOpen(false);

      const tempUserId = `temp-user-${Date.now()}`;
      const tempAssistantId = `temp-ai-${Date.now()}`;
      const nowIso = new Date().toISOString();

      const optimisticUser: ChatMessage = {
        id: tempUserId,
        conversationId: activeConversationId ?? 'pending',
        role: 'user',
        content: text,
        createdAt: nowIso,
      };
      const optimisticAssistant: ChatMessage = {
        id: tempAssistantId,
        conversationId: activeConversationId ?? 'pending',
        role: 'assistant',
        content: '',
        model: settings.selectedModel || null,
        createdAt: nowIso,
      };

      setMessages((prev) => [...prev, optimisticUser, optimisticAssistant]);
      setIsStreaming(true);
      setStreamingMessageId(tempAssistantId);

      const controller = new AbortController();
      abortControllerRef.current = controller;

      let resolvedAssistantId = tempAssistantId;
      let resolvedConversationId = activeConversationId;

      try {
        await apiService.streamChat(
          {
            conversationId: activeConversationId ?? undefined,
            message: text,
            model: settings.selectedModel || undefined,
            systemInstruction: settings.systemInstruction,
            temperature: settings.temperature,
            maxOutputTokens: settings.maxOutputTokens,
          },
          {
            onMeta(meta) {
              resolvedConversationId = meta.conversationId;
              resolvedAssistantId = meta.assistantMessageId;
              setActiveConversationId(meta.conversationId);
              setStreamingMessageId(meta.assistantMessageId);
              setMessages((prev) =>
                prev.map((m) => {
                  if (m.id === tempUserId) {
                    return { ...m, id: meta.userMessageId, conversationId: meta.conversationId };
                  }
                  if (m.id === tempAssistantId) {
                    return {
                      ...m,
                      id: meta.assistantMessageId,
                      conversationId: meta.conversationId,
                      model: meta.model,
                    };
                  }
                  return m;
                }),
              );
            },
            onChunk(chunkText) {
              setMessages((prev) =>
                prev.map((m) =>
                  m.id === resolvedAssistantId ? { ...m, content: m.content + chunkText } : m,
                ),
              );
            },
            onTitle() {
              void loadConversations(searchQuery);
            },
            onDone(done) {
              setMessages((prev) =>
                prev.map((m) =>
                  m.id === resolvedAssistantId
                    ? { ...m, id: done.messageId, content: done.content, model: done.model }
                    : m,
                ),
              );
            },
            onError(errorMsg) {
              setMessages((prev) =>
                prev.map((m) =>
                  m.id === resolvedAssistantId ? { ...m, error: errorMsg } : m,
                ),
              );
            },
          },
          controller.signal,
        );
      } catch (err) {
        if ((err as Error).name === 'AbortError') {
          setMessages((prev) =>
            prev.map((m) =>
              m.id === resolvedAssistantId && !m.content.trim()
                ? { ...m, error: 'Đã dừng tạo câu trả lời.' }
                : m,
            ),
          );
        } else {
          const message =
            err instanceof Error ? err.message : 'Lỗi kết nối khi gửi tin nhắn.';
          setMessages((prev) =>
            prev.map((m) => (m.id === resolvedAssistantId ? { ...m, error: message } : m)),
          );
        }
      } finally {
        abortControllerRef.current = null;
        setIsStreaming(false);
        setStreamingMessageId(null);
        if (resolvedConversationId) {
          void loadConversations(searchQuery);
        }
        void apiService.getStatus().then(setAiStatus).catch(() => undefined);
      }
    },
    [
      inputText,
      isStreaming,
      activeConversationId,
      settings,
      loadConversations,
      searchQuery,
    ],
  );

  const regenerateMessage = useCallback(
    async (assistantMessageId: string) => {
      if (!activeConversationId || isStreaming) return;

      setIsStreaming(true);
      setStreamingMessageId(assistantMessageId);
      setMessages((prev) =>
        prev.map((m) =>
          m.id === assistantMessageId
            ? { ...m, content: '', error: null, model: settings.selectedModel || m.model }
            : m,
        ),
      );

      const controller = new AbortController();
      abortControllerRef.current = controller;
      let activeId = assistantMessageId;

      try {
        await apiService.regenerateStream(
          {
            conversationId: activeConversationId,
            assistantMessageId,
            model: settings.selectedModel || undefined,
            systemInstruction: settings.systemInstruction,
            temperature: settings.temperature,
            maxOutputTokens: settings.maxOutputTokens,
          },
          {
            onMeta(meta) {
              activeId = meta.assistantMessageId;
              setStreamingMessageId(meta.assistantMessageId);
              setMessages((prev) =>
                prev.map((m) =>
                  m.id === assistantMessageId
                    ? { ...m, id: meta.assistantMessageId, model: meta.model }
                    : m,
                ),
              );
            },
            onChunk(chunkText) {
              setMessages((prev) =>
                prev.map((m) =>
                  m.id === activeId ? { ...m, content: m.content + chunkText } : m,
                ),
              );
            },
            onDone(done) {
              setMessages((prev) =>
                prev.map((m) =>
                  m.id === activeId
                    ? { ...m, id: done.messageId, content: done.content, model: done.model }
                    : m,
                ),
              );
            },
            onError(errorMsg) {
              setMessages((prev) =>
                prev.map((m) => (m.id === activeId ? { ...m, error: errorMsg } : m)),
              );
            },
          },
          controller.signal,
        );
      } catch (err) {
        if ((err as Error).name === 'AbortError') {
          setMessages((prev) =>
            prev.map((m) =>
              m.id === activeId && !m.content.trim()
                ? { ...m, error: 'Đã dừng tạo câu trả lời.' }
                : m,
            ),
          );
        } else {
          const message = err instanceof Error ? err.message : 'Lỗi khi tạo lại câu trả lời.';
          setMessages((prev) =>
            prev.map((m) => (m.id === activeId ? { ...m, error: message } : m)),
          );
        }
      } finally {
        abortControllerRef.current = null;
        setIsStreaming(false);
        setStreamingMessageId(null);
        void loadConversations(searchQuery);
        void apiService.getStatus().then(setAiStatus).catch(() => undefined);
      }
    },
    [activeConversationId, isStreaming, settings, loadConversations, searchQuery],
  );

  const renameConversation = useCallback(
    async (id: string, title: string) => {
      const updated = await apiService.renameConversation(id, title);
      setConversations((prev) =>
        toArray<Conversation>(prev).map((c) => (c.id === id ? updated : c)),
      );
    },
    [],
  );

  const deleteConversation = useCallback(
    async (id: string) => {
      await apiService.deleteConversation(id);
      setConversations((prev) => toArray<Conversation>(prev).filter((c) => c.id !== id));
      if (activeConversationId === id) {
        setActiveConversationId(null);
        setMessages([]);
      }
    },
    [activeConversationId],
  );

  const clearAllHistory = useCallback(async () => {
    await apiService.clearAllConversations();
    setConversations([]);
    setActiveConversationId(null);
    setMessages([]);
  }, []);

  const rateMessage = useCallback(async (messageId: string, rating: MessageRating) => {
    setMessages((prev) => prev.map((m) => (m.id === messageId ? { ...m, rating } : m)));
    try {
      await apiService.rateMessage(messageId, rating);
    } catch {
      // Giữ UI ổn định nếu lưu đánh giá lỗi tạm thời
    }
  }, []);

  const saveSettings = useCallback(async (patch: Partial<AppSettings>) => {
    setSettings((prev) => ({ ...prev, ...patch }));
    try {
      const updated = await apiService.updateSettings(patch);
      setSettings((prev) => normalizeSettings(updated, prev));
    } catch {
      // Vẫn giữ thay đổi cục bộ nếu backend tạm thời chưa lưu được
    }
  }, []);

  return {
    conversations,
    activeConversationId,
    messages,
    searchQuery,
    setSearchQuery,
    inputText,
    setInputText,
    isStreaming,
    streamingMessageId,
    settings,
    models,
    aiStatus,
    isRefreshingModels,
    isSettingsOpen,
    setIsSettingsOpen,
    refreshModelsAndStatus,
    selectConversation,
    startNewChat,
    sendMessage,
    stopGeneration,
    regenerateMessage,
    renameConversation,
    deleteConversation,
    clearAllHistory,
    rateMessage,
    saveSettings,
  };
}
