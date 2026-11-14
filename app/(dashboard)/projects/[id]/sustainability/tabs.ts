/** Tabs of the sustainability page (plain module: used by the server page and the client). */
export const TABS = [
  { key: 'overview', label: 'Overview' },
  { key: 'taxonomy', label: 'EU Taxonomy' },
  { key: 'levels', label: 'Level(s)' },
  { key: 'neb', label: 'New European Bauhaus' },
  { key: 'energy', label: 'Energy' },
  { key: 'comfort', label: 'Comfort' },
  { key: 'circularity', label: 'Circularity' },
  { key: 'roadmap', label: '2050' },
] as const;
export type TabKey = (typeof TABS)[number]['key'];
