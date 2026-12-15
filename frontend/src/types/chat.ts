export type MessageRole = 'user' | 'assistant';

export type MessageRating = 'up' | 'down' | null;

export type ThemeMode = 'light' | 'dark';

export interface ChatMessage {
  id: string;
  conversationId: string;
  role: MessageRole;
  content: string;
  model?: string | null;
  rating?: MessageRating;
  error?: string | null;
  createdAt: string;
}

export interface Conversation {
  id: string;
  title: string;
  model: string | null;
  systemInstruction: string | null;
  createdAt: string;
  updatedAt: string;
  messageCount?: number;
}

export interface ConversationDetail extends Conversation {
  messages: ChatMessage[];
}

export interface GeminiModelInfo {
  id: string;
  name: string;
  displayName: string;
  description: string;
  inputTokenLimit: number | null;
  outputTokenLimit: number | null;
  supportsTemperature: boolean;
  supportsMaxOutputTokens: boolean;
  maxTemperature: number;
  freeTierFriendly: boolean;
  freeTierNote: string;
}

export interface ApiConnectionStatus {
  connected: boolean;
  provider: string;
  keyConfigured: boolean;
  message: string;
  dailyRequestsUsed: number;
  dailyRequestCap: number;
}

export interface AppSettings {
  selectedModel: string;
  systemInstruction: string;
  temperature: number;
  maxOutputTokens: number;
  theme: ThemeMode;
}

export interface StreamCallbacks {
  onMeta?: (payload: { conversationId: string; userMessageId: string; assistantMessageId: string; model: string }) => void;
  onChunk?: (text: string) => void;
  onTitle?: (title: string) => void;
  onDone?: (payload: { messageId: string; content: string; model: string }) => void;
  onError?: (errorMessage: string, code?: string) => void;
}
