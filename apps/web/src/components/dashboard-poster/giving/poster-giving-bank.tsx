'use client';
import type { ReactNode } from 'react';
import { GIVING_SETTLEMENT_COPY } from '@tipme/contracts/copy';
import { Skeleton } from '@tipme/ui';
import type { SectionHandles } from '@/app/dashboard/giving/giving-shell';
import { useSettlementBank } from '@/app/dashboard/giving/sections/use-settlement-bank';
import { BankPicker } from '@/components/account/bank-picker';
import { CodeField } from '@/components/account/code-field';
import { bankRefusal } from '@/lib/giving/settlement-bank';
import { dateTimeOf } from '@/lib/lagos-time';
import { bankSay, bankTone, FOUND } from '@/lib/poster-giving-bank';
import { Failed, Slip, WarnIcon } from './poster-giving-setup-parts';

// The poster "Your organisation's bank" (the Giving board's G13, 15 Dec 2026), the body of its row
// under the Giving home's "Set up.", on the base scene. Presentation only: the state is the
// server's word, and the owner-only rule, the bank-name check (each pair asked once), the emailed
// code, the save, every refusal and the 24-hour wait are today's (useSettlementBank). The bank
// picker is today's (on a phone, "Choose your bank" with Popular and All banks). The full account
// number is typed here and never kept or shown again.

const WORDS = GIVING_SETTLEMENT_COPY.bank;
const say = bankSay(WORDS.lead);

function Body({ children }: { children: ReactNode }) {
  return <div className="dpgu">{children}</div>;
}

export function PosterBank({ organisation, bank }: SectionHandles) {
  const {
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
  } = useSettlementBank(organisation, bank);

  if (read.kind === 'loading')
    return (
      <Body>
        <Skeleton label={WORDS.loading} />
      </Body>
    );
  if (read.kind === 'failed')
    return (
      <Body>
        <Failed title={WORDS.loadFailed} onRetry={bank.reload} />
      </Body>
    );

  /** The bank's name and last four, then the state's words (board: "Example Bank ••1234. …"). */
  const withAccount = (body: string) =>
    state.kind === 'none' ? (
      <span>{body}</span>
    ) : (
      <span>
        <span role="status">{WORDS.account(state.bankName, state.last4)}</span>.{' '}
        {body}
      </span>
    );

  const shown =
    refused && state.kind === 'none'
      ? { title: WORDS.refused.title, body: <span>{WORDS.refused.body}</span> }
      : state.kind === 'none'
        ? {
            title: WORDS.none.title,
            body: (
              <span>{mayChange ? WORDS.none.body : WORDS.readOnly.none}</span>
            ),
          }
        : state.kind === 'checking'
          ? {
              title: WORDS.checking.title,
              body: withAccount(WORDS.checking.body),
            }
          : state.kind === 'settingUp'
            ? {
                title: WORDS.settingUp.title,
                body: withAccount(WORDS.settingUp.body),
              }
            : state.kind === 'ready'
              ? {
                  title: WORDS.ready.title,
                  body: withAccount(
                    state.accepted
                      ? WORDS.ready.acceptedBody
                      : WORDS.ready.body,
                  ),
                }
              : {
                  title: WORDS.held.title,
                  body: withAccount(WORDS.held.body(dateTimeOf(state.until))),
                };

  const notSaved = (words: string, actions?: ReactNode) => (
    <Slip
      tone="error"
      title={WORDS.notSaved}
      testId="giving-bank-not-saved"
      role="alert"
      actions={actions}
    >
      <span>{words}</span>
    </Slip>
  );

  const numberHint =
    accountNumber.length > 0 && accountNumber.length < 10
      ? WORDS.numberCount(accountNumber.length)
      : null;

  return (
    <Body>
      <p className="dpgu-p">
        {say.before}
        {say.em && <em>{say.em}</em>}
        {say.after}
      </p>
      <Slip
        tone={bankTone(state.kind, refused)}
        title={shown.title}
        testId="giving-bank"
        state={refused && state.kind === 'none' ? 'refused' : state.kind}
        actions={
          mayChange &&
          state.kind !== 'none' &&
          !changing && (
            <button
              type="button"
              className="dp-pill dpgu-sm dpgu-pill-ghost"
              onClick={startChange}
            >
              {WORDS.change}
            </button>
          )
        }
      >
        {shown.body}
      </Slip>
      {/* Today's refusal shows whatever is on file, so changing a bank that is refused says why. */}
      {refused && state.kind !== 'none' && (
        <Slip
          tone="unsure"
          title={WORDS.refused.title}
          testId="giving-bank-refused"
        >
          <span>{WORDS.refused.body}</span>
        </Slip>
      )}
      {!mayChange && <p className="dpgu-hint">{WORDS.readOnly.ownerOnly}</p>}
      {formOpen && (
        <form
          onSubmit={save}
          className="dpgu dpgu-card dpgu-bankform"
          noValidate
        >
          {step === 'details' && (
            <>
              <div className="dpgt-form">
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
                  <p className="dpgu-hint">{WORDS.loading}</p>
                )}
                <div className="dpgt-field">
                  <label htmlFor={`${id}-number`}>{WORDS.numberLabel}</label>
                  <input
                    id={`${id}-number`}
                    className={`dpgt-inp${numberError ? ' dpgu-badinp' : ''}`}
                    inputMode="numeric"
                    autoComplete="off"
                    maxLength={10}
                    value={accountNumber}
                    // Not disabled while checking: that would take focus away on the 10th digit.
                    disabled={busy}
                    aria-invalid={Boolean(numberError)}
                    aria-describedby={
                      [
                        numberHint ? `${id}-number-hint` : '',
                        numberError ? `${id}-number-error` : '',
                      ]
                        .filter(Boolean)
                        .join(' ') || undefined
                    }
                    onBlur={leaveNumber}
                    onChange={(event) => typeNumber(event.target.value)}
                  />
                  {numberHint && (
                    <p id={`${id}-number-hint`} className="dpgt-hint">
                      {numberHint}
                    </p>
                  )}
                  {numberError && (
                    <p
                      id={`${id}-number-error`}
                      className="dpgu-err"
                      role="alert"
                    >
                      <WarnIcon />
                      {numberError}
                    </p>
                  )}
                </div>
                {nameCheck.kind === 'found' && (
                  <div className="dpgt-field dpgt-full">
                    <label htmlFor={`${id}-name`}>{WORDS.nameLabel}</label>
                    <input
                      id={`${id}-name`}
                      className="dpgt-inp"
                      value={nameCheck.accountName}
                      readOnly
                      aria-describedby={`${id}-found`}
                    />
                    <p id={`${id}-found`} className="dpgu-found">
                      <span aria-hidden="true">✓</span> {FOUND}
                    </p>
                  </div>
                )}
              </div>
              {nameCheck.kind === 'checking' && (
                <p role="status" className="dpgu-checking">
                  {WORDS.checkingName}
                </p>
              )}
              {nameCheck.kind === 'not_found' && (
                <p role="status" className="dpgu-hint">
                  {WORDS.notFound}
                </p>
              )}
              {nameCheck.kind === 'failed' &&
                notSaved(
                  bankRefusal(nameCheck.code),
                  nameCheck.code !== 'RATE_LIMITED' && (
                    <button
                      type="button"
                      className="dp-pill dpgu-sm dpgu-pill-ghost"
                      onClick={checkAgain}
                    >
                      {WORDS.checkAgain}
                    </button>
                  ),
                )}
              {error && notSaved(error)}
              {nameCheck.kind === 'found' && (
                <div className="dpgu-btns">
                  <button
                    type="button"
                    className="dp-pill dpgu-pill dpgu-pill-p"
                    disabled={busy}
                    aria-busy={busy}
                    onClick={() => void sendCode()}
                  >
                    {busy ? WORDS.sendingCode : WORDS.sendCode}
                  </button>
                </div>
              )}
            </>
          )}
          {step === 'code' && (
            <>
              <p className="dpgu-hint">{WORDS.codeSent}</p>
              <CodeField
                id={`${id}-code`}
                label={WORDS.codeLabel}
                value={code}
                disabled={busy}
                error={codeError || undefined}
                onChange={typeCode}
              />
              {resent && (
                <p role="status" className="dpgu-status dpgu-ok">
                  {WORDS.newCode}
                </p>
              )}
              <div className="dpgu-btns">
                <button
                  type="submit"
                  className="dp-pill dpgu-pill dpgu-pill-p"
                  disabled={busy}
                  aria-busy={busy}
                >
                  {busy ? WORDS.saving : WORDS.save}
                </button>
                <button
                  type="button"
                  className="dp-pill dpgu-pill dpgu-pill-ghost"
                  disabled={busy}
                  onClick={() => void sendCode()}
                >
                  {WORDS.sendNewCode}
                </button>
              </div>
              {error && notSaved(error)}
            </>
          )}
          {state.kind !== 'none' && (
            <div className="dpgu-btns">
              <button
                type="button"
                className="dp-pill dpgu-sm dpgu-pill-ghost"
                disabled={busy}
                onClick={cancelChange}
              >
                {WORDS.cancel}
              </button>
            </div>
          )}
        </form>
      )}
    </Body>
  );
}
