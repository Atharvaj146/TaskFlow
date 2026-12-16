import { Request, Response } from 'express';
import jwt from 'jsonwebtoken';
import { env } from '../config/env';
import { prisma } from '../lib/prisma';
import { randomToken, sha256 } from '../lib/crypto';
import { unauthorized } from '../lib/errors';
import { logger } from '../lib/logger';

export const REFRESH_COOKIE_NAME = 'refreshToken';


/**
 * Two tabs sharing one cookie can refresh at the same instant. The loser presents
 * a token that was rotated a moment ago; inside this window we treat that as a
 * benign race (issue an access token, keep the family) instead of token theft.
 */
const ROTATION_GRACE_MS = 15_000;

export interface AccessTokenPayload {
  userId: string;
  email: string;
  /** Session (refresh-token family) id — lets us kick a session's sockets on logout */
  sid: string;
  exp?: number;
}

interface SessionUser {
  id: string;
  email: string;
}

export function signAccessToken(user: SessionUser, sessionId: string): string {
  const payload: AccessTokenPayload = { userId: user.id, email: user.email, sid: sessionId };
  return jwt.sign(payload, env.JWT_ACCESS_SECRET, {
    expiresIn: env.ACCESS_TOKEN_TTL as jwt.SignOptions['expiresIn'],
    algorithm: 'HS256',
  });
}

export function verifyAccessToken(token: string): AccessTokenPayload {
  return jwt.verify(token, env.JWT_ACCESS_SECRET, { algorithms: ['HS256'] }) as AccessTokenPayload;
}

function cookieOptions() {
  return {
    httpOnly: true,
    secure: env.isProd,
    // `lax` (not `strict`) so the cookie set during the GitHub OAuth redirect sticks.
    sameSite: 'lax' as const,
    path: '/',
  };
}

function setRefreshCookie(res: Response, token: string) {
  res.cookie(REFRESH_COOKIE_NAME, token, {
    ...cookieOptions(),
    maxAge: env.REFRESH_TOKEN_TTL_DAYS * 24 * 60 * 60 * 1000,
  });
}

export function clearRefreshCookie(res: Response) {
  res.clearCookie(REFRESH_COOKIE_NAME, cookieOptions());
}

function expiry(): Date {
  return new Date(Date.now() + env.REFRESH_TOKEN_TTL_DAYS * 24 * 60 * 60 * 1000);
}

/** Start a brand-new login session: new refresh family + cookie + access token. */
export async function startSession(req: Request, res: Response, user: SessionUser): Promise<string> {
  // End whatever session this browser had (e.g. the demo). Its sockets are not
  // kicked here: that would race this response, and the page closes them itself
  // as soon as the new user is in place.
  await revokeCookieSession(req);
  const raw = randomToken();
  const record = await prisma.refreshToken.create({
    data: {
      userId: user.id,
      tokenHash: sha256(raw),
      familyId: randomToken(12),
      expiresAt: expiry(),
      userAgent: req.headers['user-agent']?.slice(0, 255) ?? null,
    },
  });
  setRefreshCookie(res, raw);
  return signAccessToken(user, record.familyId);
}

/**
 * Exchange the refresh cookie for a new access token, rotating the refresh token.
 * Presenting a token that was already rotated (outside the grace window) means it
 * was stolen or replayed → the whole session family is revoked.
 */
export async function rotateSession(req: Request, res: Response): Promise<{ accessToken: string; userId: string }> {
  const raw: unknown = req.cookies?.[REFRESH_COOKIE_NAME];
  if (typeof raw !== 'string' || raw.length === 0) throw unauthorized('Refresh token not found');

  const record = await prisma.refreshToken.findUnique({
    where: { tokenHash: sha256(raw) },
    include: { user: { select: { id: true, email: true } } },
  });

  if (!record) {
    clearRefreshCookie(res);
    throw unauthorized('Invalid or expired refresh token');
  }

  if (record.revokedAt) {
    const withinGrace = record.replacedBy && Date.now() - record.revokedAt.getTime() < ROTATION_GRACE_MS;
    if (withinGrace) {
      // Concurrent refresh (another tab, or a reload that aborted the first request).
      // The winner's Set-Cookie may never have reached the browser, so hand this
      // caller its own live token in the same family, unless the family was ended.
      const sibling = await issueSibling(req, res, record);
      if (sibling) return sibling;
      clearRefreshCookie(res);
      throw unauthorized('Session expired. Please sign in again.');
    }
    await prisma.refreshToken.updateMany({
      where: { familyId: record.familyId, revokedAt: null },
      data: { revokedAt: new Date() },
    });
    logger.warn({ userId: record.userId, familyId: record.familyId }, 'refresh token reuse detected — session revoked');
    clearRefreshCookie(res);
    throw unauthorized('Session expired. Please sign in again.');
  }

  if (record.expiresAt.getTime() <= Date.now()) {
    clearRefreshCookie(res);
    throw unauthorized('Invalid or expired refresh token');
  }

  const nextRaw = randomToken();
  const nextHash = sha256(nextRaw);

  // Atomic claim: only one request can rotate a given token.
  const claimed = await prisma.$transaction(async (tx) => {
    const { count } = await tx.refreshToken.updateMany({
      where: { id: record.id, revokedAt: null },
      data: { revokedAt: new Date(), replacedBy: nextHash },
    });
    if (count === 0) return false;
    await tx.refreshToken.create({
      data: {
        userId: record.userId,
        tokenHash: nextHash,
        familyId: record.familyId,
        expiresAt: expiry(),
        userAgent: req.headers['user-agent']?.slice(0, 255) ?? null,
      },
    });
    return true;
  });

  if (!claimed) {
    // Lost a race with a parallel refresh — same as the grace path above.
    const sibling = await issueSibling(req, res, record);
    if (sibling) return sibling;
    clearRefreshCookie(res);
    throw unauthorized('Session expired. Please sign in again.');
  }

  setRefreshCookie(res, nextRaw);
  return { accessToken: signAccessToken(record.user, record.familyId), userId: record.userId };
}

/**
 * Issue a fresh refresh token in an existing family and set it as the cookie.
 * Returns null when the family has no live token left (logged out / revoked).
 */
async function issueSibling(
  req: Request,
  res: Response,
  record: { userId: string; familyId: string; user: SessionUser }
): Promise<{ accessToken: string; userId: string } | null> {
  const live = await prisma.refreshToken.count({
    where: { familyId: record.familyId, revokedAt: null, expiresAt: { gt: new Date() } },
  });
  if (live === 0) return null;
  const raw = randomToken();
  await prisma.refreshToken.create({
    data: {
      userId: record.userId,
      tokenHash: sha256(raw),
      familyId: record.familyId,
      expiresAt: expiry(),
      userAgent: req.headers['user-agent']?.slice(0, 255) ?? null,
    },
  });
  setRefreshCookie(res, raw);
  return { accessToken: signAccessToken(record.user, record.familyId), userId: record.userId };
}

/** Whether the request carries a refresh cookie at all (no cookie = simply signed out). */
export function hasRefreshCookie(req: Request): boolean {
  const raw: unknown = req.cookies?.[REFRESH_COOKIE_NAME];
  return typeof raw === 'string' && raw.length > 0;
}

/**
 * Revoke whatever session the request's cookie belongs to, without touching the
 * response. Called before starting a new session so an old (e.g. demo) session
 * never lingers. Returns the old family id.
 */
export async function revokeCookieSession(req: Request): Promise<string | null> {
  const raw: unknown = req.cookies?.[REFRESH_COOKIE_NAME];
  if (typeof raw !== 'string' || raw.length === 0) return null;
  const record = await prisma.refreshToken.findUnique({ where: { tokenHash: sha256(raw) }, select: { familyId: true } });
  if (!record) return null;
  await prisma.refreshToken.updateMany({ where: { familyId: record.familyId, revokedAt: null }, data: { revokedAt: new Date() } });
  return record.familyId;
}

/** Revoke the session behind the current cookie. Returns its family id, if any. */
export async function endSession(req: Request, res: Response): Promise<string | null> {
  const raw: unknown = req.cookies?.[REFRESH_COOKIE_NAME];
  clearRefreshCookie(res);
  if (typeof raw !== 'string' || raw.length === 0) return null;

  const record = await prisma.refreshToken.findUnique({ where: { tokenHash: sha256(raw) } });
  if (!record) return null;

  await prisma.refreshToken.updateMany({
    where: { familyId: record.familyId, revokedAt: null },
    data: { revokedAt: new Date() },
  });
  return record.familyId;
}

export async function revokeAllSessions(userId: string): Promise<void> {
  await prisma.refreshToken.updateMany({ where: { userId, revokedAt: null }, data: { revokedAt: new Date() } });
}

/** Housekeeping: drop tokens that expired or were revoked more than a day ago. */
export async function purgeStaleTokens(): Promise<number> {
  const dayAgo = new Date(Date.now() - 24 * 60 * 60 * 1000);
  const { count } = await prisma.refreshToken.deleteMany({
    where: { OR: [{ expiresAt: { lt: new Date() } }, { revokedAt: { lt: dayAgo } }] },
  });
  return count;
}
