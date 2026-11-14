/**
 * All sustainability assessments of one scenario in one call. Pure: the page runs it in the
 * browser (instant recalculation while typing) and the API runs the same code on stored data.
 */
import { operationalAnnual } from '@/lib/calc/wholelife';
import { assessCircularity, type CircularityResult } from './circularity';
import { comfortIndicators, type ComfortIndicator } from './comfort';
import { assessLevels, studyPeriod, type LevelsIndicator } from './levels';
import { assessRoadmap, type RoadmapResult } from './roadmap';
import { assessTaxonomy, type TaxonomyResult } from './taxonomy';
import { envelopeSummary } from './thermal';
import type { ProjectContext, Scenario } from './types';

export type Assessment = {
  scenario: Scenario;
  taxonomy: TaxonomyResult;
  levels: LevelsIndicator[];
  circularity: CircularityResult;
  comfort: ComfortIndicator[];
  envelope: ReturnType<typeof envelopeSummary>;
  roadmap: RoadmapResult;
  /** B6 kg CO₂e per year from the entered energy, null when none entered or a factor is missing */
  operationalKg: number | null;
};

export function assessScenario(project: ProjectContext, s: Scenario, startYear: number): Assessment {
  const op = operationalAnnual(s.energy);
  return {
    scenario: s,
    taxonomy: assessTaxonomy(project, s),
    levels: assessLevels(project, s),
    circularity: assessCircularity(s, studyPeriod(project)),
    comfort: comfortIndicators(s),
    envelope: envelopeSummary(s.buildUps, s.inputs.lambdas),
    roadmap: assessRoadmap(s, project, startYear),
    operationalKg: s.energy.length && op.rows.every((r) => r.factor !== null) ? op.rows.reduce((a, r) => a + (r.kg ?? 0), 0) : null,
  };
}
