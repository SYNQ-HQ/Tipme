import type { ActivityRow } from '@tipme/contracts';
import { formatNaira as naira } from './demo-amount.ts';
import { moneyTotalMinor, type MoneySummary } from './money-words.ts';

/** What the poster Home shows, from the first matching rule in posterHomeState(). */
export type PosterHomeState =
  'loading' | 'failed' | 'new' | 'empty' | 'no_bank' | 'check' | 'ready';

/** Where the person's "hide my balance" choice is kept in this browser. */
export const HIDE_BALANCE_KEY = 'tm-hide-balance';

/** The amounts that make up the balance Home shows. */
export type ShownBalance = MoneySummary;

/**
 * The balance Home shows: the one total (flow fixes #9), the same as Withdraw's top figure:
 * arriving, kept, ready and on hold. Only part of it may be withdrawable now (withdrawableNow),
 * which decides the hold and the ready line, not this.
 */
export function shownBalanceMinor(summary: ShownBalance): string {
  return moneyTotalMinor(summary);
}

type HomeSummary = ShownBalance;

/**
 * What the balance's story is from the summary and activity alone, before the withdrawal quote
 * answers: so the number, its notes, the sentence and the stamps show at once, and only the pills
 * and the hold wait for the quote. "New" is today's Home's first day: no activity at all and
 * nothing shown or being checked. It never counts tips in the activity, which is only the newest 10
 * rows of tips and withdrawals mixed (ten withdrawals since the last tip would read as new).
 */
export function posterCopyState(input: {
  summary: HomeSummary | null;
  /** Rows in /v1/me/activity; null while not read. */
  activityCount: number | null;
}): 'loading' | 'new' | 'empty' | 'ready' {
  if (!input.summary || input.activityCount === null) return 'loading';
  const shown = shownBalanceMinor(input.summary);
  if (
    input.activityCount === 0 &&
    shown === '0' &&
    BigInt(input.summary.confirmingMinor) === BigInt(0)
  )
    return 'new';
  // Empty only when nothing at all is shown: money TipMe holds for them is never "empty".
  return shown === '0' ? 'empty' : 'ready';
}

/** The first matching rule wins. Everything but 'failed' waits for the withdrawal quote. */
export function posterHomeState(input: {
  summary: HomeSummary | null;
  failed: boolean;
  /** Rows in /v1/me/activity; null while not read. */
  activityCount: number | null;
  hasBank: boolean;
  needsCheck: boolean;
  /** The withdrawal quote answered or failed. Until then, whether a bank is saved isn't known. */
  quoteSettled: boolean;
  withdrawable: bigint;
}): PosterHomeState {
  if (input.failed) return 'failed';
  if (!input.summary || !input.quoteSettled) return 'loading';
  const story = posterCopyState(input);
  if (story === 'new') return 'new';
  if (input.needsCheck) return 'check';
  if (!input.hasBank) return 'no_bank';
  return story === 'empty' ? 'empty' : 'ready';
}

/**
 * Home's read of the latest notes: `read` with what can be shown (none when the person has no
 * notes), `unshown` when they have notes but none could be shown (hidden or unreadable), or `failed`.
 */
export type LatestNotesRead<Note = unknown> =
  { state: 'read'; notes: Note[] } | { state: 'unshown' } | { state: 'failed' };

/**
 * What the notes pile shows. The "Your first note will land here." placeholder only for a new
 * account or a person the read showed has no notes: never after a failed read, which would tell
 * someone with notes that they have none.
 */
export function notesPile(
  state: PosterHomeState,
  read: LatestNotesRead | null,
): 'notes' | 'placeholder' | 'nothing' {
  if (read?.state === 'read' && read.notes.length > 0) return 'notes';
  if (state === 'new' || read?.state === 'read') return 'placeholder';
  return 'nothing';
}

/** The hold-to-withdraw control is live only when ready and something can go now. */
export function canHold(state: PosterHomeState, withdrawable: bigint): boolean {
  return state === 'ready' && withdrawable > BigInt(0);
}

/**
 * The first pill (flow fixes #21): the visible Withdraw pill is the main way to withdraw, and
 * holding the number only an extra, so it is Withdraw in every state the hold can be live in.
 * Without a bank it adds one; with a reason (offline) it waits and says why.
 */
export function withdrawPill(
  state: PosterHomeState,
  withdrawReason: string | null,
): 'add-bank' | 'disabled' | 'withdraw' {
  if (state === 'no_bank') return 'add-bank';
  return withdrawReason ? 'disabled' : 'withdraw';
}

/** Said on the Withdraw pill while the browser is offline. */
export const OFFLINE_WITHDRAW = 'Withdraw when you’re back online';

/**
 * What the money controls may do. Offline nothing can be read or sent, so the hold is off and the
 * Withdraw pill is disabled with a reason; online it is canHold's rule and no reason.
 */
export function moneyActions(input: {
  online: boolean;
  state: PosterHomeState;
  withdrawable: bigint;
}): { holdable: boolean; withdrawReason: string | null } {
  if (!input.online)
    return { holdable: false, withdrawReason: OFFLINE_WITHDRAW };
  return {
    holdable: canHold(input.state, input.withdrawable),
    withdrawReason: null,
  };
}

const lagosHour = new Intl.DateTimeFormat('en-GB', {
  timeZone: 'Africa/Lagos',
  hour: 'numeric',
  hourCycle: 'h23',
});

export function greeting(firstName: string, now: Date): string {
  const hour = Number(lagosHour.format(now));
  const part = hour < 12 ? 'morning' : hour < 17 ? 'afternoon' : 'evening';
  return `Good ${part}, ${firstName}.`;
}

/** 100% less `bps`, to two decimals with trailing zeros trimmed: exact, so it never overstates. */
function percent(bps: number): string {
  const keep = 10000 - Math.round(bps);
  const whole = Math.floor(keep / 100);
  const cents = String(keep % 100)
    .padStart(2, '0')
    .replace(/0+$/, '');
  return cents ? `${whole}.${cents}` : String(whole);
}

/** The chip under the greeting: what the person keeps of a tip. Null (no chip) without rates. */
export function keepLine(
  plan: 'free' | 'pro',
  rates: { freeBps: number; proBps: number } | null,
): string | null {
  if (!rates) return null;
  if (plan === 'pro')
    return `TipMe Pro · You keep ${percent(rates.proBps)}% of every tip`;
  return `You keep ${percent(rates.freeBps)}% of every tip`;
}

/** The chip on a special date (the reference's, word for word). */
export const SPECIAL_CHIPS = {
  festive: 'Festive season · Thank the people who made your year',
  valentine: 'Valentine’s Day · Someone might send a little love',
  independence: 'Happy Independence Day, Nigeria',
} as const;

/**
 * The chip above the greeting: an offline page first, then a special date. While TipMe covers the
 * fee on new tips the "You keep N%" line isn't true, so there is no chip (the fee-waiver slip says
 * what is).
 */
export function chipLine(input: {
  offline: boolean;
  special: keyof typeof SPECIAL_CHIPS | null;
  waiverOn: boolean;
  keep: string | null;
}): string | null {
  if (input.offline) return 'Your page is offline';
  if (input.special) return SPECIAL_CHIPS[input.special];
  if (input.waiverOn) return null;
  return input.keep;
}

/** How many rows /v1/me/activity answers with: its newest ten tips and withdrawals. */
export const ACTIVITY_PAGE = 10;

const lagosDate = new Intl.DateTimeFormat('en-CA', {
  timeZone: 'Africa/Lagos',
  year: 'numeric',
  month: '2-digit',
  day: '2-digit',
});

/**
 * Today's paid tips (Lagos dates), from the activity's newest rows. Null when every row of a full
 * page is from today: there may be more today than the page holds, so no count is said (Flag F6).
 */
export function todayTipCount(
  rows: Pick<ActivityRow, 'kind' | 'state' | 'at'>[],
  now: Date,
): number | null {
  const today = lagosDate.format(now);
  const isToday = (at: string) => lagosDate.format(new Date(at)) === today;
  const oldest = rows.at(-1);
  if (rows.length >= ACTIVITY_PAGE && oldest && isToday(oldest.at)) return null;
  return rows.filter(
    (row) => row.kind === 'tip' && row.state === 'paid' && isToday(row.at),
  ).length;
}

/** The latest note as the sentence quotes it: trimmed, and cut at 60 characters. */
export function latestNoteSnippet(note: string): string {
  const text = note.trim();
  const chars = Array.from(text);
  return chars.length > 60 ? `${chars.slice(0, 59).join('')}…` : text;
}

const tipsWord = (n: number) => `${n} ${n === 1 ? 'tip' : 'tips'}`;

/** The sentence under the number (the reference's loudHero `say`). */
export function todaySentence(
  state: PosterHomeState | 'new' | 'empty' | 'ready',
  input: {
    todayMinor: string;
    weekMinor: string;
    /** Today's paid tips; null when not known (todayTipCount). */
    tipsToday: number | null;
    latestNote: string | null;
  },
): { text: string; highlight: string | null } {
  if (state === 'new')
    return {
      text: 'Share your link. Your first tip lands right here.',
      highlight: 'first tip',
    };
  const n = input.tipsToday;
  if (n !== null && n >= 1) {
    const count = tipsWord(n);
    if (input.latestNote)
      return {
        text: `${count} today. The latest note: “${latestNoteSnippet(input.latestNote)}”`,
        highlight: count,
      };
    return {
      text: `${count} today, and ${naira(input.weekMinor)} this week.`,
      highlight: count,
    };
  }
  if (n === null && BigInt(input.todayMinor) > BigInt(0)) {
    const amount = naira(input.todayMinor);
    return { text: `${amount} came in today.`, highlight: amount };
  }
  const week = naira(input.weekMinor);
  return { text: `Quiet day so far. ${week} this week.`, highlight: week };
}

/** Said under the number when there is nothing in the balance (the reference's .lholdhint). */
export function emptyHint(
  story: PosterHomeState | 'new' | 'empty' | 'ready',
): string | null {
  return story === 'empty' ? 'Your balance is empty.' : null;
}

/** Where the three notes hang in the pile, and their tilt (the reference's loudHero). */
export const NOTE_SPOTS = [
  { x: '0%', y: '0px', r: -5 },
  { x: '26%', y: '136px', r: 4 },
  { x: '4%', y: '280px', r: -2 },
] as const;

const lagosTime = new Intl.DateTimeFormat('en-GB', {
  timeZone: 'Africa/Lagos',
  hour: '2-digit',
  minute: '2-digit',
  hourCycle: 'h23',
});
const lagosDayMonth = new Intl.DateTimeFormat('en-GB', {
  timeZone: 'Africa/Lagos',
  day: 'numeric',
  month: 'short',
});
const DAY_MS = 86_400_000;

/** Days between two Lagos calendar dates (YYYY-MM-DD). */
const lagosDayNumber = (d: Date) =>
  Date.parse(`${lagosDate.format(d)}T00:00:00Z`) / DAY_MS;

/**
 * When a note came, as the reference's when(): "Just now", "N min ago", "Today, 13:03",
 * "Yesterday, 11:10", else "11 Dec, 09:49" (24-hour, Lagos).
 */
export function noteWhen(atIso: string, now: Date): string {
  const at = new Date(atIso);
  const days = lagosDayNumber(now) - lagosDayNumber(at);
  const time = lagosTime.format(at);
  if (days === 0) {
    const minutes = Math.round((now.getTime() - at.getTime()) / 60_000);
    if (minutes < 60) return minutes <= 1 ? 'Just now' : `${minutes} min ago`;
    return `Today, ${time}`;
  }
  if (days === 1) return `Yesterday, ${time}`;
  return `${lagosDayMonth.format(at)}, ${time}`;
}

/** The tape's facts: the 12 newest paid tips, "₦2,000 from Ifeanyi". */
export function tapeItems(
  rows: ActivityRow[],
): { id: string; amount: string; who: string }[] {
  return rows
    .filter(
      (row) =>
        row.kind === 'tip' &&
        row.state === 'paid' &&
        /^-?\d+$/.test(row.amountMinor),
    )
    .slice(0, 12)
    .map((row) => ({
      id: row.id,
      amount: naira(row.amountMinor),
      who: row.supporterLabel ?? 'Anonymous supporter',
    }));
}

/** The tape for a new account, with no tips yet (the reference's; "A little tip" in bold). */
export const NEW_TAPE = [
  'Share your link',
  'Put your QR where people can see it',
  'A little tip goes a long way',
] as const;

/**
 * An offline page (audit #17, owner 17 Dec 2026): nothing on Home asks to share a link nobody can
 * tip on. Said instead of "Share your link." on a new page, on both Homes.
 */
export const OFFLINE_PROMPT = 'Put your page online to start getting tips.';

/**
 * The offline pill. No read says whether a page was ever online (a welcome skip leaves it never
 * online), so it never says "back online".
 */
export const PUT_ONLINE = 'Put my page online';

/** The new page's tape: offline, its share lines give way to going online. */
export function newTape(offline: boolean): readonly string[] {
  return offline ? ['Put your page online', NEW_TAPE[2]] : NEW_TAPE;
}

export type BankTodoPlace = 'top' | 'reminders';

/**
 * Where the add-bank to-do is drawn for this visit, decided once at the first paint of the Home
 * content (owner, 17 Dec 2026). On a phone it leads (under the greeting) only if it was already
 * known when the content first painted; one that arrives later waits in Reminders, so nothing
 * above the content is pushed down. Before the content paints, or if it never does (a failed or
 * unreadable summary), and on wider screens, it is in Reminders: so it is always drawn in exactly
 * one place. `todoKnownAtFirstPaint` is null until the content first paints.
 */
export function bankTodoPlacement(input: {
  phone: boolean;
  contentShown: boolean;
  todoKnownAtFirstPaint: boolean | null;
}): BankTodoPlace {
  return input.phone && input.contentShown && input.todoKnownAtFirstPaint
    ? 'top'
    : 'reminders';
}

/** The reminders split by that placement: the add-bank item alone goes on top, never in both. */
export function splitBankTodo<T extends { id: string }>(
  reminders: readonly T[],
  place: BankTodoPlace,
): { top: T | null; rest: T[] } {
  const top =
    place === 'top'
      ? (reminders.find((item) => item.id === 'add_bank') ?? null)
      : null;
  return { top, rest: reminders.filter((item) => item !== top) };
}
