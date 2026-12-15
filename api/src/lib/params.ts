import { Request } from 'express';
import { badRequest } from './errors';

/** Read a route parameter as a single string (Express 5 types params as string | string[]). */
export function param(req: Request, name: string): string {
  const raw = (req.params as Record<string, string | string[] | undefined>)[name];
  const value = Array.isArray(raw) ? raw[0] : raw;
  if (!value) throw badRequest(`Missing route parameter: ${name}`);
  return value;
}
