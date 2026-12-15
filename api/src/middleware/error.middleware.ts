import { Request, Response, NextFunction } from 'express';
import { Prisma } from '@prisma/client';
import { env } from '../config/env';
import { AppError } from '../lib/errors';
import { logger } from '../lib/logger';

export function notFoundHandler(_req: Request, res: Response) {
  res.status(404).json({ error: 'Route not found' });
}

/** Single place that converts thrown errors into JSON responses. */
export function errorHandler(err: unknown, req: Request, res: Response, _next: NextFunction) {
  if (err instanceof AppError) {
    return res.status(err.status).json({ error: err.message, ...(err.details !== undefined ? { details: err.details } : {}) });
  }

  const bodyErr = err as { type?: string; status?: number };
  if (bodyErr?.type === 'entity.parse.failed') {
    return res.status(400).json({ error: 'Malformed JSON body' });
  }
  if (bodyErr?.type === 'entity.too.large') {
    return res.status(413).json({ error: 'Request body too large' });
  }

  if (err instanceof Prisma.PrismaClientKnownRequestError) {
    if (err.code === 'P2025') return res.status(404).json({ error: 'Not found' });
    if (err.code === 'P2002') return res.status(409).json({ error: 'A record with these values already exists' });
  }

  (req.log ?? logger).error({ err }, 'unhandled error');
  const message = err instanceof Error ? err.message : 'Unknown error';
  return res.status(500).json({ error: env.isProd ? 'Internal server error' : message });
}
