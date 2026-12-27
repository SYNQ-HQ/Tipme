'use client';
import { useEffect, useRef, useState } from 'react';
import type {
  GivingOrganisationDetail,
  OrganisationBankView,
} from '@tipme/contracts';
import { GIVING_SETTLEMENT_COPY } from '@tipme/contracts/copy';
import { useSettlementBank } from '@/app/dashboard/giving/sections/use-settlement-bank';
import { BankPicker } from '@/components/account/bank-picker';
import { NavIcon } from '@/components/dashboard-poster/nav-icons';
import type { BankHandle } from '@/lib/giving/giving-settlement-api';
import { bankCardState, bankRefusal } from '@/lib/giving/settlement-bank';
import { bankNote } from '@/lib/redesign-giving-money';
import { bankLabel } from '@/lib/withdrawal-bank';
import { Bone } from './parts';
import { Field, Main, Problem, Quiet, SetSheet } from './settings-parts';
import { DigitsField } from './withdraw-pin';

const WORDS = GIVING_SETTLEMENT_COPY.bank;

/** The organisation's bank and whether its form is open. The steps and rules are today's hook. */
export function useGivingBank(
  organisation: GivingOrganisationDetail,
  bank: BankHandle,
  toBank: boolean,
) {
  const [asked, setAsked] = useState(false);
  const [saved, setSaved] = useState<OrganisationBankView | null>(null);
  // When the page was opened: what "tomorrow" is measured from.
  const [now, setNow] = useState(() => Date.now());
  const form = useSettlementBank(organisation, {
    ...bank,
    set: (next) => {
      bank.set(next);
      setNow(Date.now());
      setSaved(next);
    },
  });
  const none = form.read.kind === 'ready' && form.state.kind === 'none';
  const open = () => {
    if (!none) form.startChange();
    setAsked(true);
  };
  const close = () => {
    form.cancelChange();
    setAsked(false);
    setSaved(null);
    // The address stops asking for the form, or it would open again on the way back.
    if (toBank) location.replace('#money');
  };
  return {
    form,
    now,
    saved,
    shown: asked || saved !== null || (toBank && none && form.mayChange),
    open,
    close,
    /** Another account: the form again, empty. */
    again: () => {
      form.cancelChange();
      if (!none) form.startChange();
    },
  };
}

/** Adding or changing the bank: the account and its name, the emailed code, saved. */
export function GivingBankSheet({
  ours: { form, now, saved, shown, close, again },
  online,
}: {
  ours: ReturnType<typeof useGivingBank>;
  online: boolean;
}) {
  const code = useRef<HTMLInputElement>(null);
  const done = useRef<HTMLDivElement>(null);
  const step = saved ? 'saved' : form.step;
  useEffect(() => {
    if (step === 'code') code.current?.focus();
    if (step === 'saved') done.current?.focus();
  }, [step]);
  if (!shown) return null;
  const {
    id,
    state,
    refused,
    banks,
    bankCode,
    setBankCode,
    accountNumber,
    numberError,
    busy,
    error,
    codeError,
    resent,
    nameCheck,
    sendCode,
    save,
    typeNumber,
    leaveNumber,
    typeCode,
    checkAgain,
  } = form;

  if (saved) {
    const now_ = bankCardState(saved, now);
    const note = bankNote(now_, now);
    return (
      <SetSheet title="Bank account saved" onClose={close}>
        <div ref={done} tabIndex={-1} className="dr-give__step">
          <p className="dr-soft">
            <b>{bankLabel(saved)}</b>
          </p>
          <p className="dr-soft">
            {note
              ? `${note.title}. ${note.words}`
              : 'Gifts are paid out to it.'}
          </p>
        </div>
        <Main type="button" onClick={close}>
          Done
        </Main>
      </SetSheet>
    );
  }
  if (form.step === 'code')
    return (
      <SetSheet title="Check your email" busy={busy} onClose={close}>
        <p className="dr-soft">
          Enter the 6 digits we sent you to save this bank account, ending{' '}
          {accountNumber.slice(-4)}.
        </p>
        <form noValidate onSubmit={(event) => void save(event)}>
          <DigitsField
            label="6-digit code"
            length={6}
            value={form.code}
            onChange={typeCode}
            problem={codeError}
            inputRef={code}
          />
          <Problem text={error} />
          <Main busy={busy} disabled={!online}>
            {!online
              ? 'Save when you’re back online'
              : busy
                ? 'Saving…'
                : 'Save bank account'}
          </Main>
        </form>
        <p className="dr-fine" role="status">
          {resent ? 'We’ve sent a new code.' : ''}
        </p>
        <div className="dr-pairbtns">
          <Quiet disabled={busy} onClick={again}>
            Change account
          </Quiet>
          <Quiet disabled={busy || !online} onClick={() => void sendCode()}>
            New code
          </Quiet>
        </div>
      </SetSheet>
    );
  const found = nameCheck.kind === 'found';
  return (
    <SetSheet
      title={state.kind === 'none' ? 'Add bank account' : 'Change bank account'}
      busy={busy}
      onClose={close}
    >
      <form
        noValidate
        className="dr-give__bank"
        onSubmit={(event) => {
          event.preventDefault();
          if (found) void sendCode();
          else leaveNumber();
        }}
      >
        {refused && accountNumber === '' && (
          <p className="dr-problem" role="alert">
            {WORDS.refused.body}
          </p>
        )}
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
          <div role="status" className="dr-bones">
            <span className="sr-only">Loading the banks</span>
            <Bone height={76} />
          </div>
        )}
        <Field
          id={`${id}-number`}
          label="Account number"
          inputMode="numeric"
          autoComplete="off"
          maxLength={10}
          value={accountNumber}
          // Not disabled while the name is asked for: that would take the focus away.
          disabled={busy}
          error={numberError || undefined}
          onBlur={leaveNumber}
          onChange={(event) => typeNumber(event.target.value)}
        />
        <div role="status">
          {nameCheck.kind === 'checking' ? (
            <p className="dr-hint">Asking the bank for the name…</p>
          ) : found ? (
            <div className="dr-bank">
              <i aria-hidden="true">
                <NavIcon name="check" />
              </i>
              <span>
                <small>Name on the account</small>
                <b>{nameCheck.accountName}</b>
              </span>
            </div>
          ) : nameCheck.kind === 'not_found' ? (
            <p className="dr-problem">{WORDS.notFound}</p>
          ) : nameCheck.kind === 'failed' ? (
            <p className="dr-problem">{bankRefusal(nameCheck.code)}</p>
          ) : (
            <p className="dr-hint">It must be in your registered name.</p>
          )}
        </div>
        <Problem text={error} />
        {nameCheck.kind === 'failed' && nameCheck.code !== 'RATE_LIMITED' ? (
          <Main type="button" disabled={!online} onClick={checkAgain}>
            Check again
          </Main>
        ) : (
          <Main
            busy={busy}
            disabled={!online || (!found && !!accountNumber[9])}
          >
            {!online
              ? 'Continue when you’re back online'
              : busy
                ? 'Sending…'
                : found
                  ? 'Email me a code'
                  : 'Continue'}
          </Main>
        )}
      </form>
    </SetSheet>
  );
}
