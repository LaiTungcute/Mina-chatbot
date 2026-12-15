import type { Request, Response } from 'express';
import { z } from 'zod';
import {
  conversationRepository,
  messageRepository,
} from '../database/repositories.js';

const createConversationSchema = z.object({
  title: z.string().trim().min(1).max(120).optional(),
  model: z.string().max(120).optional(),
  systemInstruction: z.string().max(8000).optional(),
});

const renameConversationSchema = z.object({
  title: z.string().trim().min(1, 'Tiêu đề không được để trống').max(120),
});

const rateMessageSchema = z.object({
  rating: z.enum(['up', 'down']).nullable(),
});

export function listConversations(req: Request, res: Response): void {
  const q = typeof req.query.q === 'string' ? req.query.q : undefined;
  const list = conversationRepository.list(q);
  res.json(list);
}

export function getConversation(req: Request, res: Response): void {
  const id = String(req.params.id ?? '');
  const conv = conversationRepository.findById(id);
  if (!conv) {
    res.status(404).json({ error: 'Không tìm thấy cuộc trò chuyện.' });
    return;
  }
  const messages = messageRepository.listByConversation(conv.id);
  res.json({ ...conv, messages });
}

export function createConversation(req: Request, res: Response): void {
  const parsed = createConversationSchema.safeParse(req.body ?? {});
  if (!parsed.success) {
    res.status(400).json({ error: 'Dữ liệu tạo cuộc trò chuyện không hợp lệ.' });
    return;
  }
  const created = conversationRepository.create(parsed.data);
  res.status(201).json(created);
}

export function renameConversation(req: Request, res: Response): void {
  const id = String(req.params.id ?? '');
  const parsed = renameConversationSchema.safeParse(req.body);
  if (!parsed.success) {
    res.status(400).json({ error: 'Tiêu đề mới không hợp lệ (1–120 ký tự).' });
    return;
  }
  const updated = conversationRepository.rename(id, parsed.data.title);
  if (!updated) {
    res.status(404).json({ error: 'Không tìm thấy cuộc trò chuyện.' });
    return;
  }
  res.json(updated);
}

export function deleteConversation(req: Request, res: Response): void {
  const id = String(req.params.id ?? '');
  const deleted = conversationRepository.delete(id);
  if (!deleted) {
    res.status(404).json({ error: 'Không tìm thấy cuộc trò chuyện.' });
    return;
  }
  res.json({ deleted: true });
}

export function clearAllConversations(_req: Request, res: Response): void {
  const deletedCount = conversationRepository.clearAll();
  res.json({ deletedCount });
}

export function rateMessage(req: Request, res: Response): void {
  const id = String(req.params.id ?? '');
  const parsed = rateMessageSchema.safeParse(req.body);
  if (!parsed.success) {
    res.status(400).json({ error: 'Giá trị đánh giá không hợp lệ.' });
    return;
  }

  const updated = messageRepository.updateRating(id, parsed.data.rating);
  if (!updated) {
    res.status(404).json({ error: 'Không tìm thấy tin nhắn.' });
    return;
  }
  res.json({ id: updated.id, rating: updated.rating });
}
