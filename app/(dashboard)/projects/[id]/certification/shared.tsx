'use client';

import { Badge } from '@/components/carbon/ui';
import type { AssessmentStatus } from '@/lib/certification/types';

export const STATUS_UI: Record<AssessmentStatus, { label: string; tone: 'gray' | 'green' | 'amber' | 'red' | 'blue'; help: string }> = {
  NOT_ASSESSED: { label: 'not assessed', tone: 'gray', help: 'Nothing has been entered or checked yet.' },
  MISSING_DATA: { label: 'missing data', tone: 'amber', help: 'Required data or evidence is missing. A declaration alone is not evidence.' },
  EVIDENCE_SUBMITTED: { label: 'evidence submitted', tone: 'blue', help: 'Evidence was submitted but has not been verified.' },
  AUTO_CHECK_PASSED: { label: 'automated checks passed', tone: 'green', help: 'All implemented checks passed. Items marked for expert review still need confirmation.' },
  NOT_MET: { label: 'not met', tone: 'red', help: 'A check failed or a reviewer recorded that the requirement is not met.' },
  NEEDS_EXPERT_REVIEW: { label: 'needs expert review', tone: 'blue', help: 'A qualified person has to confirm this.' },
  NOT_APPLICABLE: { label: 'not applicable', tone: 'gray', help: 'Marked as not applicable, with a reason.' },
  OFFICIALLY_CONFIRMED: { label: 'officially confirmed', tone: 'green', help: 'An official certification decision was recorded as evidence.' },
};

export function StatusBadge({ status }: { status: AssessmentStatus }) {
  const s = STATUS_UI[status];
  return <Badge tone={s.tone} title={s.help}>{s.label}</Badge>;
}

export const OUTCOME_UI: Record<string, { label: string; cls: string }> = {
  pass: { label: '✓ passed', cls: 'text-green-700' },
  fail: { label: '✗ failed', cls: 'text-red-700' },
  missing: { label: '• missing', cls: 'text-amber-700' },
  pending: { label: '… waiting for review', cls: 'text-blue-700' },
  not_assessed: { label: '– not assessed', cls: 'text-gray-500' },
};

/** JSON request helper; throws with the server's error message. */
export async function api<T = unknown>(url: string, method: string, body?: unknown): Promise<T> {
  const res = await fetch(url, {
    method,
    ...(body instanceof FormData ? { body } : body !== undefined ? { headers: { 'content-type': 'application/json' }, body: JSON.stringify(body) } : {}),
  });
  const json = await res.json().catch(() => ({}));
  if (!res.ok) throw new Error((json as { error?: string }).error ?? `Request failed (${res.status})`);
  return json as T;
}

export const tCo2 = (kg: number) => `${(kg / 1000).toLocaleString('en', { maximumFractionDigits: 1 })} t CO₂e`;
