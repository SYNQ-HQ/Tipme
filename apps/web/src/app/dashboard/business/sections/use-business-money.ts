'use client';
import { useCallback, useEffect, useRef, useState } from 'react';
import type {
  BusinessBalance,
  BusinessPayoutAccountStart,
  WithdrawalQuoteResponse,
  WithdrawalRequestResult,
} from '@tipme/contracts';
import { withdrawalMinimumMinor } from '@tipme/domain';
import {
  businessCanSend,
  businessMoneyState,
  businessPayoutSteps,
} from '@/lib/business/money-state';
import { formatNaira } from '@/lib/demo-amount';
import { parseNaira } from '@/lib/money';
import { apiFetch } from '@/lib/session-client';
import {
  isPinRefusal,
  partsView,
  quoteParts,
  requestParts,
  withdrawRefusal,
  withdrawRequestBody,
  withdrawSummary,
} from '@/lib/withdraw-state';
import type { PartView } from '@/lib/withdraw-state';

type Loaded =
  | { kind: 'loading' }
  | { kind: 'off' }
  | { kind: 'failed' }
  | {
      kind: 'ready';
      balance: BusinessBalance;
      quote: WithdrawalQuoteResponse | null;
    };

/** What was asked for, and its payments when it arrives as more than one. */
export type BusinessSent = { amount: string; parts: PartView[] | null };

export type BusinessSendResult =
  | { kind: 'sent'; sent: BusinessSent }
  /** The withdrawal PIN's own refusal: the redesigned screens say it at the PIN. */
  | { kind: 'pin'; code: string; triesLeft?: number }
  /** `message` null: the page itself, read again, says why. */
  | { kind: 'refused'; message: string | null };

/**
 * A business's own balance (its share of tips), its bank and withdrawals of it: the reads, the
 * figures and the one request, shared by today's Money card and the redesigned one. Owners only
 * (the API answers 404 to anyone else). The quote asks our payment partner for a balance, so it is
 * read once per visit and again only after this owner's own request: no poll, no live resync.
 */
export function useBusinessMoney(
  businessId: string,
  /** Staff's reason while TipMe has suspended the business. */
  suspendedReason?: string,
) {
  const base = `/v1/me/businesses/${businessId}`;
  const [loaded, setLoaded] = useState<Loaded>({ kind: 'loading' });
  const [raw, setRawState] = useState('');
  const [error, setError] = useState('');
  const [done, setDone] = useState<BusinessSent | null>(null);
  const [busy, setBusy] = useState(false);
  const [settingUp, setSettingUp] = useState(false);
  const [setupError, setSetupError] = useState('');
  // One key per request, so a double tap never withdraws twice.
  const key = useRef<string | null>(null);

  const load = useCallback(async () => {
    const balance = await apiFetch<BusinessBalance>(`${base}/balance`);
    if (!balance.ok) {
      // Shares are off (or this person isn't an owner): there is nothing to show.
      setLoaded({ kind: balance.status === 404 ? 'off' : 'failed' });
      return;
    }
    const quote = await apiFetch<WithdrawalQuoteResponse>(
      `${base}/withdrawal-quote`,
    );
    setLoaded({
      kind: 'ready',
      balance: balance.data,
      quote: quote.ok ? quote.data : null,
    });
  }, [base]);

  useEffect(() => {
    void (async () => {
      await load();
    })();
  }, [load]);

  const setRaw = (text: string) => {
    setRawState(text);
    setError('');
    key.current = null;
  };

  const quote = loaded.kind === 'ready' ? loaded.quote : null;
  const state = businessMoneyState(quote, suspendedReason);
  const amount = parseNaira(raw.replace(/^₦\s*/, '').trim());
  const chosen = amount === null ? null : BigInt(amount);
  // The business pays the transfer fee from the amount, like a person (owner, 12 Nov 2026).
  const userFee =
    quote?.state === 'ready' && quote.feePaidBy === 'user'
      ? BigInt(quote.feeMinor)
      : BigInt(0);
  const sendable =
    chosen !== null &&
    businessCanSend(chosen, state.withdrawableMinor, userFee);
  const summary =
    sendable && chosen !== null ? withdrawSummary(quote, chosen) : null;
  // How many payments the amount would arrive as, split as the request would split it.
  const payments = summary && chosen !== null ? quoteParts(quote)(chosen) : 1;

  // Option B: the business's own payout account with our payment partner, set up by an owner.
  const setUpAccount = async () => {
    setSettingUp(true);
    setSetupError('');
    const result = await apiFetch<BusinessPayoutAccountStart>(
      `${base}/payout-account`,
      { method: 'POST', body: {} },
    );
    if (result.ok && result.data.onboardingUrl) {
      window.location.assign(result.data.onboardingUrl);
      return;
    }
    setSettingUp(false);
    if (result.ok) {
      await load();
      return;
    }
    setSetupError(
      result.code === 'EMAIL_VERIFICATION_REQUIRED'
        ? 'Confirm your email address first, then try again.'
        : 'We couldn’t reach our payment partner just now. Please try again in a few minutes.',
    );
  };

  const send = async (pin?: string): Promise<BusinessSendResult> => {
    const refuse = (message: string | null): BusinessSendResult => {
      if (message) setError(message);
      return { kind: 'refused', message };
    };
    if (!amount) return refuse('Enter an amount, like 1000 or 1,000.50.');
    setBusy(true);
    setError('');
    setDone(null);
    key.current ??= crypto.randomUUID();
    const result = await apiFetch<WithdrawalRequestResult>(
      `${base}/withdrawals`,
      {
        method: 'POST',
        body: withdrawRequestBody(amount, summary, pin),
        headers: { 'idempotency-key': key.current },
      },
    );
    setBusy(false);
    if (result.ok) {
      const sent = {
        amount: formatNaira(summary ? Number(summary.receiveMinor) : amount),
        parts: partsView(requestParts(result.data.parts ?? []))?.parts ?? null,
      };
      setDone(sent);
      setRawState('');
      key.current = null;
      await load();
      return { kind: 'sent', sent };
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
    if (result.code === 'BALANCE_BELOW_ZERO') {
      key.current = null;
      await load();
      return refuse(null);
    }
    const refusal = withdrawRefusal(result.code);
    if (refusal.message === null) key.current = null;
    if (refusal.reload) await load();
    return refuse(
      refusal.message &&
        (result.code === 'INSUFFICIENT_BALANCE'
          ? 'That is more than the business’s available balance.'
          : result.code === 'WITHDRAWAL_TOO_SMALL'
            ? `The smallest withdrawal for a business is ${formatNaira(withdrawalMinimumMinor())}, or everything it has.`
            : refusal.message),
    );
  };

  return {
    base,
    loaded,
    load,
    raw,
    setRaw,
    everything: () => setRaw(formatNaira(state.withdrawableMinor)),
    error,
    setError,
    busy,
    done,
    state,
    amount,
    chosen,
    summary,
    payments,
    payoutSteps:
      loaded.kind === 'ready'
        ? businessPayoutSteps(loaded.balance.payoutAccount, quote)
        : null,
    settingUp,
    setupError,
    setUpAccount,
    send,
  };
}

export type BusinessMoneyModel = ReturnType<typeof useBusinessMoney>;
