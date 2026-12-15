import bcrypt from 'bcryptjs';
import crypto from 'crypto';

const SALT_ROUNDS = process.env['NODE_ENV'] === 'test' ? 4 : 12;

export async function hashPassword(password: string): Promise<string> {
  return bcrypt.hash(password, SALT_ROUNDS);
}

export async function comparePassword(password: string, hash: string): Promise<boolean> {
  return bcrypt.compare(password, hash);
}

/**
 * Compared against when the email is unknown, so a failed login always costs one
 * bcrypt comparison and response timing can't reveal which emails exist.
 */
export const DUMMY_HASH = bcrypt.hashSync(crypto.randomBytes(16).toString('hex'), SALT_ROUNDS);
