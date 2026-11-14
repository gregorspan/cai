import type { CertificationScheme, CertificationSystem } from '../types';
import { LEED_V5_BDC_NC } from './leed-v5-bdc-nc';

/**
 * Certification systems known to the app. Only systems with a verified catalog are available.
 * BREEAM and DGNB are listed so the architecture and UI show where they will plug in, but no
 * criteria, points or rules are defined for them: their official criteria have not been verified.
 * A future system adds its own catalog module (scheme, levels, criteria, evaluators) here; points
 * of different systems are never normalised into a shared score.
 */
export const SCHEMES: Record<string, CertificationScheme> = {
  [LEED_V5_BDC_NC.id]: LEED_V5_BDC_NC,
};

export const SYSTEMS: CertificationSystem[] = [
  { key: 'leed', name: 'LEED', available: true, schemes: [{ id: LEED_V5_BDC_NC.id, name: LEED_V5_BDC_NC.name, available: true }] },
  {
    key: 'breeam',
    name: 'BREEAM',
    available: false,
    unavailableReason: 'No full BREEAM scorecard: credit values are not verified for v7.1. A Materials readiness preview (Mat 01–05, no credits) is on the BREEAM Materials tab.',
    schemes: [{ id: 'breeam-nc', name: 'BREEAM New Construction', available: false }],
  },
  {
    key: 'dgnb',
    name: 'DGNB',
    available: false,
    unavailableReason: 'Not available yet: the DGNB New Construction criteria and scoring have not been verified for this app.',
    schemes: [{ id: 'dgnb-nc', name: 'DGNB New Construction', available: false }],
  },
];

export const DEFAULT_SCHEME_ID = LEED_V5_BDC_NC.id;

export function getScheme(id: string): CertificationScheme | null {
  return SCHEMES[id] ?? null;
}
