import http from 'http';
import { env } from './config/env';
import app from './app';
import { logger } from './lib/logger';
import { prisma } from './lib/prisma';
import { closeRedis } from './lib/redis';
import { closeSocketServer, initSocketServer } from './socket/io';
import { startCleanupJobs } from './jobs/cleanup';

async function bootstrap() {
  const server = http.createServer(app);
  await initSocketServer(server);
  const stopJobs = startCleanupJobs();

  server.listen(env.PORT, () => {
    logger.info(`API listening on :${env.PORT} (${env.NODE_ENV})`);
  });

  let shuttingDown = false;
  const shutdown = async (signal: string) => {
    if (shuttingDown) return;
    shuttingDown = true;
    logger.info({ signal }, 'shutting down gracefully');
    stopJobs();
    // Stop accepting connections, let in-flight requests finish, then release resources.
    const forceExit = setTimeout(() => process.exit(1), 10_000);
    forceExit.unref();
    await closeSocketServer();
    server.close(async () => {
      await Promise.allSettled([prisma.$disconnect(), closeRedis()]);
      process.exit(0);
    });
  };

  process.once('SIGTERM', () => void shutdown('SIGTERM'));
  process.once('SIGINT', () => void shutdown('SIGINT'));
}

bootstrap().catch((err) => {
  logger.fatal({ err }, 'failed to start API server');
  process.exit(1);
});
