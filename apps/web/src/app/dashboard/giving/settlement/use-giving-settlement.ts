'use client';
import { useCallback, useEffect, useId, useRef, useState } from 'react';
import type { FormEvent, RefObject } from 'react';
import type {
  GivingOrganisationDetail,
  OrganisationSettlement,
  OrganisationWithdrawalRow,
  WithdrawalQuoteResponse,
} from '@tipme/contracts';
import { GIVING_SETTLEMENT_COPY } from '@tipme/contracts/copy';
import { usePanel } from '@/components/dashboard/use-panel';
import { businessCanSend } from '@/lib/business/money-state';
import { formatNaira } from '@/lib/demo-amount';
import {
  loadOrganisationQuote,
  loadOrganisationWithdrawals,
  requestOrganisationWithdrawal,
  sendWithdrawalCode,
  settlementPath,
} from '@/lib/giving/giving-settlement-api';
import {
  refusalStep,
  withdrawFeeLines,
  withdrawRefusalWords,
  withdrawSheetState,
} from '@/lib/giving/giving-settlement-view';
import { parseNaira } from '@/lib/money';
import { sameRequest, type KeptRequest } from '@/lib/redesign-giving-money';
import {
  partsView,
  requestParts,
  withdrawSummary,
  type PartView,
} from '@/lib/withdraw-state';

// Settlement's reads, role checks and withdraw steps (spec §11, slice 3b), shared by today's page
// and the poster Settlement (the Giving board's G6), moved out of settlement-view.tsx and
// withdraw-sheet.tsx unchanged. Every amount is the API's; the web never works a fee out.

const W = GIVING_SETTLEMENT_COPY.withdraw;

/**
 * Whether this login may withdraw: the owner always; an HQ admin only if the owner allowed it,
 * which the quote answers (403 otherwise). Nobody else asks.
 */
export const useMayWithdraw = (
  organisation: GivingOrganisationDetail,
): boolean => useMayWithdrawAnswer(organisation) === true;

/** The same, null while an HQ admin's answer is still on its way. */
function useMayWithdrawAnswer(
  organisation: GivingOrganisationDetail,
): boolean | null {
  const [hqAllowed, setHqAllowed] = useState<{
    id: string;
    may: boolean;
  } | null>(null);
  const asks = organisation.role === 'hq_admin';
  useEffect(() => {
    if (!asks) return;
    void loadOrganisationQuote(organisation.id).then((result) =>
      setHqAllowed({
        id: organisation.id,
        may: result.ok || result.status !== 403,
      }),
    );
  }, [asks, organisation.id]);
  if (organisation.role === 'owner') return true;
  if (!asks) return false;
  return hqAllowed?.id === organisation.id ? hqAllowed.may : null;
}

/**
 * The Settlement read (totals, or a branch admin's branch; a Viewer's 403), who may withdraw, the
 * sheet's open state, and `asked`, bumped after a withdrawal is asked for so the list and the
 * totals read again.
 */
export function useGivingSettlement(organisation: GivingOrganisationDetail) {
  const { data, error, failedStatus, reload, updatedAt } =
    usePanel<OrganisationSettlement>(settlementPath(organisation.id));
  const may = useMayWithdrawAnswer(organisation);
  const [sheet, setSheet] = useState(false);
  // Bumped after a withdrawal is asked for, so the list and the totals read again.
  const [asked, setAsked] = useState(0);
  const onAsked = () => {
    setAsked((n) => n + 1);
    void reload();
  };
  return {
    data,
    error,
    failedStatus,
    reload,
    updatedAt,
    mayWithdraw: may === true,
    mayWithdrawKnown: may !== null,
    sheet,
    setSheet,
    asked,
    onAsked,
  };
}

/** The organisation's withdrawals, newest first, a page at a time. */
export function useGivingWithdrawals(organisationId: string) {
  const [rows, setRows] = useState<OrganisationWithdrawalRow[] | null>(null);
  const [next, setNext] = useState<string | null>(null);
  const [failed, setFailed] = useState(false);
  const [moreFailed, setMoreFailed] = useState(false);
  const load = useCallback(async () => {
    setFailed(false);
    const result = await loadOrganisationWithdrawals(organisationId);
    if (!result.ok) {
      setFailed(true);
      return;
    }
    setRows(result.data.rows);
    setNext(result.data.next);
  }, [organisationId]);
  useEffect(() => {
    void (async () => {
      await load();
    })();
  }, [load]);
  const more = async () => {
    if (!next) return;
    setMoreFailed(false);
    const result = await loadOrganisationWithdrawals(organisationId, next);
    if (!result.ok) {
      setMoreFailed(true);
      return;
    }
    setRows((old) => [...(old ?? []), ...result.data.rows]);
    setNext(result.data.next);
  };
  return { rows, next, failed, moreFailed, load, more };
}

export type WithdrawStep =
  | { kind: 'amount' }
  | { kind: 'code' }
  | { kind: 'done'; amount: string; account: string; parts: PartView[] | null }
  /** This person may not withdraw (any more): the sheet ends here, with no form. */
  | { kind: 'refused'; words: string };

/**
 * The organisation's withdraw steps (spec §8), after a business's withdraw: the amount, its fee and
 * what reaches the bank (from the quote: the web never works a fee out), then a code emailed to the
 * asker, then done. With TipMe paying the fee (a waiver), the fee line says so and the whole amount
 * reaches the bank. One idempotency key per request, so a double tap never withdraws twice.
 */
export function useWithdrawSheet({
  organisationId,
  onAsked,
  askingRef,
}: {
  organisationId: string;
  /** A withdrawal was asked for: the page reads its totals and list again. */
  onAsked: () => void;
  /** Where a request with no answer yet outlives this sheet, so the next one can be the same. */
  askingRef?: RefObject<{ kept: KeptRequest | null }>;
}) {
  const id = useId();
  const [quote, setQuote] = useState<
    WithdrawalQuoteResponse | null | undefined
  >(undefined);
  const [step, setStep] = useState<WithdrawStep>({ kind: 'amount' });
  const [raw, setRaw] = useState('');
  const [code, setCode] = useState('');
  const [error, setError] = useState('');
  const [codeError, setCodeError] = useState('');
  const [note, setNote] = useState('');
  const [busy, setBusy] = useState(false);
  // The last answer to a withdrawal may have followed a request that arrived.
  const [unsure, setUnsure] = useState(false);
  const key = useRef<string | null>(null);

  const load = useCallback(async () => {
    const result = await loadOrganisationQuote(organisationId);
    setQuote(result.ok ? result.data : null);
  }, [organisationId]);
  useEffect(() => {
    void (async () => {
      await load();
    })();
  }, [load]);

  const state = withdrawSheetState(quote ?? null);
  const amount = parseNaira(raw.replace(/^₦\s*/, '').trim());
  const chosen = amount === null ? null : BigInt(amount);
  const lines =
    chosen !== null && chosen > BigInt(0)
      ? withdrawFeeLines(quote ?? null, chosen)
      : null;
  const userFee =
    quote?.state === 'ready' && quote.feePaidBy === 'user'
      ? BigInt(quote.feeMinor)
      : BigInt(0);
  const account =
    quote?.state === 'ready'
      ? `${quote.destination.bankName} ••${quote.destination.last4}`
      : '';

  /** The amount's own problem, before anything is sent. */
  const amountProblem = (): string => {
    if (chosen === null || chosen <= BigInt(0)) return W.amountMissing;
    if (chosen > state.withdrawableMinor)
      return W.refusals.INSUFFICIENT_BALANCE;
    if (!businessCanSend(chosen, state.withdrawableMinor, userFee))
      return chosen <= userFee
        ? W.refusals.WITHDRAWAL_BELOW_FEE
        : W.refusals.WITHDRAWAL_TOO_SMALL;
    if (!lines) return W.refusals.WITHDRAWAL_BELOW_FEE;
    return '';
  };

  const askCode = async (): Promise<boolean> => {
    const result = await sendWithdrawalCode(organisationId, {
      amountMinor: String(amount),
    });
    if (result.ok) return true;
    const words = withdrawRefusalWords(
      result.code,
      result.message,
      result.retryAfterSeconds,
    );
    if (refusalStep(result.code) === 'refused')
      setStep({ kind: 'refused', words });
    else setError(words);
    return false;
  };

  const toCode = async (event: FormEvent) => {
    event.preventDefault();
    if (busy) return;
    const problem = amountProblem();
    if (problem) {
      setError(problem);
      return;
    }
    setBusy(true);
    setError('');
    const sent = await askCode();
    setBusy(false);
    if (!sent) return;
    setCode('');
    setCodeError('');
    setNote('');
    setStep({ kind: 'code' });
  };

  const newCode = async () => {
    if (busy) return;
    setBusy(true);
    setCodeError('');
    const result = await sendWithdrawalCode(organisationId, {
      amountMinor: String(amount),
    });
    setBusy(false);
    if (result.ok) setNote(W.newCode);
    else {
      const words = withdrawRefusalWords(
        result.code,
        result.message,
        result.retryAfterSeconds,
      );
      if (refusalStep(result.code) === 'refused')
        setStep({ kind: 'refused', words });
      else setCodeError(words);
    }
  };

  const withdraw = async (event: FormEvent) => {
    event.preventDefault();
    if (busy || amount === null || !lines) return;
    if (!/^\d{6}$/.test(code)) {
      setCodeError(W.codeShort);
      return;
    }
    setBusy(true);
    setCodeError('');
    setNote('');
    setUnsure(false);
    const kept = askingRef?.current.kept ?? null;
    key.current ??= sameRequest(kept, String(amount), lines.feePaidBy)
      ? kept.key
      : crypto.randomUUID();
    const mine = key.current;
    if (askingRef)
      askingRef.current.kept = {
        key: mine,
        amountMinor: String(amount),
        feePaidBy: lines.feePaidBy,
      };
    /** Answered for certain: the next is a new request. */
    const answered = () => {
      key.current = null;
      if (askingRef?.current.kept?.key === mine) askingRef.current.kept = null;
    };
    const result = await requestOrganisationWithdrawal(
      organisationId,
      {
        amountMinor: String(amount),
        feePaidBy: lines.feePaidBy,
        emailCode: code,
      },
      mine,
    );
    setBusy(false);
    if (result.ok) {
      answered();
      const summary = withdrawSummary(quote ?? null, BigInt(amount));
      setStep({
        kind: 'done',
        amount: formatNaira(summary?.receiveMinor ?? amount),
        account,
        parts: partsView(requestParts(result.data.parts ?? []))?.parts ?? null,
      });
      setRaw('');
      setCode('');
      onAsked();
      return;
    }
    const words = withdrawRefusalWords(result.code, result.message);
    switch (refusalStep(result.code)) {
      case 'code':
        // A wrong or locked code: the request was never made.
        setCodeError(words);
        return;
      case 'refused':
        answered();
        setStep({ kind: 'refused', words });
        return;
      case 'amount':
        // Refused before anything was recorded: a new request needs a new key and a new code.
        answered();
        setStep({ kind: 'amount' });
        setError(words);
        await load();
        return;
      case 'unsure':
        // It may have followed a request that arrived: the key stays, so asking again with the same
        // amount can't withdraw twice, and the list is read again so "check your withdrawals" is true.
        setCodeError(words);
        setUnsure(true);
        onAsked();
        return;
    }
  };

  /** The amount typed: any earlier error goes, and a new amount needs a new key. */
  const typeAmount = (text: string) => {
    setRaw(text);
    setError('');
    key.current = null;
  };
  /** Everything: the most that can go now, as today's button writes it. */
  const everything = () => {
    setRaw(formatNaira(state.withdrawableMinor));
    setError('');
    key.current = null;
  };
  /** The code typed: digits only. */
  const typeCode = (text: string) => {
    setCode(text.replace(/\D/g, ''));
    setCodeError('');
  };
  /** Change the amount: back to the first step, with a new key for the next request. */
  const back = () => {
    key.current = null;
    setStep({ kind: 'amount' });
  };

  return {
    id,
    quote,
    step,
    raw,
    code,
    error,
    codeError,
    note,
    busy,
    unsure,
    state,
    amount,
    chosen,
    lines,
    toCode,
    newCode,
    withdraw,
    typeAmount,
    everything,
    typeCode,
    back,
  };
}
