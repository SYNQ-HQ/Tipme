// The redesigned Home's choices as pure functions (approved on the review board, 24 Dec 2026): the
// one main action, the one line under the balance, and the one notice. Every figure is the API's or
// money-words.ts's. Relative imports only: node --test reads this file.
import type {
  ActivityRow,
  CollectBankState,
  DashboardSummary,
  MyProfile,
  MyTipRow,
} from '@tipme/contracts';
import { dateOf } from './lagos-time.ts';
import type { MoneyBreakdown } from './money-words.ts';
import { isPaymentAttention, type AttentionItem } from './owner-attention.ts';
import { BACK } from './redesign-withdraw.ts';
import { resetSetupSteps } from './reset-setup.ts';
import type { WithdrawState } from './withdraw-state.ts';

/** The bank tips are paid to: none yet, being checked, or saved. */
export type BankState = 'missing' | 'checking' | 'ready';

export type HomeAction = 'withdraw' | 'share' | 'bank' | 'qr' | 'page' | 'live';

/**
 * A direct page's bank, from what Withdraw answered. Null when the answer is about something else (a
 * pause, a setup still to finish, a balance we couldn't check): then nothing is said about the bank,
 * where Home used to tick "Add your bank" (28 Dec 2026).
 */
export function directBank(kind: WithdrawState['kind']): BankState | null {
  switch (kind) {
    case 'no_destination':
      return 'missing';
    case 'destination_pending':
      return 'checking';
    case 'ready':
    case 'needs_check':
      return 'ready';
    default:
      return null;
  }
}

/** You collect, with no bank to send to (or one that has to be added again). */
export const bankMissing = (collect: {
  readdBank: boolean;
  bank: unknown;
  verified: boolean;
}): boolean => collect.readdBank || (!collect.bank && !collect.verified);

/**
 * The buttons under the balance: one main action, then the rest. An offline page is never asked to
 * share a link nobody can tip on (owner, 17 Dec 2026): a new one is asked to go live instead, and a
 * page with tips has that in its notice.
 */
export function homeActions(input: {
  /** No tips yet. */
  first: boolean;
  pageOffline: boolean;
  bank: BankState | null;
  /** Something can be withdrawn now, after the transfer fee. */
  withdrawable: boolean;
  /** Withdraw waits for "Check again", so it stays the main action, disabled. */
  needsCheck: boolean;
}): { main: HomeAction; rest: HomeAction[] } {
  const missing = input.bank === 'missing';
  if (input.first)
    return {
      main: input.pageOffline ? 'live' : 'share',
      rest: ['qr', 'page', missing ? 'bank' : 'withdraw'],
    };
  const share: HomeAction[] = input.pageOffline ? [] : ['share'];
  if (missing) return { main: 'bank', rest: [...share, 'qr', 'page'] };
  if (input.withdrawable || input.needsCheck || input.pageOffline)
    return { main: 'withdraw', rest: [...share, 'qr', 'page'] };
  return { main: 'share', rest: ['withdraw', 'qr', 'page'] };
}

type Out = Pick<ActivityRow, 'id' | 'at' | 'amountMinor' | 'state'>;

export type HomeLine =
  | { kind: 'check-again' }
  | { kind: 'way' | 'leaving' | 'review'; minor: string; id: string }
  | { kind: 'tip-checking'; minor: string }
  | { kind: 'bank-checking' }
  | { kind: 'kept' }
  /** Part can go now; the rest by `restAt`, only when all of it is known to be ready then. */
  | { kind: 'part'; minor: string; restAt: string | null }
  | { kind: 'none-ready'; at: string | null }
  | { kind: 'empty'; withdrawn: boolean }
  | { kind: 'ready'; todayMinor: string | null };

const MOVING: Record<string, 'way' | 'leaving' | 'review'> = {
  requested: 'leaving',
  processing: 'way',
  in_review: 'review',
};

/** The one line under the balance, the first that is true. Null: say nothing rather than guess. */
export function homeLine(input: {
  summary: Pick<
    DashboardSummary,
    'confirmingMinor' | 'keptMinor' | 'today' | 'arrivingReadyAt'
  >;
  money: Pick<
    MoneyBreakdown,
    'totalMinor' | 'readyLine' | 'readyMinor' | 'readyByLine' | 'parts'
  >;
  /** Withdrawals in the newest activity, newest first. */
  withdrawals: readonly Out[];
  needsCheck: boolean;
  bank: BankState | null;
  /** The notice about a failed withdrawal is on screen, and says where the money is. */
  failedShown: boolean;
}): HomeLine | null {
  const { summary, money, withdrawals } = input;
  if (input.failedShown) return null;
  if (input.needsCheck) return { kind: 'check-again' };
  const moving = withdrawals.find((row) => MOVING[row.state]);
  const how = moving && MOVING[moving.state];
  if (moving && how)
    return { kind: how, minor: moving.amountMinor, id: moving.id };
  if (BigInt(summary.confirmingMinor) > BigInt(0))
    return { kind: 'tip-checking', minor: summary.confirmingMinor };
  if (input.bank === 'checking') return { kind: 'bank-checking' };
  if (input.bank === 'missing')
    return BigInt(summary.keptMinor) > BigInt(0) ? { kind: 'kept' } : null;
  if (BigInt(money.totalMinor) === BigInt(0))
    return {
      kind: 'empty',
      withdrawn: withdrawals.some((row) => row.state === 'sent'),
    };
  if (!money.readyMinor)
    return money.readyLine
      ? {
          kind: 'none-ready',
          at: money.readyByLine ? summary.arrivingReadyAt : null,
        }
      : null;
  if (BigInt(money.readyMinor) >= BigInt(money.totalMinor))
    return {
      kind: 'ready',
      todayMinor: BigInt(summary.today) > BigInt(0) ? summary.today : null,
    };
  const onlyArriving = money.parts.every(
    (part) => part.key === 'arriving' || part.key === 'ready',
  );
  return {
    kind: 'part',
    minor: money.readyMinor,
    restAt: money.readyByLine && onlyArriving ? summary.arrivingReadyAt : null,
  };
}

export type HomeNotice = {
  id: string;
  title: string;
  body: string;
  /** Said before the title ("₦19,950 didn’t reach your bank"), or inside the dispute's body. */
  minor?: string;
  action?: { href: string; label: string };
  /** The action is done over Home: Withdraw's own steps, or one withdrawal. */
  money?: { follow: string | null };
  /** Something went wrong or stopped: read out at once. */
  urgent?: boolean;
};

const WITHDRAW = '/dashboard/withdraw';
const WEEK_MS = 7 * 86_400_000;

/**
 * Everything Home has to say, most serious first. Home shows the first as its notice and the others
 * as rows under "For your account", so none is lost (a money notice may never be).
 */
export function homeNotices(input: {
  withdrawals: readonly Out[];
  attention: readonly AttentionItem[] | null;
  /** No tips yet: the setup list already asks for the page, payments and bank. */
  first: boolean;
  now: Date;
  disputeHeldMinor: string;
  /** When the page pauses new tips without a bank; null before a tip is held. */
  pauseOn: string | null;
  /** They moved to You collect in this visit (batch 50): where their bank stands. */
  moved?: CollectBankState | null;
}): HomeNotice[] {
  const list: HomeNotice[] = [];
  const newest = input.withdrawals[0];
  if (
    newest?.state === 'failed' &&
    input.now.getTime() - Date.parse(newest.at) < WEEK_MS
  )
    list.push({
      id: 'failed',
      title: 'didn’t reach your bank',
      body: BACK,
      minor: newest.amountMinor,
      action: { href: WITHDRAW, label: 'See why' },
      money: { follow: newest.id },
      urgent: true,
    });
  for (const item of input.attention ?? []) {
    if (item.id === 'add_recovery_email') continue;
    if (item.id === 'add_bank') {
      if (item.paused)
        list.push({
          id: 'paused',
          title: 'Your page has paused tips',
          body: 'Add your bank account to start taking tips again.',
          action: { href: WITHDRAW, label: 'Add my bank' },
          money: { follow: null },
          urgent: true,
        });
      else if (input.pauseOn)
        list.push({
          id: 'add_bank',
          title: `Add your bank account by ${dateOf(input.pauseOn)}`,
          body: 'Or your page will pause new tips.',
          action: { href: WITHDRAW, label: 'Add my bank' },
          money: { follow: null },
        });
      continue;
    }
    if (
      input.first &&
      (item.id === 'page_offline' ||
        (isPaymentAttention(item) && item.id !== 'tips_start_soon'))
    )
      continue;
    list.push({
      id: item.id,
      title: item.title,
      body: item.body,
      ...(item.action ? { action: item.action } : {}),
    });
  }
  if (BigInt(input.disputeHeldMinor) > BigInt(0))
    list.push({
      id: 'dispute',
      title: 'A payment to you is being questioned',
      body: '',
      minor: input.disputeHeldMinor,
    });
  if (input.moved)
    list.push(
      input.moved === 'verified'
        ? {
            id: 'moved',
            title: 'You’re all set',
            body: 'New tips are collected by TipMe.',
          }
        : {
            id: 'moved',
            title: 'We’re checking your details',
            body: 'New tips are collected by TipMe already.',
          },
    );
  return list;
}

export interface SetupRow {
  id: string;
  title: string;
  /** What it is for; "Done" is said by the row itself. */
  small: string;
  done: boolean;
  /** Where it is done; none for sharing (a button) or something only TipMe can do. */
  href?: string;
}

const PAGE = '/dashboard/settings#page';

/** The setup list: a new page's first day, or a page staff reset (reset-setup.ts). */
export function setupRows(input: {
  profile: Pick<
    MyProfile,
    | 'handle'
    | 'displayName'
    | 'avatarPath'
    | 'plan'
    | 'tipAmounts'
    | 'afterReset'
    | 'pageState'
    | 'suspended'
  > & { role?: string | null; bio?: string | null };
  kind: 'first-day' | 'reset';
  bank: BankState | null;
  bankHref: string;
  /** The payment step still to do, 'later' while TipMe hasn't opened payments, else null. */
  payments: AttentionItem | 'later' | null;
}): SetupRow[] {
  const { profile, payments } = input;
  const live = profile.pageState === 'live';
  const goLive: SetupRow = {
    id: 'live',
    title: 'Put your page online',
    small: 'You can take it offline again whenever you want',
    done: live,
    href: PAGE,
  };
  const payment: SetupRow[] = !payments
    ? []
    : payments === 'later'
      ? [
          {
            id: 'payments',
            title: 'Set up payments and payouts',
            small:
              'You can’t set this up yet. Real payments and payouts stay off until TipMe opens them.',
            done: false,
          },
        ]
      : [
          {
            id: 'payments',
            title: payments.title,
            small: payments.body,
            done: false,
            ...(payments.action ? { href: payments.action.href } : {}),
          },
        ];
  if (input.kind === 'reset')
    return [
      ...resetSetupSteps(profile).map((step) => ({
        id: step.id,
        title: step.title,
        small: '',
        done: step.done,
        href: step.href,
      })),
      ...payment,
      goLive,
    ];
  const first: SetupRow[] = live
    ? [
        {
          id: 'share',
          title: 'Share your link',
          small: 'Send it to one person today',
          done: false,
        },
      ]
    : profile.suspended
      ? []
      : [goLive];
  if (input.bank !== null)
    first.push({
      id: 'bank',
      title: 'Add your bank',
      small: 'So your first tip is ready to withdraw',
      done: input.bank !== 'missing',
      href: input.bankHref,
    });
  first.push(
    {
      id: 'about',
      title: 'Say what you do',
      small: 'One line is enough',
      done: Boolean(profile.role?.trim() || profile.bio?.trim()),
      href: PAGE,
    },
    {
      id: 'print',
      title: 'Print your QR code',
      small: 'Put it where people can see it',
      done: false,
      href: '/dashboard/qr',
    },
  );
  return payments === 'later' ? [...first, ...payment] : [...payment, ...first];
}

/** The newest paid tip whose note may be shown (a hidden or reported one has none). */
export const newestNote = (
  tips: readonly MyTipRow[] | null | undefined,
): MyTipRow | null =>
  tips?.find((tip) => tip.state === 'paid' && tip.note?.trim()) ?? null;

/** The footer's line on a special date. */
export const SPECIAL_LINES = {
  festive: 'Festive season: thank the people who made your year.',
  valentine: 'Valentine’s Day: someone might send a little love.',
  independence: 'Happy Independence Day, Nigeria.',
} as const;
