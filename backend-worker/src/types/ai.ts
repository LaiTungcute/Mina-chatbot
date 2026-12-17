export type MessageRole = 'user' | 'assistant';

export type MessageRating = 'up' | 'down' | null;

export type ThemeMode = 'light' | 'dark';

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

export interface ChatTurn {
  role: MessageRole;
  content: string;
}

export interface GenerateChatParams {
  model: string;
  history: ChatTurn[];
  systemInstruction?: string;
  temperature?: number;
  maxOutputTokens?: number;
  abortSignal?: AbortSignal;
}

export interface AIErrorResult {
  code:
    | 'MISSING_API_KEY'
    | 'INVALID_API_KEY'
    | 'QUOTA_EXCEEDED'
    | 'MODEL_UNAVAILABLE'
    | 'SAFETY_BLOCKED'
    | 'DAILY_CAP_REACHED'
    | 'TIMEOUT'
    | 'ABORTED'
    | 'UNKNOWN_ERROR';
  message: string;
  statusCode: number;
}

/**
 * Giao diện trừu tượng hóa nhà cung cấp AI để dễ mở rộng hoặc thay thế Gemini sau này.
 */
export interface AIProvider {
  readonly providerName: string;
  isConfigured(): boolean;
  listModels(forceRefresh?: boolean): Promise<GeminiModelInfo[]>;
  checkStatus(dailyRequestsUsed: number, dailyRequestCap: number): Promise<ApiConnectionStatus>;
  streamChat(
    params: GenerateChatParams,
    onChunk: (text: string) => void | Promise<void>,
  ): Promise<string>;
  generateTitle(model: string, firstUserMessage: string): Promise<string>;
}
