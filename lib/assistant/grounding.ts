/**
 * Number grounding for the assistant (issue #11). Pure, no I/O.
 *
 * Every number in an answer must come from a tool result, and every sentence with a number must
 * cite a line item, EPD or variant that a tool returned. The LLM never produces a value of its
 * own: an answer number is accepted only when it is a tool number as written, or that number
 * rounded to the decimals shown, or the same number in tonnes (kg ÷ 1000).
 */

/** Citation token the model writes, e.g. `[[line:42]]`, `[[epd:7]]`, `[[variant:3]]`. */
export const CITATION_RE = /\[\[(line|epd|variant):(\d+)\]\]/g;
export type RefKind = 'line' | 'epd' | 'variant';
export const refOf = (kind: RefKind, id: number) => `${kind}:${id}`;
const REF_VALUE_RE = /^(line|epd|variant):\d+$/;

export type AnswerNumber = { raw: string; value: number; decimals: number; index: number };

// A number not glued to a letter, digit or dot on its left (so "A1-A3", "m3", "CO2" and "v1.2"
// are not numbers). Thousands separators are commas ("12,345.6", as the UI formats them).
const NUMBER_RE = /(?<![\p{L}\p{N}_.])(\d{1,3}(?:,\d{3})+|\d+)(?:\.(\d+))?/gu;

function blank(text: string, re: RegExp): string {
  return text.replace(re, (m) => ' '.repeat(m.length));
}

/** Numbers written in a text, in order. Signs are ignored (values are compared by size). */
export function numbersInText(text: string): AnswerNumber[] {
  const out: AnswerNumber[] = [];
  for (const m of text.matchAll(NUMBER_RE)) {
    const int = m[1].replace(/,/g, '');
    const frac = m[2] ?? '';
    out.push({ raw: m[0], value: Number(frac ? `${int}.${frac}` : int), decimals: frac.length, index: m.index ?? 0 });
  }
  return out;
}

/** Numbers of an answer, without citation ids and markdown list markers ("1. ", "2) "). */
export function numbersInAnswer(text: string): AnswerNumber[] {
  return numbersInText(blank(blank(text, new RegExp(CITATION_RE.source, 'g')), /^[ \t]*\d+[.)](?=\s)/gm));
}

/** Every number in a tool result: numeric values and numbers written inside strings. */
export function numbersInValue(v: unknown, out: number[] = []): number[] {
  if (typeof v === 'number') {
    if (Number.isFinite(v)) out.push(Math.abs(v));
  } else if (typeof v === 'string') {
    for (const n of numbersInText(v)) out.push(n.value);
  } else if (Array.isArray(v)) {
    for (const x of v) numbersInValue(x, out);
  } else if (v && typeof v === 'object') {
    for (const x of Object.values(v)) numbersInValue(x, out);
  }
  return out;
}

/** Citation refs ("line:12") that appear anywhere in a tool result. */
export function refsInValue(v: unknown, out: Set<string> = new Set()): Set<string> {
  if (typeof v === 'string') {
    if (REF_VALUE_RE.test(v)) out.add(v);
  } else if (Array.isArray(v)) {
    for (const x of v) refsInValue(x, out);
  } else if (v && typeof v === 'object') {
    for (const x of Object.values(v)) refsInValue(x, out);
  }
  return out;
}

const EPS = 1e-9;

/**
 * Whether an answer number is a tool number: equal after rounding to the decimals shown, in kg
 * or in tonnes. A whole number with trailing zeros ("12,300") may be rounded to its last
 * significant digit, but must keep at least two significant digits ("100" does not match 140).
 */
export function isGrounded(n: Pick<AnswerNumber, 'value' | 'decimals'>, pool: number[]): boolean {
  const tolerances = [0.5 * 10 ** -n.decimals];
  if (n.decimals === 0) {
    for (let k = 1, v = n.value; v % 10 === 0 && v / 10 >= 10; k++, v /= 10) tolerances.push(0.5 * 10 ** k);
  }
  for (const t of pool) {
    for (const c of [t, t / 1000]) {
      for (const tol of tolerances) if (Math.abs(c - n.value) <= tol + EPS * Math.max(1, c)) return true;
    }
  }
  return false;
}

/** Sentences of an answer; a citation written right after the full stop belongs to the sentence before. */
export function sentences(text: string): string[] {
  const out: string[] = [];
  for (const line of text.split(/\n+/)) {
    for (const part of line.split(/(?<=[.!?])\s+/)) {
      const lead = /^(\s*\[\[(?:line|epd|variant):\d+\]\][\s,;.]*)+/.exec(part)?.[0];
      if (lead && out.length) {
        out[out.length - 1] += ` ${lead.trim()}`;
        const rest = part.slice(lead.length);
        if (rest.trim()) out.push(rest);
      } else if (part.trim()) out.push(part);
    }
  }
  return out;
}

export type GroundingReport = {
  ok: boolean;
  /** numbers in the answer that are in no tool result, as written */
  ungrounded: string[];
  /** sentences with a number but no citation */
  uncited: string[];
  /** citations to line items / EPDs / variants no tool returned */
  unknownRefs: string[];
};

/** Checks an answer against the tool results it was written from. */
export function checkGrounding(answer: string, toolResults: unknown[]): GroundingReport {
  const pool = numbersInValue(toolResults);
  const known = refsInValue(toolResults);
  const ungrounded = numbersInAnswer(answer)
    .filter((n) => !isGrounded(n, pool))
    .map((n) => n.raw);
  const cited = [...answer.matchAll(new RegExp(CITATION_RE.source, 'g'))].map((m) => `${m[1]}:${m[2]}`);
  const unknownRefs = [...new Set(cited.filter((r) => !known.has(r)))];
  const uncited = sentences(answer).filter((s) => numbersInAnswer(s).length > 0 && !new RegExp(CITATION_RE.source).test(s));
  return { ok: !ungrounded.length && !uncited.length && !unknownRefs.length, ungrounded: [...new Set(ungrounded)], uncited, unknownRefs };
}
