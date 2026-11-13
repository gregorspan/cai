import { createHash, createHmac, timingSafeEqual } from 'node:crypto';

/**
 * Canonical JSON: object keys sorted recursively (UTF-16 code unit order),
 * no whitespace, `undefined` properties dropped, non-finite numbers rejected.
 */
export function canonicalize(value: unknown): string {
  if (value === null) return 'null';
  switch (typeof value) {
    case 'number':
      if (!Number.isFinite(value)) throw new Error(`Cannot canonicalize non-finite number ${value}`);
      return JSON.stringify(value);
    case 'string':
    case 'boolean':
      return JSON.stringify(value);
    case 'object': {
      if (Array.isArray(value)) return `[${value.map((v) => canonicalize(v === undefined ? null : v)).join(',')}]`;
      const obj = value as Record<string, unknown>;
      const keys = Object.keys(obj)
        .filter((k) => obj[k] !== undefined)
        .sort();
      return `{${keys.map((k) => `${JSON.stringify(k)}:${canonicalize(obj[k])}`).join(',')}}`;
    }
    default:
      throw new Error(`Cannot canonicalize value of type ${typeof value}`);
  }
}

export function sha256Hex(s: string): string {
  return createHash('sha256').update(s, 'utf8').digest('hex');
}

export function hmacHex(secret: string, s: string): string {
  return createHmac('sha256', secret).update(s, 'utf8').digest('hex');
}

export function signPayload(payload: unknown, secret: string | null) {
  const canonical = canonicalize(payload);
  return {
    canonical,
    sha256: sha256Hex(canonical),
    hmac: secret ? hmacHex(secret, canonical) : null,
  };
}

/** Whether `payload` hashes to `sha256` (canonical JSON, as when a receipt is stored). */
export function payloadMatchesHash(payload: unknown, sha256: string): boolean {
  return sha256Hex(canonicalize(payload)) === sha256;
}

export function safeEqualHex(a: string, b: string): boolean {
  if (!/^[0-9a-f]*$/i.test(a) || !/^[0-9a-f]*$/i.test(b) || a.length !== b.length) return false;
  return timingSafeEqual(Buffer.from(a, 'hex'), Buffer.from(b, 'hex'));
}
