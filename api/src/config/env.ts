import dotenv from 'dotenv';
import { z } from 'zod';

dotenv.config();

/**
 * Every setting the API reads lives here. The process refuses to boot when a
 * required value is missing or weak, so a misconfigured deploy fails loudly
 * instead of silently signing tokens with a guessable key.
 */
const envSchema = z.object({
  NODE_ENV: z.enum(['development', 'test', 'production']).default('development'),
  PORT: z.coerce.number().int().positive().default(4000),
  LOG_LEVEL: z.enum(['fatal', 'error', 'warn', 'info', 'debug', 'trace', 'silent']).optional(),

  DATABASE_URL: z.string().min(1, 'DATABASE_URL is required'),
  /** Optional: without it the API runs as a single node (no cross-instance fan-out, in-memory rate limits). */
  REDIS_URL: z.string().optional(),

  JWT_ACCESS_SECRET: z.string().min(32, 'JWT_ACCESS_SECRET must be at least 32 characters'),
  ACCESS_TOKEN_TTL: z.string().default('15m'),
  REFRESH_TOKEN_TTL_DAYS: z.coerce.number().int().min(1).max(90).default(7),
  /** Used to encrypt webhook secrets at rest and to salt anonymous hashes. */
  ENCRYPTION_KEY: z.string().min(32, 'ENCRYPTION_KEY must be at least 32 characters'),

  /** Comma-separated list of browser origins allowed to call the API directly. */
  ALLOWED_ORIGINS: z.string().default('http://localhost:3000'),
  /** Public URL of the web app (used for invite links and OAuth redirects). */
  WEB_URL: z.string().url().default('http://localhost:3000'),
  /** Public URL of this API (shown as the GitHub webhook target). */
  PUBLIC_API_URL: z.string().url().default('http://localhost:4000'),
  /** Number of proxy hops in front of the API (Render = 1, + Vercel rewrite = 2). */
  TRUST_PROXY: z.coerce.number().int().min(0).default(1),

  GITHUB_CLIENT_ID: z.string().optional(),
  GITHUB_CLIENT_SECRET: z.string().optional(),

  ENABLE_DEMO: z
    .enum(['true', 'false'])
    .default('true')
    .transform((v) => v === 'true'),
});

const parsed = envSchema.safeParse(process.env);

if (!parsed.success) {
  const issues = parsed.error.issues.map((i) => `  • ${i.path.join('.')}: ${i.message}`).join('\n');
  // eslint-disable-next-line no-console
  console.error(`\n❌ Invalid environment configuration:\n${issues}\n`);
  process.exit(1);
}

export const env = {
  ...parsed.data,
  allowedOrigins: parsed.data.ALLOWED_ORIGINS.split(',')
    .map((o) => o.trim())
    .filter(Boolean),
  isProd: parsed.data.NODE_ENV === 'production',
  isTest: parsed.data.NODE_ENV === 'test',
  githubOAuthEnabled: Boolean(parsed.data.GITHUB_CLIENT_ID && parsed.data.GITHUB_CLIENT_SECRET),
};

export type Env = typeof env;
