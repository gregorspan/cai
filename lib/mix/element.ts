/**
 * Per-element material choice ("mix"): change the material of one building element (roof, wall,
 * door …) instead of switching the whole variant. Pure functions, no I/O; the database side is in
 * `./store.ts`.
 *
 * Elements are matched across variants by their tag (IfcElement.Tag = BOQ code before "/", e.g.
 * "P-STREHA" for "P-STREHA/1" … "P-STREHA/A"). The three hackathon variants share the tags, while
 * their GlobalIds differ.
 */

/** Note of version 1 of a variant created by this feature; marks it as a custom mix. */
export const CUSTOM_NOTE_PREFIX = 'Custom mix of';

export const isCustomMixNote = (note: string | null | undefined) => !!note && note.startsWith(CUSTOM_NOTE_PREFIX);

/** "P-STREHA/2" → "P-STREHA"; null when the code is empty. */
export function elementTagOf(code: string | null | undefined): string | null {
  const t = code?.split('/')[0]?.trim();
  return t ? t : null;
}

type LineRef = { id: number; code: string | null; ifcGlobalId: string | null };
type ElementRef = { globalId: string; tag: string | null };

/** Lines that belong to an element: same GlobalId, or same tag (code prefix). */
export function linesOfElement<L extends LineRef>(lines: L[], el: ElementRef): L[] {
  return lines.filter((l) => l.ifcGlobalId === el.globalId || (el.tag !== null && elementTagOf(l.code) === el.tag));
}

/** Lines with this tag (used to find the same element in another variant). */
export function linesWithTag<L extends LineRef>(lines: L[], tag: string): L[] {
  return lines.filter((l) => elementTagOf(l.code) === tag);
}

export type ElementChange =
  | { kind: 'buildup'; globalId: string; fromVariantId: number }
  | { kind: 'epd'; globalId: string; lineItemId: number; epd: EpdChoice };

export type EpdChoice =
  | { source: 'quarry'; quarryProductId: number }
  | { source: 'soda4lca'; externalId: string }
  | { source: 'epd'; epdId: number };

/** Short text for the version note, e.g. "P-STREHA: build-up as in C – les". */
export function changeNote(tag: string, change: ElementChange, detail: string): string {
  return change.kind === 'buildup' ? `${tag}: build-up as in ${detail}` : `${tag}: ${detail}`;
}

/** Name for the custom variant created from `baseName`. */
export const customName = (baseName: string) => `${baseName} – custom`;

/**
 * The lines of the new snapshot for a build-up swap: every line of the current snapshot except the
 * element's own, plus the donor element's lines re-pointed at this model's element.
 */
export function planBuildUp<C extends LineRef, D extends LineRef>(current: C[], donor: D[], el: ElementRef) {
  const removed = new Set(linesOfElement(current, el).map((l) => l.id));
  return {
    keep: current.filter((l) => !removed.has(l.id)),
    removed: [...removed],
    add: donor.map((l) => ({ ...l, ifcGlobalId: el.globalId })),
  };
}
