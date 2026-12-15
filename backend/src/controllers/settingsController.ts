import type { Request, Response } from 'express';
import { z } from 'zod';
import { settingsRepository } from '../database/repositories.js';

const updateSettingsSchema = z.object({
  selectedModel: z.string().max(120).optional(),
  systemInstruction: z.string().max(8000).optional(),
  temperature: z.number().min(0).max(2).optional(),
  maxOutputTokens: z.number().int().min(64).max(65536).optional(),
  theme: z.enum(['light', 'dark']).optional(),
});

export function getSettings(_req: Request, res: Response): void {
  res.json(settingsRepository.get());
}

export function updateSettings(req: Request, res: Response): void {
  const parsed = updateSettingsSchema.safeParse(req.body);
  if (!parsed.success) {
    res.status(400).json({
      error: 'Dữ liệu cài đặt không hợp lệ.',
      details: parsed.error.flatten().fieldErrors,
    });
    return;
  }

  const updated = settingsRepository.update(parsed.data);
  res.json(updated);
}
