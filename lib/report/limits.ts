/**
 * Extension point for national limit values (#12). Under the recast EPBD (EU 2024/1275) member
 * states publish a method and limit values for life-cycle GWP; Slovenia has not published its
 * method or limits yet. When it does, add a `LimitTemplate` here (e.g. `SI_EPBD_2030`) and pass
 * it to `buildReport({ limitTemplate })`; the report then shows the check next to the results.
 *
 * No limit values are defined in this file on purpose: inventing them would make the pass/fail
 * look official. `LIMIT_TEMPLATES` stays empty until a published source exists.
 */
import type { ReportModel } from './model';

export type LimitCheck = {
  templateId: string;
  label: string;
  /** where the method and limit values are published */
  source: string;
  /** compared value and limit, in the template's unit (e.g. kg CO2e/m²·a) */
  value: number | null;
  limit: number;
  unit: string;
  /** null when the value cannot be compared (e.g. no floor area) */
  pass: boolean | null;
  notes: string[];
};

export type LimitTemplate = {
  id: string;
  country: string;
  label: string;
  source: string;
  /** Pure: compares the report's results with the template's limit. */
  check: (report: Omit<ReportModel, 'limitCheck'>) => LimitCheck;
};

/** Published national templates. Empty: no national method or limit value is published yet. */
export const LIMIT_TEMPLATES: readonly LimitTemplate[] = [];

export function findLimitTemplate(id: string | null | undefined): LimitTemplate | null {
  return LIMIT_TEMPLATES.find((t) => t.id === id) ?? null;
}
