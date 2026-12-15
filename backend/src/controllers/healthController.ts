import type { Request, Response } from 'express';
import { aiService } from '../services/aiService.js';

export function getHealth(_req: Request, res: Response): void {
  res.json({
    status: 'ok',
    service: 'MINA AI Backend',
    timestamp: new Date().toISOString(),
  });
}

export async function getAiHealth(_req: Request, res: Response): Promise<void> {
  const status = await aiService.checkStatus();
  res.json(status);
}
