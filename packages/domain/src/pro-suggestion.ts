/*
 * Which suggestion Home shows, if any (approved 31 Dec 2026, board batch 42). One card at a time, from
 * what someone already does, and the free thing first. The website and the app both show what this
 * says; a more important notice on Home still wins over it there.
 */

export const SUGGESTION_KINDS = [
  'first_code',
  'saving',
  'more_codes',
  'style',
] as const;
export type SuggestionKind = (typeof SUGGESTION_KINDS)[number];

/** Tips before the first suggestion, and before a code or a style is worth mentioning. */
const ENOUGH = 3;
/** "The last 30 days": today and the 29 before it, as campaigns count them. */
export const SUGGESTION_DAYS = 30;
/** How long "Not now" lasts. */
export const SUGGESTION_REST_MS = SUGGESTION_DAYS * 86_400_000;

export type Suggestion =
  | { kind: 'first_code'; daysTipped: number; days: number }
  /** What Pro would have left them last month after its price, and what they were tipped. */
  | { kind: 'saving'; savedMinor: bigint; tipsMinor: bigint }
  | { kind: 'more_codes'; code: string; tips: number; of: number }
  | { kind: 'style'; style: string; times: number };

export interface SuggestionFacts {
  onPro: boolean;
  /** Pro has a price and can be bought where this is asked. */
  canGetPro: boolean;
  /** Paid tips, all time; and the last 30 days' days with one, and count. */
  tipsEver: number;
  daysTipped: number;
  tips30: number;
  /** Running codes, with their tips in the last 30 days, and how many the plan allows. */
  codes: readonly { name: string; tips: number }[];
  codeLimit: number;
  /** They made one before, even if it's stopped now: "your first one" would be wrong. */
  hadCode: boolean;
  /** Pro styles tried lately, each at most once a day. */
  styles: readonly { style: string; times: number }[];
  /** Null when it can't be worked out. `savedMinor` is after Pro's price: it can be below nothing. */
  lastMonth: { savedMinor: bigint; tipsMinor: bigint } | null;
  /** Kinds they said "Not now" to, the longest ago first. */
  refused: readonly SuggestionKind[];
  restsUntil: Date | null;
}

const most = <T>(items: readonly T[], of: (item: T) => number): T | null =>
  items.reduce<T | null>(
    (best, item) => (best === null || of(item) > of(best) ? item : best),
    null,
  );

function suggestionOf(
  kind: SuggestionKind,
  facts: SuggestionFacts,
): Suggestion | null {
  if (kind === 'first_code')
    return !facts.hadCode && facts.daysTipped >= ENOUGH
      ? { kind, daysTipped: facts.daysTipped, days: SUGGESTION_DAYS }
      : null;
  if (!facts.canGetPro) return null;
  if (kind === 'saving')
    return facts.lastMonth && facts.lastMonth.savedMinor > 0n
      ? { kind, ...facts.lastMonth }
      : null;
  if (kind === 'more_codes') {
    const best = most(facts.codes, (code) => code.tips);
    return best && best.tips >= ENOUGH && facts.codes.length >= facts.codeLimit
      ? { kind, code: best.name, tips: best.tips, of: facts.tips30 }
      : null;
  }
  const best = most(facts.styles, (tried) => tried.times);
  return best && best.times >= ENOUGH ? { kind, ...best } : null;
}

export function proSuggestion(
  facts: SuggestionFacts,
  now: Date,
): Suggestion | null {
  if (facts.onPro || facts.tipsEver < ENOUGH) return null;
  if (facts.restsUntil && facts.restsUntil > now) return null;
  // Said "Not now" to once: behind everything they haven't seen, so one card never blocks the rest.
  const order = [
    ...SUGGESTION_KINDS.filter((kind) => !facts.refused.includes(kind)),
    ...facts.refused,
  ];
  for (const kind of order) {
    const card = suggestionOf(kind, facts);
    if (card) return card;
  }
  return null;
}

/** The whole Lagos month before a Lagos date. Null for a malformed one. */
export function lastMonthOf(
  today: string,
): { from: string; to: string } | null {
  if (!/^\d{4}-\d{2}-\d{2}$/.test(today)) return null;
  const [year, month] = today.split('-').map(Number) as [number, number];
  const day = (date: Date) => date.toISOString().slice(0, 10);
  return {
    from: day(new Date(Date.UTC(year, month - 2, 1))),
    to: day(new Date(Date.UTC(year, month - 1, 0))),
  };
}
