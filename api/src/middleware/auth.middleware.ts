import { Request, Response, NextFunction } from 'express';
import { verifyAccessToken } from '../services/token.service';
import { unauthorized } from '../lib/errors';

function readBearer(req: Request): string | null {
  const header = req.headers.authorization;
  if (!header || !header.startsWith('Bearer ')) return null;
  const token = header.slice(7).trim();
  return token.length > 0 ? token : null;
}

/** Requires a valid access token; populates `req.user`. */
export function authenticate(req: Request, _res: Response, next: NextFunction) {
  const token = readBearer(req);
  if (!token) {
    return next(unauthorized(req.headers.authorization ? 'Authentication token missing' : 'Authentication required'));
  }
  try {
    const payload = verifyAccessToken(token);
    req.user = { id: payload.userId, email: payload.email, sessionId: payload.sid };
    return next();
  } catch {
    return next(unauthorized('Invalid or expired token'));
  }
}
