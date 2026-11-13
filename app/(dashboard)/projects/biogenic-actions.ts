'use server';

import { cookies } from 'next/headers';
import { getUser } from '@/lib/db/queries';
import { BIOGENIC_COOKIE } from '@/lib/prefs';

/** Stores the global "Include biogenic carbon" toggle for this browser (one year). */
export async function setIncludeBiogenic(on: boolean) {
  if (!(await getUser())) return;
  (await cookies()).set(BIOGENIC_COOKIE, on ? '1' : '0', {
    path: '/',
    sameSite: 'lax',
    httpOnly: true,
    maxAge: 60 * 60 * 24 * 365,
  });
}
