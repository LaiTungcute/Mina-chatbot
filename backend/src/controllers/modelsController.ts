import type { Request, Response } from 'express';
import { aiService } from '../services/aiService.js';

export async function listModels(req: Request, res: Response): Promise<void> {
  const refresh = req.query.refresh === 'true';
  try {
    const [models, status] = await Promise.all([
      aiService.listModels(refresh).catch(() => []),
      aiService.checkStatus(),
    ]);
    res.json({ models, status });
  } catch (err) {
    const mapped = aiService.mapError(err);
    res.status(mapped.statusCode).json({ error: mapped.message });
  }
}
