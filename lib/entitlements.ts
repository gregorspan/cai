import { eq } from 'drizzle-orm';
import { db } from '@/lib/db/drizzle';
import { teams } from '@/lib/db/schema';

export type Plan = 'free' | 'studio';
export type Entitlements = {
  plan: Plan;
  maxProjects: number;
  maxVariants: number;
  allStages: boolean;
  optimizer: boolean;
  signedReceipts: boolean;
  /** EPBD-style report export, PDF and XLSX (#12) */
  reportExport: boolean;
};

export const FREE: Entitlements = {
  plan: 'free',
  maxProjects: 1,
  maxVariants: 3,
  allStages: false,
  optimizer: false,
  signedReceipts: false,
  reportExport: false,
};
export const STUDIO: Entitlements = {
  plan: 'studio',
  maxProjects: Number.POSITIVE_INFINITY,
  maxVariants: Number.POSITIVE_INFINITY,
  allStages: true,
  optimizer: true,
  signedReceipts: true,
  reportExport: true,
};

/** Pure: which plan a team row is on. Any active/trialing subscription is Studio. */
export function entitlementsForTeam(team: { subscriptionStatus: string | null } | null): Entitlements {
  const s = team?.subscriptionStatus;
  return s === 'active' || s === 'trialing' ? STUDIO : FREE;
}

/** The single source of truth for plan limits; used by API routes (enforced) and UI (locked states). */
export async function getEntitlements(teamId: number): Promise<Entitlements> {
  const [team] = await db
    .select({ subscriptionStatus: teams.subscriptionStatus })
    .from(teams)
    .where(eq(teams.id, teamId));
  return entitlementsForTeam(team ?? null);
}

export class EntitlementError extends Error {
  status = 402;
  constructor(message: string) {
    super(message);
    this.name = 'EntitlementError';
  }
}
