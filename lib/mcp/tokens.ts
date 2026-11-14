import { createHash, randomBytes } from 'node:crypto';

/** Every token starts with this, so a leaked one is easy to recognise (and to scan for). */
export const TOKEN_PREFIX = 'cai_';
const PREFIX_SHOWN = 12;

/** A new random token: `cai_` + 32 random bytes (base64url). Shown to the user once. */
export function generateToken(): { token: string; hash: string; prefix: string } {
  const token = TOKEN_PREFIX + randomBytes(32).toString('base64url');
  return { token, hash: hashToken(token), prefix: token.slice(0, PREFIX_SHOWN) };
}

/** Only this hash is stored. Tokens are 256-bit random, so a plain SHA-256 is enough (no salt). */
export function hashToken(token: string): string {
  return createHash('sha256').update(token, 'utf8').digest('hex');
}

/** The token from an `Authorization: Bearer cai_…` header, or null. */
export function bearerToken(header: string | null): string | null {
  const m = header?.match(/^Bearer\s+(\S+)\s*$/i);
  const t = m?.[1];
  return t && t.startsWith(TOKEN_PREFIX) ? t : null;
}
