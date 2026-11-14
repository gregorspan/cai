import { NextResponse } from 'next/server';
import { BREEAM_CATALOG_VERSION, BREEAM_DISCLAIMER, BREEAM_SCHEME_NAME, ISSUES, SOURCES } from '@/lib/certification/breeam/catalog';
import { MAT02_RESEARCH_RULESET } from '@/lib/certification/breeam/mat02';

/** BREEAM International NC — Materials catalog: versions, issues, sources and rule provenance. Public, no project data. */
export async function GET() {
  return NextResponse.json({
    scheme: 'BREEAM_INTERNATIONAL_NC',
    versions: [{ version: '7.1', status: 'RULES_NOT_VERIFIED', categories: ['Materials'] }],
    name: BREEAM_SCHEME_NAME,
    catalogVersion: BREEAM_CATALOG_VERSION,
    disclaimer: BREEAM_DISCLAIMER,
    sources: Object.values(SOURCES),
    issues: ISSUES,
    researchRulesets: [MAT02_RESEARCH_RULESET],
  });
}
