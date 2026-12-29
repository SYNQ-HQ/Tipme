'use client';
import { useCallback, useEffect, useId, useReducer, useState } from 'react';
import type { FormEvent } from 'react';
import type { GivingOrganisationDetail, PayoutBank } from '@tipme/contracts';
import { GIVING_SETTLEMENT_COPY } from '@tipme/contracts/copy';
import {
  loadPayoutBanks,
  resolveOrganisationBank,
  saveOrganisationBank,
  sendOrganisationBankCode,
  type BankHandle,
} from '@/lib/giving/giving-settlement-api';
import {
  bankCardState,
  bankRefusal,
  isNameRefusal,
  mayChangeBank,
  spentCode,
} from '@/lib/giving/settlement-bank';
import { NameChecks, nameCheckKey } from '@/lib/name-check';

const WORDS = GIVING_SETTLEMENT_COPY.bank;

/**
 * "Your organisation's bank" (slice 3a, spec §8): its state and its three steps, shared by today's
 * card and the poster's (the Giving board's G13), moved out of settlement-bank.tsx unchanged. The
 * state is the server's word (none, we're checking the name, being set up, ready, or held for 24
 * hours after a change). Adding or changing a bank is the owner's alone: the account (the bank's own
 * name for it is read and shown, each pair asked once), a code emailed to the owner, and save. A
 * name that does not match the registered name is refused with nothing kept. The full number is
 * typed here and never kept or shown again.
 */
export function useSettlementBank(
  organisation: GivingOrganisationDetail,
  bank: BankHandle,
) {
  const id = useId();
  const [changing, setChanging] = useState(false);
  const [refused, setRefused] = useState(false);
  const [banks, setBanks] = useState<PayoutBank[] | null>(null);
  const [bankCode, setBankCode] = useState('');
  const [accountNumber, setAccountNumber] = useState('');
  const [numberError, setNumberError] = useState('');
  const [step, setStep] = useState<'details' | 'code'>('details');
  const [code, setCode] = useState('');
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState('');
  const [codeError, setCodeError] = useState('');
  const [resent, setResent] = useState(false);

  // Every name check made here, by bank and number, kept while the card is mounted so a pair is
  // never asked twice (the partner allows ten a day). The keys hold the full number: never
  // rendered, stored or logged.
  const [checks] = useState(() => new NameChecks());
  const [, redraw] = useReducer((n: number) => n + 1, 0);
  const key = nameCheckKey(bankCode, accountNumber);
  const run = useCallback(
    async (claimed: string, bankCodeNow: string, number: string) => {
      redraw();
      const result = await resolveOrganisationBank(organisation.id, {
        bankCode: bankCodeNow,
        accountNumber: number,
      });
      checks.finish(
        claimed,
        !result.ok
          ? { kind: 'failed', code: result.code }
          : result.data.resolved
            ? { kind: 'found', accountName: result.data.accountName }
            : { kind: 'not_found' },
      );
      redraw();
    },
    [checks, organisation.id],
  );
  useEffect(() => {
    if (checks.claim(key)) void run(key, bankCode, accountNumber);
  }, [checks, key, bankCode, accountNumber, run]);
  const nameCheck = checks.view(key);

  const read = bank.read;
  const state =
    read.kind === 'ready'
      ? bankCardState(read.bank)
      : { kind: 'none' as const };
  const mayChange = mayChangeBank(organisation.role);
  const formOpen =
    mayChange && read.kind === 'ready' && (state.kind === 'none' || changing);
  // The list of banks loads when the form first opens.
  useEffect(() => {
    if (!formOpen || banks) return;
    let current = true;
    void loadPayoutBanks().then((result) => {
      if (current && result.ok) setBanks(result.data);
    });
    return () => {
      current = false;
    };
  }, [formOpen, banks]);

  const resetForm = () => {
    setStep('details');
    setBankCode('');
    setAccountNumber('');
    setNumberError('');
    setCode('');
    setCodeError('');
    setError('');
    setResent(false);
  };

  const sendCode = async () => {
    if (busy) return;
    setBusy(true);
    setError('');
    const result = await sendOrganisationBankCode(organisation.id, {
      bankCode,
      accountNumber,
    });
    setBusy(false);
    if (!result.ok) {
      setError(bankRefusal(result.code, result.retryAfterSeconds));
      return;
    }
    setResent(step === 'code');
    setCode('');
    setCodeError('');
    setStep('code');
  };

  const save = async (event: FormEvent<HTMLFormElement>) => {
    event.preventDefault();
    if (busy || nameCheck.kind !== 'found') return;
    if (!/^\d{6}$/.test(code)) {
      setCodeError('Enter the 6-digit code from your email.');
      return;
    }
    setBusy(true);
    setError('');
    setCodeError('');
    const result = await saveOrganisationBank(organisation.id, {
      bankCode,
      accountNumber,
      accountName: nameCheck.accountName,
      emailCode: code,
    });
    setBusy(false);
    if (result.ok) {
      bank.set(result.data);
      setChanging(false);
      setRefused(false);
      resetForm();
      return;
    }
    setCode('');
    setResent(false);
    if (!spentCode(result.code)) {
      setCodeError(bankRefusal(result.code));
      return;
    }
    // The code is spent: the owner starts again from the account, with the number cleared.
    setStep('details');
    if (isNameRefusal(result.code)) {
      setRefused(true);
      setAccountNumber('');
      return;
    }
    setError(`${bankRefusal(result.code)} ${WORDS.needNewCode}`);
  };

  /** Change bank account: the form opens, and an earlier refusal is put away. */
  const startChange = () => {
    setChanging(true);
    setRefused(false);
  };

  /** Cancel: back to the bank on file, the form emptied. */
  const cancelChange = () => {
    setChanging(false);
    resetForm();
  };

  /** The account number as typed: digits only, its errors cleared. */
  const typeNumber = (value: string) => {
    setAccountNumber(value.replace(/\D/g, ''));
    setNumberError('');
    setError('');
  };

  /** Leaving a number that is too short says so. */
  const leaveNumber = () => {
    if (accountNumber.length > 0 && accountNumber.length < 10)
      setNumberError(WORDS.numberShort);
  };

  /** The code as typed, its error cleared. */
  const typeCode = (digits: string) => {
    setCode(digits);
    setCodeError('');
  };

  /** Check again after a failed name check (never after the day's limit). */
  const checkAgain = () => {
    if (checks.retry(key)) void run(key, bankCode, accountNumber);
  };

  return {
    id,
    read,
    state,
    mayChange,
    formOpen,
    changing,
    refused,
    banks,
    bankCode,
    setBankCode,
    accountNumber,
    numberError,
    step,
    code,
    busy,
    error,
    codeError,
    resent,
    nameCheck,
    sendCode,
    save,
    startChange,
    cancelChange,
    typeNumber,
    leaveNumber,
    typeCode,
    checkAgain,
  };
}
