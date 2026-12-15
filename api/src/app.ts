import crypto from 'crypto';
import express from 'express';
import cors from 'cors';
import helmet from 'helmet';
import cookieParser from 'cookie-parser';
import { pinoHttp } from 'pino-http';
import { env } from './config/env';
import { logger } from './lib/logger';
import { prisma } from './lib/prisma';
import { getRedis } from './lib/redis';
import { errorHandler, notFoundHandler } from './middleware/error.middleware';
import { apiLimiter } from './middleware/rateLimit';
import authRoutes from './routes/auth.routes';
import workspaceRoutes from './routes/workspace.routes';
import activityRoutes from './routes/activity.routes';
import inviteRoutes from './routes/invite.routes';
import notificationRoutes from './routes/notification.routes';
import publicRoutes from './routes/public.routes';
import webhookRoutes from './routes/webhook.routes';

const app: express.Express = express();

// Render (and the Vercel rewrite in front of it) are proxies; trust exactly that
// many hops so req.ip is the real client IP for rate limiting.
app.set('trust proxy', env.TRUST_PROXY);
app.disable('x-powered-by');

app.use(helmet());
app.use(cors({ origin: env.allowedOrigins, credentials: true }));
app.use(
  pinoHttp({
    logger,
    genReqId: (req, res) => {
      const incoming = req.headers['x-request-id'];
      const reqId = typeof incoming === 'string' && incoming.length <= 64 ? incoming : crypto.randomUUID();
      res.setHeader('x-request-id', reqId);
      return reqId;
    },
    autoLogging: { ignore: (req) => req.url === '/health' },
    serializers: {
      req: (req) => ({ id: req.id, method: req.method, url: req.url }),
      res: (res) => ({ statusCode: res.statusCode }),
    },
    customLogLevel: (_req, res, err) => (err || res.statusCode >= 500 ? 'error' : res.statusCode >= 400 ? 'warn' : 'info'),
  })
);

// ─── Health ──────────────────────────────────────────────────────────────────

/** Liveness: the process is up. */
app.get('/health', (_req, res) => {
  res.json({ status: 'ok', timestamp: new Date().toISOString(), environment: env.NODE_ENV });
});

/** Readiness: dependencies are reachable. Used by the platform before routing traffic. */
app.get('/ready', async (_req, res) => {
  const checks: Record<string, 'ok' | 'error' | 'disabled'> = { database: 'ok', redis: 'disabled' };
  try {
    await prisma.$queryRaw`SELECT 1`;
  } catch {
    checks['database'] = 'error';
  }
  const redis = getRedis();
  if (redis) {
    try {
      await redis.ping();
      checks['redis'] = 'ok';
    } catch {
      checks['redis'] = 'error';
    }
  }
  const ok = !Object.values(checks).includes('error');
  res.status(ok ? 200 : 503).json({ status: ok ? 'ready' : 'degraded', checks });
});

// Webhooks need the raw body for signature checks → mount before the JSON parser.
app.use('/webhooks', webhookRoutes);

app.use(cookieParser());
app.use(express.json({ limit: '100kb' }));

app.use('/public', publicRoutes);
app.use('/auth', authRoutes);
app.use(apiLimiter);
app.use('/workspaces', workspaceRoutes);
app.use('/tasks', activityRoutes);
app.use('/invites', inviteRoutes);
app.use('/notifications', notificationRoutes);

app.use(notFoundHandler);
app.use(errorHandler);

export default app;
