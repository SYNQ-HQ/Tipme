import type {
  AppEarningsView,
  AppFeeLine,
  AppFeeLineState,
} from '@tipme/contracts';
import type { TagTone } from './developer-words.ts';

// Public API step 9 (boards F2 and F4): App earnings in words. Amounts stay in kobo strings; the
// screens draw them in the money face.

export type EarningsState = 'closed' | 'empty' | 'below' | 'held' | 'balance';

/** Which F2 board state the view is. */
export function earningsState(view: AppEarningsView): EarningsState {
  if (!view.open && view.latest.length === 0 && view.balanceMinor === '0')
    return 'closed';
  if (view.belowZero) return 'below';
  if (view.latest.length === 0 && view.balanceMinor === '0') return 'empty';
  if (view.held) return 'held';
  return 'balance';
}

const TAGS: Record<AppFeeLineState, { tone: TagTone | ''; text: string }> = {
  ready: { tone: 'ok', text: 'Ready' },
  waiting: { tone: '', text: 'Waiting' },
  held: { tone: 'warn', text: 'Held' },
  refunded: { tone: 'warn', text: 'Refunded · fee kept' },
  charged_back: { tone: 'bad', text: 'Chargeback · fee taken back' },
};

/** F4's state tag. */
export const feeLineState = (state: AppFeeLineState) => TAGS[state];

/** What the app gets on a line, without its sign; `minus` for a chargeback taken back. */
export function feeLineNet(line: AppFeeLine): {
  minor: string;
  minus: boolean;
} {
  const minus = line.netMinor.startsWith('-');
  return { minor: minus ? line.netMinor.slice(1) : line.netMinor, minus };
}

const lagosDay = (date: Date) =>
  date.toLocaleDateString('en-CA', { timeZone: 'Africa/Lagos' });
const lagosTime = (date: Date) =>
  date.toLocaleTimeString('en-GB', {
    timeZone: 'Africa/Lagos',
    hour: '2-digit',
    minute: '2-digit',
  });

/** "Today, 09:12", "Yesterday, 19:05" or "17 Dec, 12:30", Lagos time (the board's When). */
export function feeLineWhen(iso: string, now: Date = new Date()): string {
  const at = new Date(iso);
  const day = lagosDay(at);
  if (day === lagosDay(now)) return `Today, ${lagosTime(at)}`;
  if (day === lagosDay(new Date(now.getTime() - 86_400_000)))
    return `Yesterday, ${lagosTime(at)}`;
  const date = at.toLocaleDateString('en-GB', {
    timeZone: 'Africa/Lagos',
    day: 'numeric',
    month: 'short',
  });
  return `${date}, ${lagosTime(at)}`;
}
