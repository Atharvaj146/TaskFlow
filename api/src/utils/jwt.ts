import jwt from 'jsonwebtoken';
import { Response } from 'express';
import { AuthUser } from '../types/express';

const ACCESS_SECRET = process.env['JWT_ACCESS_SECRET'] ?? process.env['JWT_SECRET'] ?? 'default-access-secret-min-32-chars';
const REFRESH_SECRET = process.env['JWT_REFRESH_SECRET'] ?? 'default-refresh-secret-min-32-chars';

const ACCESS_EXPIRES_IN = process.env['JWT_ACCESS_EXPIRES_IN'] ?? '15m';
const REFRESH_EXPIRES_IN = process.env['JWT_REFRESH_EXPIRES_IN'] ?? '7d';

export const REFRESH_COOKIE_NAME = 'refreshToken';

export interface TokenPayload {
  userId: string;
  email: string;
}

export function generateAccessToken(user: AuthUser): string {
  const payload: TokenPayload = {
    userId: user.id,
    email: user.email,
  };
  return jwt.sign(payload, ACCESS_SECRET, {
    expiresIn: ACCESS_EXPIRES_IN as jwt.SignOptions['expiresIn'],
  });
}

export function generateRefreshToken(user: AuthUser): string {
  const payload: TokenPayload = {
    userId: user.id,
    email: user.email,
  };
  return jwt.sign(payload, REFRESH_SECRET, {
    expiresIn: REFRESH_EXPIRES_IN as jwt.SignOptions['expiresIn'],
  });
}

export function verifyAccessToken(token: string): TokenPayload {
  return jwt.verify(token, ACCESS_SECRET) as TokenPayload;
}

export function verifyRefreshToken(token: string): TokenPayload {
  return jwt.verify(token, REFRESH_SECRET) as TokenPayload;
}

export function setRefreshTokenCookie(res: Response, token: string): void {
  const isProduction = process.env['NODE_ENV'] === 'production';
  res.cookie(REFRESH_COOKIE_NAME, token, {
    httpOnly: true,
    secure: isProduction,
    sameSite: isProduction ? 'strict' : 'lax',
    path: '/',
    maxAge: 7 * 24 * 60 * 60 * 1000, // 7 days in milliseconds
  });
}

export function clearRefreshTokenCookie(res: Response): void {
  const isProduction = process.env['NODE_ENV'] === 'production';
  res.clearCookie(REFRESH_COOKIE_NAME, {
    httpOnly: true,
    secure: isProduction,
    sameSite: isProduction ? 'strict' : 'lax',
    path: '/',
  });
}
