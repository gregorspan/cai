import { NextResponse } from 'next/server';
import { cookies } from 'next/headers';
import { handle, requireTeam } from '@/lib/auth/team';
import { UNCERTAINTY_COOKIE, resolveUncertainty, uncertaintyOverrideSchema } from '@/lib/calc/uncertainty';

const ONE_YEAR_S = 365 * 24 * 60 * 60;

/** Saves the Monte Carlo ranges (#8) as an override of lib/calc/uncertainty.ts, in a cookie. */
export const PUT = handle(async (req: Request) => {
  await requireTeam();
  const parsed = uncertaintyOverrideSchema.strict().safeParse(await req.json());
  if (!parsed.success) return NextResponse.json({ error: 'Each range must be a number from 0 to 0.95.' }, { status: 400 });
  (await cookies()).set(UNCERTAINTY_COOKIE, JSON.stringify(parsed.data), {
    httpOnly: true,
    sameSite: 'lax',
    secure: process.env.NODE_ENV === 'production',
    path: '/',
    maxAge: ONE_YEAR_S,
  });
  return NextResponse.json(resolveUncertainty(parsed.data));
});

/** Back to the defaults in lib/calc/uncertainty.ts. */
export const DELETE = handle(async () => {
  await requireTeam();
  (await cookies()).delete(UNCERTAINTY_COOKIE);
  return NextResponse.json(resolveUncertainty(null));
});
