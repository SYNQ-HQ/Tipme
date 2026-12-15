'use client';
import { GIVING_SETTLEMENT_COPY } from '@tipme/contracts/copy';
import { Button, InputField, Skeleton, Slip } from '@tipme/ui';
import { BankPicker } from '@/components/account/bank-picker';
import { CodeField } from '@/components/account/code-field';
import { LoadFailed } from '@/components/dashboard/load-failed';
import { bankRefusal } from '@/lib/giving/settlement-bank';
import { dateTimeOf } from '@/lib/lagos-time';
import type { SectionHandles } from '../giving-shell';
import { useSettlementBank } from './use-settlement-bank';

const WORDS = GIVING_SETTLEMENT_COPY.bank;

/**
 * The owner's "Your organisation's bank" card (slice 3a, spec §8): where the organisation's money
 * is paid out. The state is the server's word: none, we're checking the name, ready, or held for
 * 24 hours after a change. Adding or changing a bank is three steps: the account (the bank's own
 * name for it is read and shown), a code emailed to the owner, and save. A name that does not
 * match the registered name is refused with nothing kept, and the owner is told kindly to try
 * another account. The full number is typed here and never kept or shown again. Its state and
 * steps are useSettlementBank(), shared with the poster card.
 */
export function SettlementBankSection({ organisation, bank }: SectionHandles) {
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

  if (read.kind === 'loading') return <Skeleton label={WORDS.loading} />;
  if (read.kind === 'failed')
    return <LoadFailed dense title={WORDS.loadFailed} onRetry={bank.reload} />;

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
        <Button variant="secondary" onClick={startChange}>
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
                onBlur={leaveNumber}
                onChange={(event) => typeNumber(event.target.value)}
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
                      onClick={checkAgain}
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
                onChange={typeCode}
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
              onClick={cancelChange}
            >
              {WORDS.cancel}
            </Button>
          )}
        </form>
      )}
    </div>
  );
}
