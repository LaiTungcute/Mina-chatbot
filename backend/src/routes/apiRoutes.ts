import { Router } from 'express';
import { regenerateChat, streamChat } from '../controllers/chatController.js';
import {
  clearAllConversations,
  createConversation,
  deleteConversation,
  getConversation,
  listConversations,
  rateMessage,
  renameConversation,
} from '../controllers/conversationsController.js';
import { getAiHealth, getHealth } from '../controllers/healthController.js';
import { listModels } from '../controllers/modelsController.js';
import { getSettings, updateSettings } from '../controllers/settingsController.js';
import { chatRateLimiter } from '../middleware/security.js';

export const apiRouter = Router();

// Kiểm tra sức khỏe hệ thống & kết nối AI
apiRouter.get('/health', getHealth);
apiRouter.get('/health/ai', getAiHealth);

// Danh sách model khả dụng thực tế từ Gemini API
apiRouter.get('/models', listModels);

// Cài đặt ứng dụng
apiRouter.get('/settings', getSettings);
apiRouter.put('/settings', updateSettings);

// Quản lý cuộc trò chuyện và đánh giá tin nhắn
apiRouter.get('/conversations', listConversations);
apiRouter.post('/conversations', createConversation);
apiRouter.delete('/conversations', clearAllConversations);
apiRouter.get('/conversations/:id', getConversation);
apiRouter.patch('/conversations/:id', renameConversation);
apiRouter.delete('/conversations/:id', deleteConversation);
apiRouter.patch('/messages/:id/rating', rateMessage);

// Trò chuyện AI với SSE Streaming (áp dụng Rate Limiter)
apiRouter.post('/chat/stream', chatRateLimiter, streamChat);
apiRouter.post('/chat/regenerate', chatRateLimiter, regenerateChat);
