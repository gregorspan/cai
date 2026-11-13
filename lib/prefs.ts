import { cookies } from 'next/headers';

/** Cookie holding the "Include biogenic carbon" toggle (issue #7): `0` = off, anything else = on. */
export const BIOGENIC_COOKIE = 'cai_biogenic';

/** Parses the cookie value; missing or unknown means on (GWP-total, the stored and signed value). */
export function parseIncludeBiogenic(value: string | undefined | null): boolean {
  return value !== '0';
}

/** The user's global biogenic toggle, read on every page that shows carbon. */
export async function getIncludeBiogenic(): Promise<boolean> {
  return parseIncludeBiogenic((await cookies()).get(BIOGENIC_COOKIE)?.value);
}
