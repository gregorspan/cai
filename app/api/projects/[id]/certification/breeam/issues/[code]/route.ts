import { NextResponse } from 'next/server';
import { z } from 'zod';
import { handle, HttpError } from '@/lib/auth/team';
import { parseBody } from '@/lib/certification/http';
import { breeamRoute, issueOf } from '@/lib/certification/breeam/http';
import { historyOfBreeam, loadBreeam, recordBreeamEvaluation, updateIssue } from '@/lib/certification/breeam/service';
import { EFFICIENCY_PHASES, EPD_KINDS } from '@/lib/certification/breeam/types';

type Params = { params: Promise<{ id: string; code: string }> };

/** One Materials issue: evaluation, actions and its history. */
export const GET = handle(async (_req: Request, { params }: Params) => {
  const p = await params;
  const issue = issueOf(p.code);
  const { project, ent, row } = await breeamRoute(Promise.resolve(p));
  const ctx = await loadBreeam(project, row!, ent.allStages);
  const history = (await historyOfBreeam(row!.id, 200)).filter((h) => h.criterionCode === issue.code);
  return NextResponse.json({ evaluation: ctx.overview.issues.find((i) => i.issueCode === issue.code), history });
});

const text = z.string().max(4000);
const dataSchemas: Record<string, z.ZodTypeAny> = {
  'Mat 01': z
    .object({
      scopeConfirmed: z.boolean(),
      scopeNote: text,
      lcaTool: z.string().max(200),
      lcaToolVersion: z.string().max(60),
      otherIndicatorsReported: z.boolean(),
      assumptions: z.object({ a4: text, a5: text, b4: text, c: text }).partial().strict(),
      qualifiedReviewer: z.string().max(200),
    })
    .partial()
    .strict(),
  'Mat 02': z
    .object({
      classifications: z.record(
        z.string().regex(/^\d+$/),
        z.object({ kind: z.enum(EPD_KINDS).nullable(), category: z.string().max(80).nullable(), reviewed: z.boolean(), installed: z.boolean(), note: z.string().max(1000) }).partial().strict()
      ),
      qualifiedReviewer: z.string().max(200),
    })
    .partial()
    .strict(),
  'Mat 03': z
    .object({
      timberPresent: z.enum(['yes', 'no', 'unknown']),
      noTimberScopeConfirmed: z.boolean(),
      procurementPlan: z.object({ exists: z.boolean(), stage: z.string().max(100), contractsReflect: z.boolean() }).partial().strict(),
      certificates: z
        .array(z.object({ product: z.string().max(200), scheme: z.string().max(200), holder: z.string().max(200).optional(), validUntil: z.string().max(20).optional(), reference: z.string().max(200).optional() }).strict())
        .max(200),
      qualifiedReviewer: z.string().max(200),
    })
    .partial()
    .strict(),
  'Mat 04': z
    .object({
      zones: z.array(z.object({ zone: z.string().max(200), risk: z.string().max(500), protection: z.string().max(1000) }).strict()).max(100),
      reviewerDecision: z.string().max(2000),
      qualifiedReviewer: z.string().max(200),
    })
    .partial()
    .strict(),
  'Mat 05': z
    .object({
      phases: z.record(z.enum(EFFICIENCY_PHASES), z.object({ objectives: text, options: text, decisions: text, results: text }).partial().strict()),
      structuralChange: z.boolean(),
      engineerApproved: z.boolean(),
      functionalEquivalenceConfirmed: z.boolean(),
      qualifiedReviewer: z.string().max(200),
    })
    .partial()
    .strict(),
};

const patchSchema = z
  .object({
    notApplicable: z.boolean().optional(),
    notApplicableReason: z.string().max(2000).nullable().optional(),
    expertReviewRequested: z.boolean().optional(),
    data: z.record(z.string(), z.unknown()).optional(),
  })
  .strict();

/** Declarations and structured answers of one issue. Never sets a credit or an official result. */
export const PATCH = handle(async (req: Request, { params }: Params) => {
  const p = await params;
  const issue = issueOf(p.code);
  const { user, project, ent, row } = await breeamRoute(Promise.resolve(p));
  const patch = parseBody(patchSchema, await req.json());
  if (patch.notApplicable && !(patch.notApplicableReason ?? '').trim()) throw new HttpError(400, 'Say why the issue does not apply');
  if (patch.data) patch.data = parseBody(dataSchemas[issue.code], patch.data);
  await updateIssue(row!.id, issue.code, patch, user.id);
  const ctx = await loadBreeam(project, row!, ent.allStages);
  await recordBreeamEvaluation(ctx, user.id);
  return NextResponse.json({ evaluation: ctx.overview.issues.find((i) => i.issueCode === issue.code) });
});
