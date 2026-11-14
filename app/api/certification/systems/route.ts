import { NextResponse } from 'next/server';
import { handle, requireTeam } from '@/lib/auth/team';
import { SYSTEMS } from '@/lib/certification/catalogs';

/** Certification systems and schemes. Systems without a verified catalog are marked not available. */
export const GET = handle(async () => {
  await requireTeam();
  return NextResponse.json({ systems: SYSTEMS });
});
