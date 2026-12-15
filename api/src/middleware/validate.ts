import { z, ZodTypeAny } from 'zod';
import { AppError } from '../lib/errors';

/**
 * Parse untrusted input with a zod schema or throw a 400 with field errors.
 * Usage: `const body = parse(createTaskSchema, req.body)`
 */
export function parse<T extends ZodTypeAny>(schema: T, data: unknown): z.infer<T> {
  const result = schema.safeParse(data ?? {});
  if (!result.success) {
    const flat = result.error.flatten();
    const details: Record<string, string[]> = { ...(flat.fieldErrors as Record<string, string[]>) };
    if (flat.formErrors.length > 0) details['_form'] = flat.formErrors;
    throw new AppError(400, 'Validation error', details);
  }
  return result.data;
}
