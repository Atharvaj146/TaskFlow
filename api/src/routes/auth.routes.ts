import { Router, Request, Response } from 'express';
import { env } from '../config/env';
import { prisma } from '../lib/prisma';
import { randomToken, safeEqual } from '../lib/crypto';
import { badRequest, conflict, notFound, unauthorized } from '../lib/errors';
import { logger } from '../lib/logger';
import { publicUser } from '../lib/serialize';
import { comparePassword, DUMMY_HASH, hashPassword } from '../utils/password';
import { authenticate } from '../middleware/auth.middleware';
import { accountLimiter, authLimiter, demoGlobalLimiter, demoLimiter, refreshLimiter } from '../middleware/rateLimit';
import { parse } from '../middleware/validate';
import {
  changePasswordSchema,
  deleteAccountSchema,
  loginSchema,
  registerSchema,
  updateProfileSchema,
} from '../schemas/auth.schema';
import {
  clearRefreshCookie,
  endSession,
  hasRefreshCookie,
  revokeAllSessions,
  rotateSession,
  startSession,
} from '../services/token.service';
import { createDemoAccount } from '../services/demo.service';
import { unassignTasks } from '../services/task.service';
import { disconnectSession, disconnectUser, emitToWorkspace } from '../socket/io';

const router: Router = Router();

const DELETED_EMAIL_DOMAIN = '@deleted.taskflow';

/** Access tokens outlive account deletion by up to 15 minutes; never act on a deleted account. */
async function liveUser(id: string) {
  const user = await prisma.user.findUnique({ where: { id } });
  if (!user || user.email.endsWith(DELETED_EMAIL_DOMAIN)) throw unauthorized('This account no longer exists');
  return user;
}

router.get('/providers', (_req, res) => {
  res.json({ github: env.githubOAuthEnabled, demo: env.ENABLE_DEMO });
});

router.post('/register', authLimiter, async (req, res) => {
  const { email, password, name } = parse(registerSchema, req.body);

  if (await prisma.user.findUnique({ where: { email }, select: { id: true } })) {
    throw conflict('User with this email already exists');
  }

  const user = await prisma.user.create({
    data: { email, password: await hashPassword(password), name },
  });
  const accessToken = await startSession(req, res, user);
  res.status(201).json({ user: publicUser(user), accessToken });
});

router.post('/login', authLimiter, accountLimiter, async (req, res) => {
  const { email, password } = parse(loginSchema, req.body);
  const user = await prisma.user.findUnique({ where: { email } });

  const ok = await comparePassword(password, user?.password ?? DUMMY_HASH);
  if (!user || !user.password || !ok) throw unauthorized('Invalid email or password');

  const accessToken = await startSession(req, res, user);
  res.json({ user: publicUser(user), accessToken });
});

router.post('/refresh', refreshLimiter, async (req, res) => {
  // No cookie at all is the normal signed-out state, not an error.
  if (!hasRefreshCookie(req)) return res.status(204).end();
  const { accessToken } = await rotateSession(req, res);
  res.json({ accessToken });
});

router.post('/logout', async (req, res) => {
  const sessionId = await endSession(req, res);
  if (sessionId) disconnectSession(sessionId);
  res.json({ message: 'Logged out successfully' });
});

router.post('/logout-all', authenticate, async (req, res) => {
  await revokeAllSessions(req.user!.id);
  clearRefreshCookie(res);
  disconnectUser(req.user!.id);
  res.json({ message: 'Signed out of all sessions' });
});

// ─── Profile ─────────────────────────────────────────────────────────────────

router.get('/me', authenticate, async (req, res) => {
  const user = await liveUser(req.user!.id);
  res.json({ user: publicUser(user) });
});

router.patch('/me', authenticate, async (req, res) => {
  const input = parse(updateProfileSchema, req.body);
  await liveUser(req.user!.id);
  const user = await prisma.user.update({ where: { id: req.user!.id }, data: input });
  res.json({ user: publicUser(user) });
});

router.post('/change-password', authenticate, authLimiter, async (req, res) => {
  const { currentPassword, newPassword } = parse(changePasswordSchema, req.body);
  const user = await liveUser(req.user!.id);

  // GitHub-only accounts have no password yet and may set one directly.
  if (user.password) {
    if (!currentPassword || !(await comparePassword(currentPassword, user.password))) {
      throw badRequest('Current password is incorrect');
    }
  }

  await prisma.user.update({ where: { id: user.id }, data: { password: await hashPassword(newPassword) } });
  // Changing the password signs out every other session.
  await prisma.refreshToken.updateMany({
    where: { userId: user.id, revokedAt: null, NOT: { familyId: req.user!.sessionId ?? '' } },
    data: { revokedAt: new Date() },
  });
  res.json({ message: 'Password updated' });
});

/**
 * Account deletion anonymises the user instead of hard-deleting the row, so
 * tasks and history they created in shared workspaces stay intact
 * ("Deleted user"). Workspaces they own alone are deleted; shared ones must be
 * transferred first.
 */
router.delete('/me', authenticate, async (req, res) => {
  parse(deleteAccountSchema, req.body);
  const userId = req.user!.id;

  const owned = await prisma.workspace.findMany({
    where: { ownerId: userId },
    select: { id: true, name: true, _count: { select: { members: true } } },
  });
  const shared = owned.filter((w) => w._count.members > 1);
  if (shared.length > 0) {
    throw conflict('Transfer ownership or delete these workspaces first', { workspaces: shared.map((w) => w.name) });
  }

  const memberOf = await prisma.workspaceMember.findMany({ where: { userId }, select: { workspaceId: true } });
  const touched = await prisma.$transaction(async (tx) => {
    await tx.workspace.deleteMany({ where: { ownerId: userId } });
    await tx.workspaceMember.deleteMany({ where: { userId } });
    await tx.notification.deleteMany({ where: { userId } });
    await tx.refreshToken.deleteMany({ where: { userId } });
    const projects = await unassignTasks(tx, { assigneeId: userId, actorId: userId });
    await tx.user.update({
      where: { id: userId },
      data: {
        email: `deleted+${userId}${DELETED_EMAIL_DOMAIN}`,
        name: 'Deleted user',
        password: null,
        avatarUrl: null,
        githubId: null,
        githubLogin: null,
      },
    });
    return projects;
  });

  clearRefreshCookie(res);
  disconnectUser(userId);
  for (const { workspaceId } of memberOf) emitToWorkspace(workspaceId, 'workspace:changed', { workspaceId, scope: 'members' });
  for (const p of touched) emitToWorkspace(p.workspaceId, 'board:changed', p);
  res.json({ message: 'Account deleted' });
});

// ─── Demo ────────────────────────────────────────────────────────────────────

/** One click → a private, fully-seeded sandbox account that self-destructs after 24h. */
router.post('/demo', demoLimiter, demoGlobalLimiter, async (req, res) => {
  if (!env.ENABLE_DEMO) throw notFound('Demo is disabled');
  const { user, workspaceId } = await createDemoAccount();
  const accessToken = await startSession(req, res, user);
  res.status(201).json({ user: publicUser(user), accessToken, workspaceId });
});

// ─── GitHub OAuth ────────────────────────────────────────────────────────────

const OAUTH_COOKIE = 'gh_oauth';

function safeNext(value: unknown): string {
  return typeof value === 'string' && value.startsWith('/') && !value.startsWith('//') ? value : '/dashboard';
}

/** The OAuth callback goes through the web app's /api proxy so the session cookie lands on the web domain. */
const callbackUrl = () => `${env.WEB_URL}/api/auth/github/callback`;

router.get('/github', (req, res) => {
  if (!env.githubOAuthEnabled) throw notFound('GitHub sign-in is not configured');
  const state = randomToken(16);
  res.cookie(OAUTH_COOKIE, JSON.stringify({ state, next: safeNext(req.query['next']) }), {
    httpOnly: true,
    secure: env.isProd,
    sameSite: 'lax',
    path: '/',
    maxAge: 10 * 60 * 1000,
  });
  const params = new URLSearchParams({
    client_id: env.GITHUB_CLIENT_ID!,
    redirect_uri: callbackUrl(),
    scope: 'read:user user:email',
    state,
    allow_signup: 'true',
  });
  res.redirect(`https://github.com/login/oauth/authorize?${params}`);
});

interface GithubUser {
  id: number;
  login: string;
  name: string | null;
  avatar_url: string;
}
interface GithubEmail {
  email: string;
  primary: boolean;
  verified: boolean;
}

async function githubApi<T>(path: string, token: string): Promise<T> {
  const r = await fetch(`https://api.github.com${path}`, {
    headers: { Authorization: `Bearer ${token}`, Accept: 'application/vnd.github+json', 'User-Agent': 'TaskFlow' },
  });
  if (!r.ok) throw new Error(`GitHub API ${path} failed with ${r.status}`);
  return (await r.json()) as T;
}

router.get('/github/callback', async (req: Request, res: Response) => {
  let cookie: { state?: string; next?: string } = {};
  try {
    cookie = JSON.parse(req.cookies?.[OAUTH_COOKIE] ?? '{}');
  } catch {
    /* ignore */
  }
  const fail = (reason: string) => {
    const params = new URLSearchParams({ error: reason });
    const next = safeNext(cookie.next);
    if (next !== '/dashboard') params.set('next', next);
    return res.redirect(`${env.WEB_URL}/login?${params}`);
  };
  if (!env.githubOAuthEnabled) return fail('github_disabled');
  res.clearCookie(OAUTH_COOKIE, { path: '/' });

  const code = req.query['code'];
  const state = req.query['state'];
  if (typeof code !== 'string' || typeof state !== 'string' || !cookie.state || !safeEqual(state, cookie.state)) {
    return fail('github_state');
  }

  try {
    const tokenRes = await fetch('https://github.com/login/oauth/access_token', {
      method: 'POST',
      headers: { Accept: 'application/json', 'Content-Type': 'application/json' },
      body: JSON.stringify({
        client_id: env.GITHUB_CLIENT_ID,
        client_secret: env.GITHUB_CLIENT_SECRET,
        code,
        redirect_uri: callbackUrl(),
      }),
    });
    const tokenJson = (await tokenRes.json()) as { access_token?: string };
    if (!tokenJson.access_token) return fail('github_token');

    const [ghUser, emails] = await Promise.all([
      githubApi<GithubUser>('/user', tokenJson.access_token),
      githubApi<GithubEmail[]>('/user/emails', tokenJson.access_token),
    ]);
    const primary = emails.find((e) => e.primary && e.verified) ?? emails.find((e) => e.verified);
    if (!primary) return fail('github_email');

    const githubId = String(ghUser.id);
    const email = primary.email.toLowerCase();
    const profile = { githubId, githubLogin: ghUser.login, avatarUrl: ghUser.avatar_url };

    // 1) Returning GitHub user. 2) New account. An existing email/password account is
    // never linked automatically: emails aren't verified at sign-up, so whoever
    // registered that address first could otherwise take over the GitHub user.
    const existing = await prisma.user.findUnique({ where: { githubId } });
    let user;
    if (existing) {
      user = await prisma.user.update({
        where: { id: existing.id },
        data: { githubLogin: ghUser.login, avatarUrl: existing.avatarUrl ?? ghUser.avatar_url },
      });
    } else {
      if (await prisma.user.findUnique({ where: { email }, select: { id: true } })) return fail('github_email_taken');
      user = await prisma.user.create({ data: { email, name: ghUser.name || ghUser.login, ...profile } });
    }

    await startSession(req, res, user);
    return res.redirect(`${env.WEB_URL}${safeNext(cookie.next)}`);
  } catch (err) {
    logger.error({ err }, 'github oauth failed');
    return fail('github_failed');
  }
});

export default router;
