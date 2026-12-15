import type { Request, Response } from 'express';
import { z } from 'zod';
import {
  conversationRepository,
  messageRepository,
  settingsRepository,
} from '../database/repositories.js';
import { aiService } from '../services/aiService.js';
import type { ChatTurn } from '../types/ai.js';

const chatStreamSchema = z.object({
  conversationId: z.string().uuid().optional(),
  message: z.string().trim().min(1, 'Tin nhắn không được để trống').max(32000),
  model: z.string().max(120).optional(),
  systemInstruction: z.string().max(8000).optional(),
  temperature: z.number().min(0).max(2).optional(),
  maxOutputTokens: z.number().int().min(64).max(65536).optional(),
});

const regenerateSchema = z.object({
  conversationId: z.string().uuid(),
  assistantMessageId: z.string().uuid().optional(),
  model: z.string().max(120).optional(),
  systemInstruction: z.string().max(8000).optional(),
  temperature: z.number().min(0).max(2).optional(),
  maxOutputTokens: z.number().int().min(64).max(65536).optional(),
});

function initSse(res: Response): void {
  res.setHeader('Content-Type', 'text/event-stream; charset=utf-8');
  res.setHeader('Cache-Control', 'no-cache, no-transform');
  res.setHeader('Connection', 'keep-alive');
  res.setHeader('X-Accel-Buffering', 'no');
  res.flushHeaders?.();
}

function sendSseEvent(res: Response, event: string, data: unknown): void {
  if (res.writableEnded) return;
  res.write(`event: ${event}\n`);
  res.write(`data: ${JSON.stringify(data)}\n\n`);
}

export async function streamChat(req: Request, res: Response): Promise<void> {
  const parsed = chatStreamSchema.safeParse(req.body);
  if (!parsed.success) {
    res.status(400).json({
      error: 'Yêu cầu trò chuyện không hợp lệ.',
      details: parsed.error.flatten().fieldErrors,
    });
    return;
  }

  if (!aiService.isConfigured()) {
    res.status(503).json({
      error:
        'Chưa cấu hình GEMINI_API_KEY trong file backend/.env. Vui lòng thiết lập API Key miễn phí từ Google AI Studio trước khi trò chuyện.',
    });
    return;
  }

  try {
    aiService.assertDailyCapNotExceeded();
  } catch (capErr) {
    const mapped = aiService.mapError(capErr);
    res.status(mapped.statusCode).json({ error: mapped.message });
    return;
  }

  const savedSettings = settingsRepository.get();
  let resolvedModel: string;
  try {
    resolvedModel = await aiService.resolveModel(
      parsed.data.model || savedSettings.selectedModel || undefined,
    );
  } catch (err) {
    const mapped = aiService.mapError(err);
    res.status(mapped.statusCode).json({ error: mapped.message });
    return;
  }

  let conversation = parsed.data.conversationId
    ? conversationRepository.findById(parsed.data.conversationId)
    : null;

  const isNewConversation = !conversation;
  if (!conversation) {
    conversation = conversationRepository.create({
      title: 'Cuộc trò chuyện mới',
      model: resolvedModel,
      systemInstruction:
        parsed.data.systemInstruction ?? savedSettings.systemInstruction,
    });
  }

  const existingMessages = messageRepository.listByConversation(conversation.id);
  const isFirstTurn = existingMessages.length === 0;

  const userMsg = messageRepository.create({
    conversationId: conversation.id,
    role: 'user',
    content: parsed.data.message,
  });

  const assistantMsg = messageRepository.create({
    conversationId: conversation.id,
    role: 'assistant',
    content: '',
    model: resolvedModel,
  });

  conversationRepository.touch(conversation.id, resolvedModel);

  const history: ChatTurn[] = [
    ...existingMessages
      .filter((m) => !m.error && m.content.trim().length > 0)
      .map((m) => ({ role: m.role, content: m.content })),
    { role: 'user', content: parsed.data.message },
  ];

  initSse(res);
  sendSseEvent(res, 'meta', {
    conversationId: conversation.id,
    userMessageId: userMsg.id,
    assistantMessageId: assistantMsg.id,
    model: resolvedModel,
  });

  const abortController = new AbortController();
  let clientClosed = false;
  req.on('close', () => {
    clientClosed = true;
    abortController.abort();
  });

  let accumulated = '';
  try {
    accumulated = await aiService.streamChat(
      {
        model: resolvedModel,
        history,
        systemInstruction:
          parsed.data.systemInstruction ?? savedSettings.systemInstruction,
        temperature: parsed.data.temperature ?? savedSettings.temperature,
        maxOutputTokens:
          parsed.data.maxOutputTokens ?? savedSettings.maxOutputTokens,
        abortSignal: abortController.signal,
      },
      (chunkText) => {
        accumulated += chunkText;
        sendSseEvent(res, 'chunk', { text: chunkText });
      },
    );

    messageRepository.updateContent(assistantMsg.id, {
      content: accumulated,
      model: resolvedModel,
      error: null,
    });
    conversationRepository.touch(conversation.id, resolvedModel);

    if (!clientClosed) {
      sendSseEvent(res, 'done', {
        messageId: assistantMsg.id,
        content: accumulated,
        model: resolvedModel,
      });

      if (isNewConversation || isFirstTurn) {
        const autoTitle = await aiService.generateTitle(
          resolvedModel,
          parsed.data.message,
        );
        conversationRepository.rename(conversation.id, autoTitle);
        sendSseEvent(res, 'title', { title: autoTitle });
      }
    }
  } catch (err) {
    if (abortController.signal.aborted || clientClosed) {
      messageRepository.updateContent(assistantMsg.id, {
        content: accumulated,
        model: resolvedModel,
        error: accumulated ? null : 'Đã dừng tạo câu trả lời.',
      });
    } else {
      const mapped = aiService.mapError(err);
      messageRepository.updateContent(assistantMsg.id, {
        content: accumulated,
        model: resolvedModel,
        error: mapped.message,
      });
      sendSseEvent(res, 'error', {
        code: mapped.code,
        error: mapped.message,
      });
    }
  } finally {
    if (!res.writableEnded) {
      res.end();
    }
  }
}

export async function regenerateChat(req: Request, res: Response): Promise<void> {
  const parsed = regenerateSchema.safeParse(req.body);
  if (!parsed.success) {
    res.status(400).json({ error: 'Yêu cầu tạo lại câu trả lời không hợp lệ.' });
    return;
  }

  if (!aiService.isConfigured()) {
    res.status(503).json({
      error:
        'Chưa cấu hình GEMINI_API_KEY trong file backend/.env. Vui lòng thiết lập API Key trước khi tiếp tục.',
    });
    return;
  }

  const conv = conversationRepository.findById(parsed.data.conversationId);
  if (!conv) {
    res.status(404).json({ error: 'Không tìm thấy cuộc trò chuyện.' });
    return;
  }

  const allMessages = messageRepository.listByConversation(conv.id);
  const targetAssistant = parsed.data.assistantMessageId
    ? allMessages.find(
        (m) => m.id === parsed.data.assistantMessageId && m.role === 'assistant',
      )
    : [...allMessages].reverse().find((m) => m.role === 'assistant');

  if (!targetAssistant) {
    res.status(404).json({ error: 'Không tìm thấy tin nhắn cần tạo lại.' });
    return;
  }

  const targetIndex = allMessages.findIndex((m) => m.id === targetAssistant.id);
  const priorMessages = allMessages.slice(0, targetIndex);
  const history: ChatTurn[] = priorMessages
    .filter((m) => !m.error && m.content.trim().length > 0)
    .map((m) => ({ role: m.role, content: m.content }));

  if (history.length === 0) {
    res.status(400).json({ error: 'Không có ngữ cảnh tin nhắn người dùng để tạo lại.' });
    return;
  }

  try {
    aiService.assertDailyCapNotExceeded();
  } catch (capErr) {
    const mapped = aiService.mapError(capErr);
    res.status(mapped.statusCode).json({ error: mapped.message });
    return;
  }

  const savedSettings = settingsRepository.get();
  let resolvedModel: string;
  try {
    resolvedModel = await aiService.resolveModel(
      parsed.data.model || savedSettings.selectedModel || undefined,
    );
  } catch (err) {
    const mapped = aiService.mapError(err);
    res.status(mapped.statusCode).json({ error: mapped.message });
    return;
  }

  messageRepository.updateContent(targetAssistant.id, {
    content: '',
    model: resolvedModel,
    error: null,
  });

  initSse(res);
  sendSseEvent(res, 'meta', {
    conversationId: conv.id,
    assistantMessageId: targetAssistant.id,
    model: resolvedModel,
  });

  const abortController = new AbortController();
  let clientClosed = false;
  req.on('close', () => {
    clientClosed = true;
    abortController.abort();
  });

  let accumulated = '';
  try {
    accumulated = await aiService.streamChat(
      {
        model: resolvedModel,
        history,
        systemInstruction:
          parsed.data.systemInstruction ?? savedSettings.systemInstruction,
        temperature: parsed.data.temperature ?? savedSettings.temperature,
        maxOutputTokens:
          parsed.data.maxOutputTokens ?? savedSettings.maxOutputTokens,
        abortSignal: abortController.signal,
      },
      (chunkText) => {
        accumulated += chunkText;
        sendSseEvent(res, 'chunk', { text: chunkText });
      },
    );

    messageRepository.updateContent(targetAssistant.id, {
      content: accumulated,
      model: resolvedModel,
      error: null,
    });
    conversationRepository.touch(conv.id, resolvedModel);

    if (!clientClosed) {
      sendSseEvent(res, 'done', {
        messageId: targetAssistant.id,
        content: accumulated,
        model: resolvedModel,
      });
    }
  } catch (err) {
    if (abortController.signal.aborted || clientClosed) {
      messageRepository.updateContent(targetAssistant.id, {
        content: accumulated,
        model: resolvedModel,
        error: accumulated ? null : 'Đã dừng tạo câu trả lời.',
      });
    } else {
      const mapped = aiService.mapError(err);
      messageRepository.updateContent(targetAssistant.id, {
        content: accumulated,
        model: resolvedModel,
        error: mapped.message,
      });
      sendSseEvent(res, 'error', {
        code: mapped.code,
        error: mapped.message,
      });
    }
  } finally {
    if (!res.writableEnded) {
      res.end();
    }
  }
}
