import { z } from 'zod';

/**
 * Environment validation. `validateEnv()` runs at server startup (instrumentation.ts)
 * and fails with a list of every missing/invalid variable.
 * Set SKIP_ENV_VALIDATION=1 to start anyway (features needing a missing var then
 * fail with a clear error when used).
 */
const schema = z.object({
  POSTGRES_URL: z.string().min(1, 'is required'),
  AUTH_SECRET: z.string().min(1, 'is required'),
  BASE_URL: z.string().url('must be a URL'),
  STRIPE_SECRET_KEY: z.string().startsWith('sk_', 'must be a Stripe secret key (sk_test_…)'),
  STRIPE_WEBHOOK_SECRET: z.string().startsWith('whsec_', 'must be a Stripe webhook secret (whsec_…)'),
  GEMINI_API_KEY: z.string().min(1, 'is required (Gemini: EPD matching, PDF extraction, optimizer)'),
  GEMINI_MODEL: z.string().optional(),
  GEMINI_RPM: z.string().regex(/^\d+$/, 'must be a whole number of requests per minute').optional(),
  QUARRY_MCP_URL: z.string().url('must be the Quarry MCP URL'),
  QUARRY_MCP_TOKEN: z.string().optional(),
  SODA4LCA_BASE_URL: z.string().url('must be a soda4LCA resource URL, e.g. https://oekobaudat.de/OEKOBAU.DAT/resource').optional(),
  RECEIPT_HMAC_SECRET: z.string().min(32, 'must be a long random string (≥ 32 chars)'),
  STRIPE_PRICE_STUDIO_MONTHLY: z.string().startsWith('price_', 'must be a Stripe price id (price_…)'),
  STRIPE_PRICE_VERIFICATION: z.string().startsWith('price_', 'must be a Stripe price id (price_…)'),
});
export type Env = z.infer<typeof schema>;

function clean(source: NodeJS.ProcessEnv) {
  // Treat empty strings as unset.
  return Object.fromEntries(Object.entries(source).filter(([, v]) => v !== undefined && v !== ''));
}

export function envErrors(source: NodeJS.ProcessEnv = process.env): string[] {
  const r = schema.safeParse(clean(source));
  return r.success ? [] : r.error.errors.map((e) => `  - ${e.path.join('.')} ${e.message}`);
}

export function validateEnv() {
  const errors = envErrors();
  if (!errors.length) return;
  const msg = `Invalid environment configuration (see .env.example):\n${errors.join('\n')}`;
  if (process.env.SKIP_ENV_VALIDATION === '1') {
    console.warn(`[env] ${msg}\n[env] SKIP_ENV_VALIDATION=1: starting anyway.`);
    return;
  }
  throw new Error(msg);
}

/** Read one variable, failing with a clear message if it is missing. */
export function requireEnv<K extends keyof Env>(key: K): string {
  const v = process.env[key];
  if (v === undefined || v === '') {
    throw new Error(`${key} is not set. Add it to .env (see .env.example).`);
  }
  return v;
}

export function optionalEnv<K extends keyof Env>(key: K): string | null {
  const v = process.env[key];
  return v === undefined || v === '' ? null : v;
}

