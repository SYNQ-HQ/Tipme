// The poster Withdraw's screens where nothing can be sent (plan 2026-12-12-dashboard-withdraw-
// fidelity, Task 5), as the reference's compositions (every-screen.html #/withdraw, lines
// 1532–1540): a banner, the empty block and one action (the total is the page's, above). Pure, so unit tested;
// every word is withdrawState().notice's or a copy constant's, never a provider's name. Relative
// imports only: node --test reads this file.
import type {
  CollectStatusView,
  WithdrawalQuoteResponse,
} from '@tipme/contracts';
import {
  COLLECT_COPY,
  COLLECT_NAME_RECHECK_NOTICE,
} from '@tipme/contracts/copy';
import type { WithdrawState } from './withdraw-state.ts';

export type StateAction =
  | { kind: 'link'; label: string; href: string }
  | { kind: 'add-bank' }
  | { kind: 'check-again' }
  | { kind: 'share' };

export type StateBannerIcon = 'bank' | 'lock' | 'clock' | 'info' | 'pause';

export interface StateView {
  /**
   * No figure of its own: the page's top figure is the one total, above every state (flow fixes
   * #9), so a state never says "Available".
   */
  figure?: never;
  banner: {
    icon: StateBannerIcon;
    title: string;
    body: string;
    tag: 'Checking' | null;
  } | null;
  /** The reference's .empty block. */
  empty: { title: string; body: string } | null;
  action: StateAction | null;
}

/** The reference's no-bank pill (SCREENS §5: white pill "Add a bank account"). */
const ADD_BANK = 'Add bank account';
const SETTINGS_GET_PAID = '/dashboard/settings#get-paid';

/** What a blocked Withdraw shows, from today's state (withdrawState) and the quote. */
export function blockedView(
  state: WithdrawState,
  quote: WithdrawalQuoteResponse | null,
): StateView {
  const { notice } = state;
  const banner = (
    icon: StateBannerIcon,
    tag: 'Checking' | null = null,
  ): StateView['banner'] => ({
    icon,
    title: notice.title,
    body: notice.body,
    tag,
  });
  switch (state.kind) {
    case 'no_destination':
      return {
        banner: banner('bank'),
        empty: null,
        action: {
          kind: 'link',
          label: ADD_BANK,
          href: notice.href ?? SETTINGS_GET_PAID,
        },
      };
    case 'setup_needed': {
      // Flag F2: our payment partner's own page when the quote carries it.
      const onboarding =
        quote?.state === 'setup_needed' ? quote.onboardingUrl : undefined;
      const href = onboarding ?? notice.href;
      return {
        banner: banner('lock'),
        empty: null,
        action:
          href && notice.linkLabel
            ? { kind: 'link', label: notice.linkLabel, href }
            : null,
      };
    }
    case 'destination_pending':
      return {
        banner: banner('clock', 'Checking'),
        empty: null,
        action: null,
      };
    case 'paused':
      return { banner: banner('pause'), empty: null, action: null };
    case 'needs_check':
      return {
        banner: banner('info'),
        empty: null,
        action: { kind: 'check-again' },
      };
    case 'provider_unavailable':
    case 'held_elsewhere':
      return { banner: banner('info'), empty: null, action: null };
    case 'ready':
      // Nothing that can go now: the empty block and the link to share. A balance that can't go
      // (smaller than the fee, or still reaching our payment partner) is in the total above.
      return {
        banner: null,
        empty: { title: notice.title, body: notice.body },
        action: { kind: 'share' },
      };
  }
}

/** You collect, before withdrawals can go: adding the bank, or the bank being checked. */
export function collectBankView(
  collect: Pick<CollectStatusView, 'bank' | 'readdBank'>,
): StateView {
  const none = { empty: null };
  if (!collect.bank || collect.readdBank)
    return {
      ...none,
      banner: {
        icon: 'bank',
        title: COLLECT_COPY.withdrawNoBank,
        body: collect.readdBank ? COLLECT_NAME_RECHECK_NOTICE.formLine : '',
        tag: null,
      },
      action: { kind: 'add-bank' },
    };
  if (collect.bank.state === 'checking')
    return {
      ...none,
      banner: {
        icon: 'clock',
        title: COLLECT_COPY.checking,
        body: '',
        tag: 'Checking',
      },
      action: { kind: 'check-again' },
    };
  if (collect.bank.state === 'manual_review')
    return {
      ...none,
      banner: {
        icon: 'clock',
        title: COLLECT_COPY.manualCheck,
        body: '',
        tag: null,
      },
      action: null,
    };
  return { ...none, banner: null, action: null };
}
