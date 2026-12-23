import { createHash, randomBytes, timingSafeEqual } from 'node:crypto';

const TOKEN_BYTES = 32;
const TOKEN_FORMAT = /^[A-Za-z0-9_-]{43}$/;

export const createToken = (): string => randomBytes(TOKEN_BYTES).toString('base64url');

export const isToken = (input: string): boolean => TOKEN_FORMAT.test(input);

export const hashSecret = (secret: string): string =>
  createHash('sha256').update(secret, 'utf8').digest('hex');

export function isSameSecret(received: string, expected: string): boolean {
  const digest = (secret: string) => createHash('sha256').update(secret, 'utf8').digest();
  return timingSafeEqual(digest(received), digest(expected));
}
