import { and, count, desc, eq, isNull } from 'drizzle-orm';
import { db } from '@/lib/db/drizzle';
import { apiTokens, projects, teamMembers, users, variants } from '@/lib/db/schema';
import { dbAssistantData } from '@/lib/assistant/data';
import { getEntitlements } from '@/lib/entitlements';
import { optionalEnv } from '@/lib/env';
import { hashToken } from './tokens';
import type { McpAuth, McpDeps } from './server';

/** Database-backed reads for the MCP server. Read-only. */
export const dbMcpDeps: McpDeps = {
  assistant: dbAssistantData,
  async listProjects(teamId) {
    return db
      .select({ id: projects.id, name: projects.name, buildingType: projects.buildingType, gfaM2: projects.gfaM2, createdAt: projects.createdAt, variants: count(variants.id) })
      .from(projects)
      .leftJoin(variants, eq(variants.projectId, projects.id))
      .where(eq(projects.teamId, teamId))
      .groupBy(projects.id)
      .orderBy(desc(projects.createdAt));
  },
  async listVariants(teamId, projectId) {
    const [project] = await db
      .select({ id: projects.id, name: projects.name })
      .from(projects)
      .where(and(eq(projects.id, projectId), eq(projects.teamId, teamId)));
    if (!project) return null;
    const rows = await db
      .select({ id: variants.id, name: variants.name, status: variants.status, createdAt: variants.createdAt })
      .from(variants)
      .where(eq(variants.projectId, projectId))
      .orderBy(variants.createdAt);
    return { project, variants: rows };
  },
  baseUrl: optionalEnv('BASE_URL') ?? undefined,
};

/**
 * The caller of a bearer token, or null. A token is valid while it is not revoked, its user is not
 * deleted and the user is still a member of the token's team.
 */
export async function authenticateToken(token: string): Promise<McpAuth | null> {
  const [row] = await db
    .select({ id: apiTokens.id, teamId: apiTokens.teamId, userId: apiTokens.userId, lastUsedAt: apiTokens.lastUsedAt })
    .from(apiTokens)
    .innerJoin(users, eq(users.id, apiTokens.userId))
    .innerJoin(teamMembers, and(eq(teamMembers.userId, apiTokens.userId), eq(teamMembers.teamId, apiTokens.teamId)))
    .where(and(eq(apiTokens.tokenHash, hashToken(token)), isNull(apiTokens.revokedAt), isNull(users.deletedAt)))
    .limit(1);
  if (!row) return null;
  // Throttle the write: at most once a minute per token.
  if (!row.lastUsedAt || Date.now() - row.lastUsedAt.getTime() > 60_000) {
    await db.update(apiTokens).set({ lastUsedAt: new Date() }).where(eq(apiTokens.id, row.id));
  }
  const ent = await getEntitlements(row.teamId);
  return { userId: row.userId, teamId: row.teamId, allStages: ent.allStages, optimizer: ent.optimizer };
}
