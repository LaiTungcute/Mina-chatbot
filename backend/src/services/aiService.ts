import { env } from '../config/env.js';
import { usageRepository } from '../database/repositories.js';
import { GeminiProvider, mapGeminiError } from '../providers/geminiProvider.js';
import type { AIProvider, GenerateChatParams } from '../types/ai.js';

class AIService {
  private provider: AIProvider;

  constructor(provider: AIProvider) {
    this.provider = provider;
  }

  isConfigured(): boolean {
    return this.provider.isConfigured();
  }

  listModels(forceRefresh = false) {
    return this.provider.listModels(forceRefresh);
  }

  checkStatus() {
    return this.provider.checkStatus();
  }

  /**
   * Đảm bảo chọn được model hợp lệ từ danh sách thực tế đang khả dụng,
   * ưu tiên model Free Tier nếu người dùng chưa chọn.
   */
  async resolveModel(requestedModel?: string): Promise<string> {
    const models = await this.provider.listModels(false);
    if (models.length === 0) {
      throw new Error(
        'Không tìm thấy model Gemini khả dụng. Vui lòng kiểm tra GEMINI_API_KEY trong backend/.env.',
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
  assertDailyCapNotExceeded(): void {
    const used = usageRepository.getDailyCount();
    if (used >= env.dailyAiRequestCap) {
      const err = new Error(
        `Đã đạt giới hạn an toàn ${env.dailyAiRequestCap} lượt gọi AI/ngày để bảo vệ hạn mức Free Tier. Bạn có thể điều chỉnh DAILY_AI_REQUEST_CAP trong backend/.env nếu cần.`,
      );
      err.name = 'DailyCapError';
      throw err;
    }
  }

  async streamChat(
    params: GenerateChatParams,
    onChunk: (text: string) => void,
  ): Promise<string> {
    this.assertDailyCapNotExceeded();
    usageRepository.incrementDailyCount();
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
          'Chưa cấu hình GEMINI_API_KEY trong file backend/.env. Vui lòng thiết lập API Key miễn phí để bắt đầu trò chuyện.',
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

export const aiService = new AIService(new GeminiProvider());
