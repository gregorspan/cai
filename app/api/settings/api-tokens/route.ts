import { NextResponse } from 'next/server';
import { and, desc, eq, isNull } from 'drizzle-orm';
import { z } from 'zod';
import { db } from '@/lib/db/drizzle';
import { apiTokens } from '@/lib/db/schema';
import { HttpError, handle, parseId, requireTeam } from '@/lib/auth/team';
import { generateToken } from '@/lib/mcp/tokens';

const MAX_ACTIVE = 20;
const columns = { id: apiTokens.id, name: apiTokens.name, prefix: apiTokens.prefix, createdAt: apiTokens.createdAt, lastUsedAt: apiTokens.lastUsedAt };

/** The caller's own active tokens (never the token itself, only its prefix). */
export const GET = handle(async () => {
  const { user, teamId } = await requireTeam();
  const rows = await db
    .select(columns)
    .from(apiTokens)
    .where(and(eq(apiTokens.userId, user.id), eq(apiTokens.teamId, teamId), isNull(apiTokens.revokedAt)))
    .orderBy(desc(apiTokens.createdAt));
  return NextResponse.json(rows);
});

const createSchema = z.object({ name: z.string().trim().min(1, 'Give the token a name').max(100) });

/** Creates a token. The plaintext is in this response only. */
export const POST = handle(async (req: Request) => {
  const { user, teamId } = await requireTeam();
  const parsed = createSchema.safeParse(await req.json());
  if (!parsed.success) throw new HttpError(400, parsed.error.errors[0]?.message ?? 'Invalid request');
  const active = await db.$count(apiTokens, and(eq(apiTokens.userId, user.id), isNull(apiTokens.revokedAt)));
  if (active >= MAX_ACTIVE) throw new HttpError(400, `You can have at most ${MAX_ACTIVE} active tokens. Revoke one first.`);
  const { token, hash, prefix } = generateToken();
  const [row] = await db.insert(apiTokens).values({ teamId, userId: user.id, name: parsed.data.name, tokenHash: hash, prefix }).returning(columns);
  return NextResponse.json({ ...row, token }, { status: 201 });
});

/** Revokes one of the caller's tokens: `DELETE /api/settings/api-tokens?id=…`. */
export const DELETE = handle(async (req: Request) => {
  const { user } = await requireTeam();
  const tokenId = parseId(new URL(req.url).searchParams.get('id') ?? '');
  const [row] = await db
    .update(apiTokens)
    .set({ revokedAt: new Date() })
    .where(and(eq(apiTokens.id, tokenId), eq(apiTokens.userId, user.id), isNull(apiTokens.revokedAt)))
    .returning({ id: apiTokens.id });
  if (!row) throw new HttpError(404, 'Token not found');
  return NextResponse.json({ ok: true });
});
