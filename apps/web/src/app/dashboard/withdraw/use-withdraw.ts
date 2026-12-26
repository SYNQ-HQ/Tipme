'use client';
import { useId, useRef, useState } from 'react';
import type {
  CollectStatusView,
  DashboardSummary,
  WithdrawalQuoteResponse,
  WithdrawalRequestResult,
  WithdrawalRow,
  WithdrawalsPage,
} from '@tipme/contracts';
import { belowWithdrawalMinimum, withdrawalMinimumMinor } from '@tipme/domain';
import { usePanel, type Panel } from '@/components/dashboard/use-panel';
import { useCollectStatus } from '@/components/dashboard/collect-status';
import {
  useWithdrawalQuote,
  type WithdrawalQuotePanel,
} from '@/components/dashboard/use-withdrawal-quote';
import { useWithdrawalInFlight } from '@/components/live/live-provider';
import { usePaymentMode } from '@/components/payment-mode-context';
import { paymentModeCopy, type PaymentModeCopy } from '@/lib/payment-mode-copy';
import { formatNaira } from '@/lib/demo-amount';
import { parseNaira } from '@/lib/money';
import { apiFetch } from '@/lib/session-client';
import type { PayoutBanksState } from '@/lib/payout-banks';
import { usePayoutBanks } from '@/lib/use-payout-banks';
import { withdrawalInFlight } from '@/lib/quote-merge';
import {
  collectBlocksWithdraw,
  collectLimitNote,
  hasCollectLimits,
  limitRoomFromQuote,
  moneyBreakdown,
  readyFromQuote,
  type MoneyBreakdown,
} from '@/lib/money-words';
import {
  belowMinimum,
  collectWithdrawView,
  isPinRefusal,
  withoutLampWhenTimed,
  withdrawableNow,
  firstWithdrawalNote,
  withdrawFee,
  withdrawRequestBody,
  withdrawSummary,
  partsView,
  requestParts,
  withdrawLamp,
  withdrawRefusal,
  withdrawState,
  withdrawUnsure,
} from '@/lib/withdraw-state';
import type {
  CollectWithdrawView,
  PartView,
  WithdrawState,
} from '@/lib/withdraw-state';
import { useReadyByExpiry } from '@/lib/use-ready-by-expiry';

// The Withdraw screen's state, reads and request (plan 2026-12-12-dashboard-withdraw-fidelity,
// Task 1), moved verbatim out of today's WithdrawPage so today's page and the poster Withdraw
// (behind dashboard_poster) both call it: the same apiFetch calls, the same idempotency key, the
// same refusal handling and the same live re-reads. A view only shows what this returns.

/**
 * Re-read on a withdrawal change or a tip (live updates, PR 2), but never on a resync, a tab focus
 * or the fallback poll: the page reads once per visit as before (review I5). None of these reads
 * asks the payment partner; the quote has its own rule (use-withdrawal-quote.ts).
 */
const LIVE = {
  live: ['withdrawals.changed', 'tips.changed'],
  resync: false,
} as const;

/** Quick amounts, offered only when the balance can cover them with something left over. */
const SHORTCUTS_MINOR = [BigInt(500_000), BigInt(2_000_000)];

/** What one send() did. */
export type SendResult =
  /** Empty or too small: today's early returns, nothing sent. */
  | { kind: 'blocked' }
  | {
      kind: 'sent';
      payoutId: string;
      status: string;
      amountMinor: bigint;
      receiveMinor: bigint;
      parts: PartView[] | null;
    }
  /** The field error is set as today; null: the page says why (the quote reloads). */
  | { kind: 'refused'; message: string | null }
  /** The withdrawal PIN was refused: nothing was recorded, and the same request can be tried again. */
  | { kind: 'pin'; code: string; triesLeft?: number }
  /** Today's "Not confirmed" slip state is set. */
  | { kind: 'unsure' };

/** Today's render-time derivations, once the summary, the collect read and the quote are read. */
export interface WithdrawDerived {
  quote: WithdrawalQuoteResponse | null;
  state: WithdrawState;
  ready: Extract<WithdrawalQuoteResponse, { state: 'ready' }> | null;
  available: bigint;
  withdrawable: bigint;
  chosen: bigint | null;
  tooSmall: boolean;
  shortcuts: bigint[];
  smallest: string;
  sendable: boolean;
  figures: ReturnType<typeof withdrawSummary> | null;
  covered: boolean;
  lamp: ReturnType<typeof withdrawLamp>;
  feeLine: ReturnType<typeof withdrawFee>;
  firstNote: string | null;
  readyWithMoney: boolean;
  notice: WithdrawState['notice'];
}

export interface WithdrawModel {
  id: string;
  copy: PaymentModeCopy;
  balance: Panel<DashboardSummary>;
  latest: WithdrawalQuotePanel;
  collect: CollectStatusView | null;
  collectKnown: boolean;
  collectFailed: boolean;
  collecting: boolean;
  reloadCollect: () => Promise<void>;
  bankList: PayoutBanksState;
  retryBanks: () => void;
  allSet: boolean;
  reloadAll: () => void;
  history: {
    rows: WithdrawalRow[] | null;
    failed: boolean;
    refreshFailed: boolean;
    next: string | null;
    onMore: () => void;
  };
  raw: string;
  amount: number | null;
  error: string;
  /** For a refusal the screen words itself (`pin`, on one with no PIN step). */
  setError(message: string): void;
  checked: boolean;
  unsure: { title: string; body: string } | null;
  done: { amount: string; parts: PartView[] | null } | null;
  busy: boolean;
  /** Today's amount field onChange. */
  type(text: string): void;
  /** Today's onBlur / Enter: check the amount against the minimum. */
  check(): void;
  /** Today's quick amount. */
  choose(minor: bigint): void;
  /** Today's submit, without the event; with the withdrawal PIN, from a screen that asks for it. */
  send(pin?: string): Promise<SendResult>;
  /**
   * What a verified You collect recipient with nothing to withdraw is shown (today's early return,
   * before the quote is waited for); null otherwise, and before the summary and collect are read.
   */
  onItsWay: CollectWithdrawView | null;
  /** Null until the summary, collect and quote are read (and while onItsWay shows). */
  derived: WithdrawDerived | null;
  /**
   * The top figure (flow fixes #9): Home's same total, its ready line and its parts. Null until the
   * summary and collect are read.
   */
  money: MoneyBreakdown | null;
}

export function useWithdraw(): WithdrawModel {
  const id = useId();
  const copy = paymentModeCopy(usePaymentMode());
  const balance = usePanel<DashboardSummary>('/v1/me/dashboard', LIVE);
  // The full quote asks the payment partner: once per visit and on the person's own action. A
  // withdrawal change re-reads only TipMe's side of it. A tip doesn't change what the partner
  // allows until it settles there, so the quote stays as read (the request is checked fresh).
  const latest = useWithdrawalQuote(['withdrawals.changed']);
  const firstPath = '/v1/me/withdrawals';
  const withdrawalsPanel = usePanel<WithdrawalsPage>(firstPath, LIVE);
  // One of theirs on its way: its signals are re-read at once, not after the broadcast spread.
  useWithdrawalInFlight(() => withdrawalInFlight(withdrawalsPanel.data?.items));
  // Later pages, kept with the list they belong to: a reload starts from the first page again.
  const [more, setMore] = useState<{
    source: WithdrawalsPage;
    items: WithdrawalRow[];
    next: string | null;
  } | null>(null);
  const [raw, setRaw] = useState('');
  const [error, setError] = useState('');
  // Whether the amount has been checked against the minimum: on leaving the field or a submit
  // attempt, never per keystroke, so typing "1", "15", "150" announces nothing.
  const [checked, setChecked] = useState(false);
  // A refusal that may have followed a request that arrived: said on a slip, not at the field.
  const [unsure, setUnsure] = useState<{ title: string; body: string } | null>(
    null,
  );
  // What was asked for, and its payments when it arrives as more than one.
  const [done, setDone] = useState<{
    amount: string;
    parts: PartView[] | null;
  } | null>(null);
  const [busy, setBusy] = useState(false);
  // One key per request, so a double tap never withdraws twice.
  const key = useRef<string | null>(null);
  // You collect (plan Task 14): a recipient on collect adds their first bank details here, checked
  // by our payment partner, before anything else on this page applies. Everyone else: unchanged.
  const {
    collect,
    known: collectKnown,
    failed: collectFailed,
    reload: reloadCollect,
  } = useCollectStatus();
  // Task 15 fix round 2: after support changed their name, the bank is added again (readdBank).
  const collecting = collectBlocksWithdraw(collect);
  // The partner's bank list, only for the add-bank-details form, read once it is needed.
  const { state: bankList, retry: retryBanks } = usePayoutBanks(collecting);
  // Verified while this page was open: "You’re all set" stays for this visit.
  const [wasCollecting, setWasCollecting] = useState(false);
  if (collecting && !wasCollecting) setWasCollecting(true);
  const allSet = wasCollecting && collect?.verified === true;
  const reloadAll = () =>
    void Promise.all([
      balance.reload(),
      latest.reload(),
      withdrawalsPanel.reload(),
    ]);
  // The extra pages belong to the first page they followed; a fresh first page drops them.
  const extra = more && more.source === withdrawalsPanel.data ? more : null;
  const withdrawals = withdrawalsPanel.data
    ? [...withdrawalsPanel.data.items, ...(extra?.items ?? [])]
    : null;
  const nextWithdrawals = extra
    ? extra.next
    : (withdrawalsPanel.data?.nextCursor ?? null);
  const showMoreWithdrawals = async () => {
    const source = withdrawalsPanel.data;
    if (!source || !nextWithdrawals) return;
    const result = await apiFetch<WithdrawalsPage>(
      `${firstPath}?cursor=${encodeURIComponent(nextWithdrawals)}`,
    );
    if (result.ok)
      setMore({
        source,
        items: [...(extra?.items ?? []), ...result.data.items],
        next: result.data.nextCursor,
      });
  };

  const amount = parseNaira(raw.replace(/^₦\s*/, '').trim());
  const summary = balance.data;
  // Today's early returns, in order: a failed balance or collect read, and a read still loading,
  // show nothing below; adding a collect bank needs none of what follows.
  const read =
    balance.error !== 'load' &&
    !collectFailed &&
    summary !== null &&
    collectKnown &&
    !(collect && collecting);
  // You collect, verified, with nothing to withdraw (owner, 23 Nov 2026; ADR-0016): what is on its
  // way and where withdrawals go, never ₦0 and a Withdraw key. TipMe's own figures say it, so the
  // partner's quote isn't waited for (a hold it reports is said once it is read). A balance keeps
  // today's screen below, and so does a withdrawal just asked for: withdrawing the whole balance
  // reloads it as ₦0, and its slip (or a "not confirmed" one) must stay.
  const arrivingView =
    read && summary
      ? collectWithdrawView({
          collect,
          availableMinor: summary.availableMinor,
          quote: latest.error ? null : latest.data,
          outcomeShown: done !== null || unsure !== null || error !== '',
          // G1 fix round 1: what a refund is about to take back is on hold for a refund too.
          refundReservedMinor: summary.refundReservedMinor,
        })
      : null;
  // A quote that failed to refresh is no quote: it is never read as a yes.
  const derived =
    read &&
    summary &&
    !(collect && arrivingView) &&
    !(!latest.data && !latest.error && !latest.needsCheck)
      ? derive({
          summary,
          latest,
          amount,
          withdrawals,
          nextWithdrawals,
        })
      : null;
  // A passed "Ready to withdraw by" time is redrawn as plain Arriving, even with nothing live (G1).
  useReadyByExpiry(summary?.arrivingReadyAt);
  // Adding the bank, or verified with nothing to withdraw: nothing can go now, and no quote is
  // waited for. Otherwise the quote's rule, as Home reads it.
  const money =
    summary && collectKnown && !collectFailed
      ? moneyBreakdown({
          summary,
          ...(collect && arrivingView
            ? {
                ready: BigInt(0),
                // G1 fix round 1 (I1): the time is said only if the limits leave room for it all.
                limitsApply: hasCollectLimits(collect),
                limitRoomMinor: limitRoomFromQuote(
                  latest.error ? null : latest.data,
                ),
              }
            : readyFromQuote({
                availableMinor: summary.availableMinor,
                withdrawalsAvailable: summary.withdrawalsAvailable,
                quote: latest.error ? null : latest.data,
                needsCheck: latest.needsCheck,
                // The rule Home shares (fix round 1, M3): no bank yet, or the bank to add again.
                collectBlocked: collecting,
                collectLimits: hasCollectLimits(collect),
                // G1 item 5: "Daily limit" once only the daily limit applies.
                limitNote: collectLimitNote(collect),
              })),
        })
      : null;
  // G1 fix round 1 (c): the Arriving row says when it is ready, so the lamp would only repeat it.
  const onItsWay = withoutLampWhenTimed(arrivingView, money?.readyByLine);
  const chosen = amount === null ? null : BigInt(amount);
  const tooSmall = derived?.tooSmall ?? false;
  const figures = derived?.figures ?? null;

  const send = async (pin?: string): Promise<SendResult> => {
    if (!amount) {
      setError('Enter an amount, like 1000 or 1,000.50.');
      return { kind: 'blocked' };
    }
    // The server would refuse it: say so at the field. Nothing is sent and the key is untouched.
    if (tooSmall) {
      setChecked(true);
      return { kind: 'blocked' };
    }
    setBusy(true);
    setError('');
    setUnsure(null);
    key.current ??= crypto.randomUUID();
    const sent = key.current;
    const result = await apiFetch<WithdrawalRequestResult>(
      '/v1/me/withdrawals',
      {
        method: 'POST',
        body: withdrawRequestBody(amount, figures, pin),
        headers: { 'idempotency-key': sent },
      },
    );
    setBusy(false);
    // The amount changed while this was on its way (typing clears the key): a refusal belongs to
    // the old amount, so it doesn't bring back a slip or an error over the new one. A success still
    // shows below: money that moved is always said.
    const stale = key.current !== sent;
    if (result.ok) {
      const parts =
        partsView(requestParts(result.data.parts ?? []))?.parts ?? null;
      // What arrives: the amount less the fee when the user pays it (owner, 12 Nov 2026).
      setDone({
        amount: formatNaira(figures ? Number(figures.receiveMinor) : amount),
        parts,
      });
      setRaw('');
      setChecked(false);
      key.current = null;
      reloadAll();
      return {
        kind: 'sent',
        payoutId: result.data.payoutId,
        status: result.data.status,
        amountMinor: BigInt(amount),
        receiveMinor: figures ? figures.receiveMinor : BigInt(amount),
        parts,
      };
    }
    // Refused before anything was recorded: the key stays, so trying again can't withdraw twice.
    if (isPinRefusal(result.code))
      return {
        kind: 'pin',
        code: result.code,
        ...(result.triesLeft === undefined
          ? {}
          : { triesLeft: result.triesLeft }),
      };
    const refusal = withdrawRefusal(result.code);
    if (refusal.reload) void Promise.all([balance.reload(), latest.reload()]);
    if (stale) return { kind: 'refused', message: null };
    // Refused before anything was recorded, so a new key is safe.
    if (refusal.message === null) key.current = null;
    const maybeSent = withdrawUnsure(result.code);
    if (maybeSent) setUnsure(maybeSent);
    else if (refusal.message) setError(refusal.message);
    return maybeSent
      ? { kind: 'unsure' }
      : { kind: 'refused', message: refusal.message };
  };

  // Tapping the amount already chosen changes nothing: the request key and any warning stay.
  // Only a different amount starts a new request. (Typing is different: onChange starts a new
  // request on any change of the text, even to the same amount.)
  const choose = (minor: bigint) => {
    setRaw(formatNaira(minor));
    if (chosen === minor) return;
    setError('');
    setUnsure(null);
    setChecked(false);
    key.current = null;
  };
  const type = (text: string) => {
    setRaw(text);
    setError('');
    setUnsure(null);
    setChecked(false);
    key.current = null;
  };
  const check = () => setChecked(true);

  return {
    id,
    copy,
    balance,
    latest,
    collect,
    collectKnown,
    collectFailed,
    collecting,
    reloadCollect,
    bankList,
    retryBanks,
    allSet,
    reloadAll,
    history: {
      rows: withdrawals,
      failed: withdrawalsPanel.error === 'load',
      refreshFailed: withdrawalsPanel.error === 'refresh',
      next: nextWithdrawals,
      onMore: () => void showMoreWithdrawals(),
    },
    raw,
    amount,
    error,
    setError,
    checked,
    unsure,
    done,
    busy,
    type,
    check,
    choose,
    send,
    onItsWay,
    derived,
    money,
  };
}

/** Today's render-time derivations, with today's expressions. */
function derive({
  summary,
  latest,
  amount,
  withdrawals,
  nextWithdrawals,
}: {
  summary: DashboardSummary;
  latest: WithdrawalQuotePanel;
  amount: number | null;
  withdrawals: WithdrawalRow[] | null;
  nextWithdrawals: string | null;
}): WithdrawDerived {
  const quote = latest.error ? null : latest.data;
  const state = withdrawState({
    withdrawalsAvailable: summary.withdrawalsAvailable,
    quote,
    needsCheck: latest.needsCheck,
  });
  const ready = quote?.state === 'ready' ? quote : null;
  const available = BigInt(summary.availableMinor);
  // The most that can go now: the balance, and no more than the quote allows. Never pending money.
  const withdrawable = withdrawableNow({
    availableMinor: summary.availableMinor,
    withdrawalsAvailable: summary.withdrawalsAvailable,
    quote,
    needsCheck: latest.needsCheck,
  });
  const chosen = amount === null ? null : BigInt(amount);
  // Only while a withdrawal could go: with nothing to withdraw, the instrument already says why.
  const tooSmall = state.canWithdraw && belowMinimum(chosen, withdrawable);
  const shortcuts = SHORTCUTS_MINOR.filter((minor) => minor < withdrawable);
  const smallest = formatNaira(withdrawalMinimumMinor());
  // Only an amount the server would accept gets figures: within what can be withdrawn, and at
  // least the minimum unless it is all of it.
  const sendable =
    chosen !== null &&
    chosen <= withdrawable &&
    !belowWithdrawalMinimum(chosen, withdrawable);
  // A person pays the partner's fee from the amount on every withdrawal (owner, 25 Nov 2026), so
  // what arrives is the amount less the fee; only an unused top-up or a fee waiver (TipMe pays)
  // sends the whole amount. Only an amount that sends something gets figures.
  const figures =
    sendable && chosen !== null ? withdrawSummary(quote, chosen) : null;
  const covered = figures !== null;
  const lamp = withdrawLamp(state, withdrawable);
  // For the amount typed, once it can be sent: who pays can differ by provider (Ruling R6).
  const feeLine = withdrawFee(quote, sendable ? chosen : null);
  const firstNote = state.canWithdraw
    ? firstWithdrawalNote(quote, withdrawals, nextWithdrawals)
    : null;
  // Ready with money to send: the lamp line and the bank chip say what the notice used to.
  const readyWithMoney = state.kind === 'ready' && withdrawable > BigInt(0);
  const notice = state.notice;
  return {
    quote,
    state,
    ready,
    available,
    withdrawable,
    chosen,
    tooSmall,
    shortcuts,
    smallest,
    sendable,
    figures,
    covered,
    lamp,
    feeLine,
    firstNote,
    readyWithMoney,
    notice,
  };
}
