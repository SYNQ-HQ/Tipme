// The dashboard hints (owner, 15 Dec 2026; the hints board, .claude/hints-design-15dec): small
// tips beside each hidden move, each with one gentle nudge. A hint goes for good on this device
// once the person makes the move, or after it has been on screen on 3 visits. A visit is a browser
// session (a new tab, or the app opened again; board question 2, approved default), and it counts
// only if the hint was actually on screen. "Show tips again" (Settings, On this device) brings the
// dashboard's hints back from the start, or ends them all. The admin's (H14–H16) follow the same
// rules per staff device, with no switch (board question 8).
//
// Pure: the client store (components/dashboard-poster/hints.tsx) reads and writes the browser's
// storage and calls these. Relative imports only: node --test reads it.

export const HINTS_KEY = 'tm-dp-hints';
export const HINTS_SESSION_KEY = 'tm-dp-hints-s';
/** Visits a hint shows on before it goes by itself. */
export const HINT_VISITS = 3;

export const DASHBOARD_HINTS = [
  'H1',
  'H2',
  'H3',
  'H4',
  'H5',
  'H6',
  'H7',
  'H8',
  'H9',
  'H10',
  'H11',
  'H12',
  'H13',
] as const;
export const ADMIN_HINTS = ['H14', 'H15', 'H16'] as const;

export type HintId =
  (typeof DASHBOARD_HINTS)[number] | (typeof ADMIN_HINTS)[number];

const ALL: readonly string[] = [...DASHBOARD_HINTS, ...ADMIN_HINTS];
const isHintId = (value: unknown): value is HintId =>
  typeof value === 'string' && ALL.includes(value);

/** Per hint, kept in this browser: visits it was seen on, and whether it is done for good. */
export type HintRecord = { v: number; d: boolean };
export type HintStore = Partial<Record<HintId, HintRecord>>;

/** This session's part: the hints seen and nudged in it, and its one Everywhere hint. */
export type HintSession = {
  seen: Partial<Record<HintId, 1>>;
  nudged: Partial<Record<HintId, 1>>;
  g?: HintId;
};

export const EMPTY_SESSION: HintSession = Object.freeze({
  seen: Object.freeze({}),
  nudged: Object.freeze({}),
}) as HintSession;

/** The hints' words, from the board, word for word. H3, H7 and H16 have none (the page says it). */
export const HINT_WORDS = {
  H1: 'Hold the number to withdraw',
  H2: 'Tap the eye to hide your balance',
  H4: 'Drag a note around. Tap one to read it.',
  H4mouse: 'Drag a note around. Click one to read it.',
  H5: 'Grab a note and let go. It swings.',
  H6: 'Type an amount, or pick one below.',
  H8: 'Keep holding until the bar fills.',
  H9: 'Slap a sticker anywhere on the page.',
  H10: 'Drag it anywhere. Double-click it, or select it and press Delete, to peel it off.',
  H10touch:
    'Drag it anywhere. Drop it on “Drop here to remove” to peel it off.',
  H11: 'Tap for sound.',
  H12: 'Money moments can be turned off in Settings.',
  H13: 'Your cursor is a heart here. You can change it in Settings.',
  H14: 'Hold the word to change it.',
  H15: 'Hold to confirm. Letting go early does nothing.',
} as const;

export type HintMoveIcon =
  | 'hold'
  | 'eye'
  | 'coin'
  | 'note'
  | 'rope'
  | 'type'
  | 'circle'
  | 'bar'
  | 'sticker'
  | 'sound'
  | 'set'
  | 'wipe';

/** S2, Get help's "Hold, drag, throw." list: every hidden move, from the board. Always shown. */
export const HINT_MOVES: readonly {
  icon: HintMoveIcon;
  title: string;
  say: string;
}[] = [
  {
    icon: 'hold',
    title: 'Hold your balance',
    say: 'On Home, press and hold the big number to go to Withdraw. With a keyboard, select it and press Enter.',
  },
  {
    icon: 'eye',
    title: 'Hide your balance',
    say: 'Tap the eye next to “Your balance”. It stays hidden on this device until you tap it again.',
  },
  {
    icon: 'coin',
    title: 'Throw the coins',
    say: 'On Home, grab a coin in the pit and throw it. Scroll and the coins jump.',
  },
  {
    icon: 'note',
    title: 'Move the notes',
    say: 'Drag the notes on Home around. Tap one to read the tip.',
  },
  {
    icon: 'rope',
    title: 'Swing the notes on Tips',
    say: 'With a mouse, grab a hanging note and let go. It swings. On phones they sway as you scroll.',
  },
  {
    icon: 'type',
    title: 'Type how much',
    say: 'On Withdraw, type an amount, or pick 25%, 50% or All of it.',
  },
  {
    icon: 'circle',
    title: 'Or hold the circle',
    say: 'Hold the circle and let go at the amount you want. Hold again to change it.',
  },
  {
    icon: 'bar',
    title: 'Hold to send',
    say: 'To send, hold the bar until it fills. Letting go early cancels. With a keyboard, hold Space or Enter.',
  },
  {
    icon: 'sticker',
    title: 'Stickers',
    say: '“+ Sticker” slaps one on the page. Drag it anywhere. To peel one off, drop it on “Drop here to remove”, double-click it, or select it and press Delete.',
  },
  {
    icon: 'sound',
    title: 'Sound',
    say: 'Off until you tap the speaker at the top. Tap it again to mute.',
  },
  {
    icon: 'set',
    title: 'Moments, cursor and tips',
    say: 'Turn money moments, the heart cursor and these tips on or off in Settings, Notifications, On this device.',
  },
  {
    icon: 'wipe',
    title: 'Screen wipes',
    say: 'Screens change with a colour wipe. It stays off when your device asks for less motion.',
  },
];

const isObject = (value: unknown): value is Record<string, unknown> =>
  typeof value === 'object' && value !== null && !Array.isArray(value);

function parseJson(raw: string | null): unknown {
  if (!raw) return null;
  try {
    return JSON.parse(raw);
  } catch {
    return null;
  }
}

/** The kept store; anything broken reads as nothing seen. */
export function parseHintStore(raw: string | null): HintStore {
  const value = parseJson(raw);
  const store: HintStore = {};
  if (!isObject(value)) return store;
  for (const [id, record] of Object.entries(value)) {
    if (!isHintId(id) || !isObject(record)) continue;
    const v = Number.isInteger(record.v) ? Math.max(0, record.v as number) : 0;
    store[id] = { v, d: record.d === true };
  }
  return store;
}

/** This session's part; anything broken reads as a new session. */
export function parseHintSession(raw: string | null): HintSession {
  const value = parseJson(raw);
  if (!isObject(value)) return EMPTY_SESSION;
  const ids = (map: unknown) => {
    const out: Partial<Record<HintId, 1>> = {};
    if (isObject(map))
      for (const id of Object.keys(map)) if (isHintId(id)) out[id] = 1;
    return out;
  };
  const session: HintSession = {
    seen: ids(value.seen),
    nudged: ids(value.nudged),
  };
  if (isHintId(value.g)) session.g = value.g;
  if (
    !session.g &&
    !Object.keys(session.seen).length &&
    !Object.keys(session.nudged).length
  )
    return EMPTY_SESSION;
  return session;
}

const recordOf = (store: HintStore, id: HintId): HintRecord =>
  store[id] ?? { v: 0, d: false };

/**
 * Whether a hint may show: not done, and seen on fewer than 3 visits, or already seen in this one
 * (so it stays for the rest of its third visit).
 */
export function hintActive(
  store: HintStore,
  session: HintSession,
  id: HintId,
): boolean {
  const record = recordOf(store, id);
  if (record.d) return false;
  return record.v < HINT_VISITS || session.seen[id] === 1;
}

/** The hint came on screen: one more visit, once per session. Nothing for a done hint. */
export function countHintVisit(
  store: HintStore,
  session: HintSession,
  id: HintId,
): { store: HintStore; session: HintSession } {
  if (session.seen[id] === 1 || recordOf(store, id).d)
    return { store, session };
  const record = recordOf(store, id);
  return {
    store: { ...store, [id]: { v: record.v + 1, d: false } },
    session: { ...session, seen: { ...session.seen, [id]: 1 } },
  };
}

/** The person made the move: the hint is done for good on this device. */
export function markHintDone(store: HintStore, id: HintId): HintStore {
  const record = recordOf(store, id);
  if (record.d) return store;
  return { ...store, [id]: { v: record.v, d: true } };
}

/** Whether the hint's one nudge is still to play in this session. */
export function hintNudgeDue(
  store: HintStore,
  session: HintSession,
  id: HintId,
): boolean {
  return !recordOf(store, id).d && session.nudged[id] !== 1;
}

export function markHintNudged(session: HintSession, id: HintId): HintSession {
  if (session.nudged[id] === 1) return session;
  return { ...session, nudged: { ...session.nudged, [id]: 1 } };
}

/** "Show tips again" on: every dashboard hint from the start. The admin's are left as they are. */
export function resetHints(store: HintStore): HintStore {
  const out: HintStore = {};
  for (const id of ADMIN_HINTS) if (store[id]) out[id] = store[id];
  return out;
}

/** "Show tips again" off: every dashboard hint done now. */
export function retireHints(store: HintStore): HintStore {
  let out = store;
  for (const id of DASHBOARD_HINTS) out = markHintDone(out, id);
  return out;
}

/** Whether no dashboard hint is still to show (S1's switch reads off). */
export function allHintsDone(store: HintStore, session: HintSession): boolean {
  return DASHBOARD_HINTS.every((id) => !hintActive(store, session, id));
}

/**
 * The one "Everywhere" hint for this session (board question 7): in order + Sticker (H9), sound
 * (H11), heart cursor (H13), chosen once and kept for the session. H10 (move or peel) follows H9 in
 * the same session the moment the first sticker lands, and in later sessions while a sticker is on
 * the page. `stickers`: this screen has "+ Sticker" (not Withdraw). `heart`: the heart cursor shows
 * (mouse or pen, not reduced, not lite, Heart chosen).
 */
export function pickEverywhere(
  store: HintStore,
  session: HintSession,
  where: { stickers: boolean; hasSticker: boolean; heart: boolean },
): { id: HintId | null; session: HintSession } {
  const active = (id: HintId) => hintActive(store, session, id);
  const h10 =
    where.stickers &&
    where.hasSticker &&
    recordOf(store, 'H9').d &&
    active('H10');
  const g = session.g;
  if (g) {
    if (g === 'H9' && !active('H9')) return { id: h10 ? 'H10' : null, session };
    if (!active(g)) return { id: null, session };
    if ((g === 'H9' || g === 'H10') && !where.stickers)
      return { id: null, session };
    if (g === 'H10' && !h10) return { id: null, session };
    if (g === 'H13' && !where.heart) return { id: null, session };
    return { id: g, session };
  }
  const candidates: HintId[] = [];
  if (where.stickers && active('H9')) candidates.push('H9');
  if (h10) candidates.push('H10');
  if (active('H11')) candidates.push('H11');
  if (where.heart && active('H13')) candidates.push('H13');
  const id = candidates[0] ?? null;
  return { id, session: id ? { ...session, g: id } : session };
}
