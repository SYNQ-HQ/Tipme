import type { MyTipRow } from '@tipme/contracts';

// When a tip lands in the redesigned dashboard (approved on the review board, 24 Dec 2026): which
// tips are new to this person, and whether they get the full moment or one quiet line. Pure
// functions; node --test reads this file.

/** The page of paid tips each check reads. */
export const ARRIVALS_LIMIT = 20;
/** Home counts as resting once nobody has touched it for this long. */
export const REST_MS = 5000;
/** How long the line stays. */
export const PILL_MS = 10_000;

/** The tips this browser has already told the person about. */
export interface SeenTips {
  /** Whose: another person signing in here starts afresh. */
  handle: string;
  ids: string[];
  /** Tips from before this are old, listed or not. Empty: the list was the whole of them. */
  since: string;
}

export const SEEN_KEY = 'tm-tips-seen';

export function parseSeen(
  saved: string | null,
  handle: string,
): SeenTips | null {
  try {
    const seen = JSON.parse(saved ?? 'null') as Partial<SeenTips> | null;
    return seen?.handle === handle &&
      Array.isArray(seen.ids) &&
      typeof seen.since === 'string'
      ? { handle, ids: seen.ids.map(String), since: seen.since }
      : null;
  } catch {
    return null;
  }
}

/** What to remember once the newest page of paid tips has been dealt with. */
export function seenFrom(
  handle: string,
  rows: readonly MyTipRow[],
  hasMore: boolean,
): SeenTips {
  return {
    handle,
    ids: rows.map((row) => row.tipId),
    since: hasMore ? (rows.at(-1)?.at ?? '') : '',
  };
}

/**
 * The paid tips the person hasn't been told about, newest first. Nothing remembered (a new browser)
 * is nothing new: an old tip is never announced as if it had just come.
 */
export function newTips(
  seen: SeenTips | null,
  rows: readonly MyTipRow[],
): MyTipRow[] {
  if (!seen) return [];
  const known = new Set(seen.ids);
  return rows.filter(
    (row) =>
      row.state === 'paid' && !known.has(row.tipId) && row.at >= seen.since,
  );
}

export type Place = 'hold' | 'moment' | 'line' | 'line-waiting';

/**
 * How a new tip is told. The full moment only on a resting Home; anywhere else one line, and over
 * an open sheet that line has no button, so nothing pulls the person away from a withdrawal.
 */
export function placeFor(now: {
  /** False in a background tab. */
  visible: boolean;
  /** The moment is already on the screen. */
  playing: boolean;
  sheetOpen: boolean;
  onHome: boolean;
  /** Since the last touch, key or scroll. */
  restedMs: number;
  /** "Money moments" in Settings, On this device. */
  momentsOn: boolean;
}): Place {
  if (!now.visible || now.playing) return 'hold';
  if (now.sheetOpen) return 'line-waiting';
  return now.onHome && now.momentsOn && now.restedMs >= REST_MS
    ? 'moment'
    : 'line';
}

export interface ArrivalWords {
  /** Null: private, hidden, or more tips than were read, so no figure can be given. */
  minor: bigint | null;
  from: string | null;
  note: string | null;
  /** Whose note it is, when several tips came. */
  noteFrom: string | null;
}

const nameOf = (tip: MyTipRow) => tip.supporterLabel ?? 'Anonymous';

const total = (tips: readonly MyTipRow[]) =>
  tips.reduce((sum, tip) => sum + BigInt(tip.netMinor), BigInt(0));

/** "3 people" only when three different names say so; else the tips are what can be counted. */
function crowd(tips: readonly MyTipRow[]): string {
  const names = new Set(tips.map((tip) => tip.supporterLabel));
  return !names.has(null) && names.size === tips.length
    ? `${tips.length} people`
    : `${tips.length} tips`;
}

/**
 * The moment's words. With details hidden in pop-ups (Settings) it says nothing but that a tip came;
 * with amounts hidden (the eye on Home) it keeps the name and note and drops the figure.
 */
export function momentWords(
  tips: readonly MyTipRow[],
  o: {
    detailsHidden: boolean;
    amountsHidden: boolean;
    away: boolean;
    more: boolean;
    first: boolean;
  },
): ArrivalWords {
  const [newest] = tips;
  if (o.detailsHidden || !newest)
    return { minor: null, from: null, note: null, noteFrom: null };
  const several = tips.length > 1;
  const noted = tips.find((tip) => tip.note);
  const when = o.away ? ' while you were away' : '';
  return {
    minor: o.amountsHidden || o.more ? null : total(tips),
    from: o.more
      ? `More than ${tips.length} tips${when}`
      : several
        ? `from ${crowd(tips)}${when}`
        : `from ${nameOf(newest)}${o.first ? '. Your first tip.' : ''}`,
    note: noted?.note ?? null,
    noteFrom: several && noted ? nameOf(noted) : null,
  };
}

/** The line's words: who (in bold), what, and the figure when it may be shown. */
export function lineWords(
  tips: readonly MyTipRow[],
  o: { detailsHidden: boolean; more: boolean },
): { who: string | null; rest: string; minor: bigint | null } {
  const [newest] = tips;
  const several = tips.length > 1;
  if (o.detailsHidden || !newest)
    return {
      who: null,
      rest: several ? 'You got new tips' : 'You got a new tip',
      minor: null,
    };
  if (o.more)
    return {
      who: null,
      rest: `You got more than ${tips.length} new tips`,
      minor: null,
    };
  if (!several)
    return { who: nameOf(newest), rest: 'tipped you', minor: total(tips) };
  const many = crowd(tips);
  return {
    who: null,
    rest: many.endsWith('people')
      ? `${many} tipped you`
      : `You got ${many}, together`,
    minor: total(tips),
  };
}
