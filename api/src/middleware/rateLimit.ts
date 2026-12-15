import { Request } from 'express';
import { rateLimit, ipKeyGenerator } from 'express-rate-limit';
import { RedisStore, type RedisReply } from 'rate-limit-redis';
import { env } from '../config/env';
import { getRedis } from '../lib/redis';

interface LimiterOptions {
  windowMs: number;
  limit: number;
  message?: string;
  /** Extra key material (e.g. the email being attacked) appended to the client IP. */
  keySuffix?: (req: Request) => string | undefined;
  /** Only count failed requests (e.g. wrong passwords), never successful logins. */
  skipSuccessfulRequests?: boolean;
}

/**
 * Sliding-window rate limiter. Counters live in Redis when available so limits
 * hold across every API instance; otherwise they fall back to process memory.
 */
export function createLimiter(name: string, opts: LimiterOptions) {
  const redis = getRedis();
  return rateLimit({
    windowMs: opts.windowMs,
    limit: opts.limit,
    standardHeaders: 'draft-8',
    legacyHeaders: false,
    skipSuccessfulRequests: opts.skipSuccessfulRequests ?? false,
    skip: () => env.isTest && process.env['RATE_LIMIT_IN_TESTS'] !== 'true',
    keyGenerator: (req) => {
      const ip = ipKeyGenerator(req.ip ?? 'unknown');
      const suffix = opts.keySuffix?.(req);
      return suffix ? `${ip}:${suffix}` : ip;
    },
    store: redis
      ? new RedisStore({
          prefix: `rl:${name}:`,
          sendCommand: (command: string, ...args: string[]) => redis.call(command, ...args) as Promise<RedisReply>,
        })
      : undefined,
    handler: (_req, res) => {
      res.status(429).json({ error: opts.message ?? 'Too many requests. Please slow down and try again shortly.' });
    },
  });
}

const minutes = (n: number) => n * 60 * 1000;

export const authLimiter = createLimiter('auth', {
  windowMs: minutes(15),
  limit: 10,
  message: 'Too many sign-in attempts. Try again in 15 minutes.',
  skipSuccessfulRequests: true,
  keySuffix: (req) => (typeof req.body?.email === 'string' ? req.body.email.toLowerCase() : undefined),
});

export const refreshLimiter = createLimiter('refresh', { windowMs: minutes(1), limit: 30 });
export const demoLimiter = createLimiter('demo', {
  windowMs: minutes(60),
  // Per IP: campus and office networks share one address.
  limit: 20,
  message: 'Demo limit reached for now. Try again later or create an account.',
});
export const apiLimiter = createLimiter('api', { windowMs: minutes(1), limit: 300 });
export const feedbackLimiter = createLimiter('feedback', {
  windowMs: minutes(60),
  limit: 5,
  message: 'Thanks! You have sent a lot of feedback recently — please try again later.',
});
export const voteLimiter = createLimiter('vote', { windowMs: minutes(1), limit: 30 });
