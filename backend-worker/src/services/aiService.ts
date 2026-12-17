import type { Repositories } from '../database/repositories';
import { GeminiProvider, mapGeminiError } from '../providers/geminiProvider';
import type { AIProvider, GenerateChatParams } from '../types/ai';
import type { WorkerConfig } from '../types/env';

/**
 * Tầng nghiệp vụ AI dùng chung cho mọi AIProvider (mặc định Gemini, có thể mở rộng OpenAI/khác).
 */
export class AIService {
  private readonly provider: AIProvider;
  private readonly repositories: Repositories;
  private readonly dailyAiRequestCap: number;

  constructor(
    provider: AIProvider,
    repositories: Repositories,
    dailyAiRequestCap: number,
  ) {
    this.provider = provider;
    this.repositories = repositories;
    this.dailyAiRequestCap = dailyAiRequestCap;
  }

  getProvider(): AIProvider {
    return this.provider;
  }

  isConfigured(): boolean {
    return this.provider.isConfigured();
  }

  listModels(forceRefresh = false) {
    return this.provider.listModels(forceRefresh);
  }

  async checkStatus() {
    const used = await this.repositories.usage.getDailyCount();
    return this.provider.checkStatus(used, this.dailyAiRequestCap);
  }

  /**
   * Đảm bảo chọn được model hợp lệ từ danh sách thực tế đang khả dụng,
   * ưu tiên model Free Tier nếu người dùng chưa chọn.
   */
  async resolveModel(requestedModel?: string): Promise<string> {
    const models = await this.provider.listModels(false);
    if (models.length === 0) {
      throw new Error(
        'Không tìm thấy model Gemini khả dụng. Vui lòng kiểm tra Cloudflare Worker Secret GEMINI_API_KEY.',
      );
    }

    if (requestedModel) {
      const matched = models.find((m) => m.id === requestedModel);
      if (matched) return matched.id;
    }

    const preferred = models.find((m) => m.freeTierFriendly) ?? models[0];
    return preferred.id;
  }

  /**
   * Kiểm tra hạn mức request hằng ngày ở mức ứng dụng để tránh dùng quá mức Free Tier.
   */
  async assertDailyCapNotExceeded(): Promise<void> {
    const used = await this.repositories.usage.getDailyCount();
    if (used >= this.dailyAiRequestCap) {
      const err = new Error(
        `Đã đạt giới hạn an toàn ${this.dailyAiRequestCap} lượt gọi AI/ngày để bảo vệ hạn mức Free Tier. Bạn có thể điều chỉnh DAILY_AI_REQUEST_CAP trong cấu hình Worker nếu cần.`,
      );
      err.name = 'DailyCapError';
      throw err;
    }
  }

  async streamChat(
    params: GenerateChatParams,
    onChunk: (text: string) => void | Promise<void>,
  ): Promise<string> {
    await this.assertDailyCapNotExceeded();
    await this.repositories.usage.incrementDailyCount();
    return this.provider.streamChat(params, onChunk);
  }

  generateTitle(model: string, firstUserMessage: string): Promise<string> {
    return this.provider.generateTitle(model, firstUserMessage);
  }

  mapError(err: unknown) {
    if (err instanceof Error && err.name === 'MissingApiKeyError') {
      return {
        code: 'MISSING_API_KEY' as const,
        message:
          'Chưa cấu hình GEMINI_API_KEY trên Cloudflare Worker Secret. Vui lòng thiết lập API Key miễn phí để bắt đầu trò chuyện.',
        statusCode: 503,
      };
    }
    if (err instanceof Error && err.name === 'DailyCapError') {
      return {
        code: 'DAILY_CAP_REACHED' as const,
        message: err.message,
        statusCode: 429,
      };
    }
    return mapGeminiError(err);
  }
}

export function createAIProvider(
  config: WorkerConfig,
  fetchImpl?: typeof fetch,
): AIProvider {
  // Điểm mở rộng: khi cần hỗ trợ thêm nhà cung cấp (OpenAI, Anthropic...), thêm case tại đây.
  switch (config.aiProvider) {
    case 'gemini':
    default:
      return new GeminiProvider({ apiKey: config.geminiApiKey, fetchImpl });
  }
}

export function createAIService(
  config: WorkerConfig,
  repositories: Repositories,
  providerOverride?: AIProvider,
): AIService {
  const provider = providerOverride ?? createAIProvider(config);
  return new AIService(provider, repositories, config.dailyAiRequestCap);
}
