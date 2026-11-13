import { and, eq } from 'drizzle-orm';
import { NextResponse } from 'next/server';
import { db } from '@/lib/db/drizzle';
import { getUser } from '@/lib/db/queries';
import { projects, teamMembers, variants, lineItems, receipts } from '@/lib/db/schema';
import { EntitlementError } from '@/lib/entitlements';

export class HttpError extends Error {
  constructor(public status: number, message: string) {
    super(message);
  }
}

export async function requireTeam() {
  const user = await getUser();
  if (!user) throw new HttpError(401, 'Sign in first');
  const [m] = await db.select({ teamId: teamMembers.teamId }).from(teamMembers).where(eq(teamMembers.userId, user.id)).limit(1);
  if (!m) throw new HttpError(403, 'You are not a member of a team');
  return { user, teamId: m.teamId };
}

export async function requireProject(teamId: number, projectId: number) {
  const [p] = await db.select().from(projects).where(and(eq(projects.id, projectId), eq(projects.teamId, teamId)));
  if (!p) throw new HttpError(404, 'Project not found');
  return p;
}

export async function requireVariant(teamId: number, variantId: number) {
  const [row] = await db
    .select({ variant: variants, project: projects })
    .from(variants)
    .innerJoin(projects, eq(projects.id, variants.projectId))
    .where(and(eq(variants.id, variantId), eq(projects.teamId, teamId)));
  if (!row) throw new HttpError(404, 'Variant not found');
  return row;
}

export async function requireLineItem(teamId: number, lineItemId: number) {
  const [row] = await db
    .select({ lineItem: lineItems, variant: variants, project: projects })
    .from(lineItems)
    .innerJoin(variants, eq(variants.id, lineItems.variantId))
    .innerJoin(projects, eq(projects.id, variants.projectId))
    .where(and(eq(lineItems.id, lineItemId), eq(projects.teamId, teamId)));
  if (!row) throw new HttpError(404, 'Line item not found');
  return row;
}

export async function requireReceipt(teamId: number, receiptId: number) {
  const [row] = await db
    .select({ receipt: receipts, variant: variants, project: projects })
    .from(receipts)
    .innerJoin(variants, eq(variants.id, receipts.variantId))
    .innerJoin(projects, eq(projects.id, variants.projectId))
    .where(and(eq(receipts.id, receiptId), eq(projects.teamId, teamId)));
  if (!row) throw new HttpError(404, 'Receipt not found');
  return row;
}

export function parseId(v: string): number {
  const n = Number(v);
  if (!Number.isInteger(n) || n <= 0) throw new HttpError(400, 'Invalid id');
  return n;
}

/** Wraps a route handler: maps thrown errors to JSON responses. */
export function handle<A extends unknown[]>(fn: (...args: A) => Promise<Response>) {
  return async (...args: A): Promise<Response> => {
    try {
      return await fn(...args);
    } catch (e) {
      if (e instanceof HttpError) return NextResponse.json({ error: e.message }, { status: e.status });
      if (e instanceof EntitlementError) return NextResponse.json({ error: e.message, upgrade: true }, { status: 402 });
      console.error(e);
      return NextResponse.json({ error: (e as Error).message ?? 'Internal error' }, { status: 500 });
    }
  };
}
