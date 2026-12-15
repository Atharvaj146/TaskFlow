import { logger } from '../lib/logger';
import { getRedis } from '../lib/redis';
import { purgeDemoAccounts } from '../services/demo.service';
import { purgeStaleTokens } from '../services/token.service';

const HOUR = 60 * 60 * 1000;

/**
 * Hourly housekeeping. With several API instances, a short Redis lock makes
 * sure only one of them runs the sweep each hour.
 */
async function runOnce() {
  const redis = getRedis();
  if (redis) {
    const acquired = await redis.set('lock:cleanup', '1', 'PX', HOUR - 60_000, 'NX').catch(() => null);
    if (acquired !== 'OK') return;
  }
  try {
    const [tokens, demos] = await Promise.all([purgeStaleTokens(), purgeDemoAccounts(24)]);
    if (tokens || demos) logger.info({ tokens, demos }, 'cleanup completed');
  } catch (err) {
    logger.error({ err }, 'cleanup failed');
  }
}

export function startCleanupJobs(): () => void {
  const first = setTimeout(runOnce, 30_000);
  const timer = setInterval(runOnce, HOUR);
  first.unref();
  timer.unref();
  return () => {
    clearTimeout(first);
    clearInterval(timer);
  };
}
