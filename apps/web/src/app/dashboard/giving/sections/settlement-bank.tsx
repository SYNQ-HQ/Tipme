'use client';
import { useCallback, useEffect, useId, useReducer, useState } from 'react';
import type { FormEvent } from 'react';
import type { PayoutBank } from '@tipme/contracts';
import { GIVING_SETTLEMENT_COPY } from '@tipme/contracts/copy';
import { Button, InputField, Skeleton, Slip } from '@tipme/ui';
import { BankPicker } from '@/components/account/bank-picker';
import { CodeField } from '@/components/account/code-field';
import { LoadFailed } from '@/components/dashboard/load-failed';
import {
  loadPayoutBanks,
  resolveOrganisationBank,
  saveOrganisationBank,
  sendOrganisationBankCode,
} from '@/lib/giving/giving-settlement-api';
import {
  bankCardState,
  bankRefusal,
  isNameRefusal,
  mayChangeBank,
  spentCode,
} from '@/lib/giving/settlement-bank';
import { NameChecks, nameCheckKey } from '@/lib/name-check';
import { dateTimeOf } from '@/lib/lagos-time';
import type { SectionHandles } from '../giving-shell';

const WORDS = GIVING_SETTLEMENT_COPY.bank;

/**
 * The owner's "Your organisation's bank" card (slice 3a, spec §8): where the organisation's money
 * is paid out. The state is the server's word: none, we're checking the name, ready, or held for
 * 24 hours after a change. Adding or changing a bank is three steps: the account (the bank's own
 * name for it is read and shown), a code emailed to the owner, and save. A name that does not
 * match the registered name is refused with nothing kept, and the owner is told kindly to try
 * another account. The full number is typed here and never kept or shown again.
 */
export function SettlementBankSection({ organisation, bank }: SectionHandles) {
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

  if (read.kind === 'loading') return <Skeleton label={WORDS.loading} />;
  if (read.kind === 'failed')
    return <LoadFailed dense title={WORDS.loadFailed} onRetry={bank.reload} />;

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
    const result = await sendOrganisationBankCode(organisation.id);
    setBusy(false);
    if (!result.ok) {
      setError(bankRefusal(result.code));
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

  const accountLine = (
    <p className="giving-bank__account" role="status">
      {WORDS.account(
        state.kind === 'none' ? '' : state.bankName,
        state.kind === 'none' ? '' : state.last4,
      )}
    </p>
  );

  return (
    <div
      className="giving-bank"
      data-testid="giving-bank"
      data-state={refused && state.kind === 'none' ? 'refused' : state.kind}
    >
      <p className="tm-hint">{WORDS.lead}</p>
      {state.kind === 'none' && !refused && (
        <Slip tone="neutral" title={WORDS.none.title}>
          {mayChange ? WORDS.none.body : WORDS.readOnly.none}
        </Slip>
      )}
      {refused && (
        <Slip tone="unsure" title={WORDS.refused.title}>
          {WORDS.refused.body}
        </Slip>
      )}
      {state.kind === 'checking' && (
        <Slip tone="waiting" title={WORDS.checking.title}>
          {accountLine}
          {WORDS.checking.body}
        </Slip>
      )}
      {state.kind === 'settingUp' && (
        <Slip tone="waiting" title={WORDS.settingUp.title}>
          {accountLine}
          {WORDS.settingUp.body}
        </Slip>
      )}
      {state.kind === 'ready' && (
        <Slip tone="done" title={WORDS.ready.title}>
          {accountLine}
          {state.accepted ? WORDS.ready.acceptedBody : WORDS.ready.body}
        </Slip>
      )}
      {state.kind === 'held' && (
        <Slip tone="waiting" title={WORDS.held.title}>
          {accountLine}
          {WORDS.held.body(dateTimeOf(state.until))}
        </Slip>
      )}
      {mayChange && state.kind !== 'none' && !changing && (
        <Button
          variant="secondary"
          onClick={() => {
            setChanging(true);
            setRefused(false);
          }}
        >
          {WORDS.change}
        </Button>
      )}
      {!mayChange && <p className="tm-hint">{WORDS.readOnly.ownerOnly}</p>}
      {formOpen && (
        <form onSubmit={save} className="settings-form" noValidate>
          {step === 'details' && (
            <>
              {banks ? (
                <BankPicker
                  id={id}
                  banks={banks}
                  value={bankCode}
                  disabled={busy}
                  error={
                    accountNumber.length === 10 && !bankCode
                      ? WORDS.chooseBank
                      : undefined
                  }
                  onChange={setBankCode}
                />
              ) : (
                <p className="tm-hint">{WORDS.loading}</p>
              )}
              <InputField
                id={`${id}-number`}
                label={WORDS.numberLabel}
                inputMode="numeric"
                autoComplete="off"
                maxLength={10}
                value={accountNumber}
                // Not disabled while checking: that would take focus away on the 10th digit.
                disabled={busy}
                hint={
                  accountNumber.length > 0 && accountNumber.length < 10
                    ? WORDS.numberCount(accountNumber.length)
                    : undefined
                }
                error={numberError || undefined}
                onBlur={() => {
                  if (accountNumber.length > 0 && accountNumber.length < 10)
                    setNumberError(WORDS.numberShort);
                }}
                onChange={(event) => {
                  setAccountNumber(event.target.value.replace(/\D/g, ''));
                  setNumberError('');
                  setError('');
                }}
              />
              {nameCheck.kind === 'checking' && (
                <p role="status" className="bank-check">
                  <span className="bank-check__spin" aria-hidden="true" />
                  {WORDS.checkingName}
                </p>
              )}
              {nameCheck.kind === 'found' && (
                <div className="bank-found">
                  <span className="bank-found__tick" aria-hidden="true">
                    ✓
                  </span>
                  <InputField
                    id={`${id}-name`}
                    label={WORDS.nameLabel}
                    value={nameCheck.accountName}
                    readOnly
                  />
                </div>
              )}
              {nameCheck.kind === 'not_found' && (
                <p role="status" className="tm-hint">
                  {WORDS.notFound}
                </p>
              )}
              {nameCheck.kind === 'failed' && (
                <>
                  <Slip tone="error" title={WORDS.notSaved}>
                    {bankRefusal(nameCheck.code)}
                  </Slip>
                  {nameCheck.code !== 'RATE_LIMITED' && (
                    <Button
                      type="button"
                      variant="secondary"
                      onClick={() => {
                        if (checks.retry(key))
                          void run(key, bankCode, accountNumber);
                      }}
                    >
                      {WORDS.checkAgain}
                    </Button>
                  )}
                </>
              )}
              {nameCheck.kind === 'found' && (
                <Button
                  type="button"
                  disabled={busy}
                  aria-busy={busy}
                  onClick={() => void sendCode()}
                >
                  {busy ? WORDS.sendingCode : WORDS.sendCode}
                </Button>
              )}
              {error && (
                <Slip tone="error" title={WORDS.notSaved}>
                  {error}
                </Slip>
              )}
            </>
          )}
          {step === 'code' && (
            <>
              <p className="tm-hint">{WORDS.codeSent}</p>
              <CodeField
                id={`${id}-code`}
                label={WORDS.codeLabel}
                value={code}
                disabled={busy}
                error={codeError || undefined}
                onChange={(digits) => {
                  setCode(digits);
                  setCodeError('');
                }}
              />
              <Button type="submit" disabled={busy} aria-busy={busy}>
                {busy ? WORDS.saving : WORDS.save}
              </Button>
              {resent && <p role="status">{WORDS.newCode}</p>}
              <Button
                type="button"
                variant="secondary"
                disabled={busy}
                onClick={() => void sendCode()}
              >
                {WORDS.sendNewCode}
              </Button>
              {error && (
                <Slip tone="error" title={WORDS.notSaved}>
                  {error}
                </Slip>
              )}
            </>
          )}
          {state.kind !== 'none' && (
            <Button
              type="button"
              variant="secondary"
              disabled={busy}
              onClick={() => {
                setChanging(false);
                resetForm();
              }}
            >
              {WORDS.cancel}
            </Button>
          )}
        </form>
      )}
    </div>
  );
}
