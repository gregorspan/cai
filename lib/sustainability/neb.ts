/**
 * New European Bauhaus (#58): the three values Sustainable, Beautiful and Together and the three
 * working principles of the NEB Compass. Quantitative metrics (from the dashboard) and the user's
 * structured qualitative assessment are kept apart. No overall NEB score or compliance is produced.
 * Source: https://new-european-bauhaus.europa.eu/tools-and-resources/use-compass_en
 */
import { NEB_BEAUTIFUL_FIELDS, NEB_PRINCIPLE_FIELDS, NEB_TOGETHER_FIELDS, type FieldDef } from './fields';
import type { NebValue } from './inputs';
import type { Scenario } from './types';

export const NEB_SOURCE = 'New European Bauhaus Compass (European Commission): values beautiful, sustainable, together at three levels of ambition; working principles participatory process, multi-level engagement, transdisciplinary approach';

export const NEB_INFO: Record<NebValue, { title: string; text: string; fields: FieldDef[] }> = {
  sustainable: { title: 'Sustainable', text: 'From climate goals to circularity, zero pollution and biodiversity.', fields: [] },
  beautiful: { title: 'Beautiful', text: 'Quality of experience and style, beyond function: comfort, light, sound, materials and place.', fields: NEB_BEAUTIFUL_FIELDS },
  together: { title: 'Together', text: 'Inclusion and accessibility: valuing diversity, equality for all, affordability and access.', fields: NEB_TOGETHER_FIELDS },
};
export const NEB_PRINCIPLES = NEB_PRINCIPLE_FIELDS;

export type Qualitative = { key: string; label: string; level: number | null };

/** The qualitative ambition levels entered for a list of choice fields (null = not assessed). */
export function qualitative(s: Scenario, fields: FieldDef[]): Qualitative[] {
  return fields
    .filter((f) => f.kind === 'choice')
    .map((f) => {
      const raw = s.inputs.values[f.key];
      return { key: f.key, label: f.label, level: typeof raw === 'string' && /^[0-3]$/.test(raw) ? Number(raw) : null };
    });
}
