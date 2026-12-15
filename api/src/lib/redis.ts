import Redis from 'ioredis';
import { env } from '../config/env';
import { logger } from './logger';

let client: Redis | null = null;

/**
 * Shared Redis connection (rate limiting, readiness checks, pub client).
 * Returns null when REDIS_URL is not configured — callers degrade to
 * single-node behaviour instead of crashing.
 */
export function getRedis(): Redis | null {
  if (!env.REDIS_URL) return null;
  if (!client) {
    client = new Redis(env.REDIS_URL, { maxRetriesPerRequest: 3, enableOfflineQueue: true });
    client.on('error', (err) => logger.error({ err: err.message }, 'redis error'));
  }
  return client;
}

export async function closeRedis(): Promise<void> {
  if (client) {
    await client.quit().catch(() => client?.disconnect());
    client = null;
  }
}
