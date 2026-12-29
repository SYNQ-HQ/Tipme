'use client';
import { useCallback, useEffect, useId, useReducer, useState } from 'react';
import type { FormEvent, ReactNode } from 'react';
import type {
  PayoutBank,
  PayoutBankResolveResponse,
  OwnPayoutDestinationState,
  OwnPayoutDestinationView,
  PayoutDestinationState,
  PayoutDestinationView,
} from '@tipme/contracts';
import { Button, Card, InputField, Slip } from '@tipme/ui';
import { bankFormMessage } from '@/lib/bank-form-words';
import { NameChecks, nameCheckKey } from '@/lib/name-check';
import { apiFetch } from '@/lib/session-client';
import { BankPicker } from './bank-picker';
import { CodeField } from './code-field';

const STATUS_WORDS: Record<PayoutDestinationView['status'], string> = {
  usable: 'Usable',
  pending_review: 'Being checked',
  rejected: 'Rejected',
};

/** A bank form's refusal in words; the You collect form (withdraw/collect-bank-form.tsx) shares them. */
export const messageFor = bankFormMessage;

/** Refusals of the code itself: nothing was spent, so the code step stays. */
export const CODE_REFUSALS: ReadonlySet<string> = new Set([
  'CODE_INVALID',
  'CODE_EXPIRED',
  'SIGN_IN_LOCKED',
]);

/**
 * A failed name check. The limit (10 a day per person) gets its own words: another try can't work
 * until tomorrow, so the card offers none. Proposed copy, awaiting the owner.
 */
function checkMessageFor(code: string): string {
  return code === 'RATE_LIMITED'
    ? 'You’ve used today’s account checks. Try again tomorrow.'
    : messageFor(code);
}

type Step = 'details' | 'code';

/** A saved bank as a card shows it: the bank's name, the last four digits and a word on its state. */
export type SavedBank = {
  bankName: string;
  last4: string;
  status: string;
  /** The account holder's name, when the owner's own read has one (the poster Settings only). */
  accountName?: string | null;
  /** It can't be paid to yet, for the reason `status` says. */
  waiting?: boolean;
};

/**
 * How a caller draws the saved bank and its Change action (the poster Settings' bank card row).
 * `change` is null while the bank can't be changed. Left out, each card draws its own line and
 * button exactly as before.
 */
export type SavedBankRow = (
  bank: SavedBank,
  change: (() => void) | null,
) => ReactNode;

/**
 * The bank account withdrawals go to. Adding or changing one takes a code from the owner's email.
 * A business's Money section (R2-B) reuses it with the business's own destination routes, which
 * take the same requests and answer the same shapes.
 */
export function GetPaidCard({
  destinationPath = '/v1/me/payout-destination',
  anchor = 'get-paid',
  intro = 'The bank account your withdrawals go to.',
  title = 'Bank account',
  savedRow,
  onBank,
  onSaved,
  bankWord = null,
  nameFromBank = false,
}: {
  destinationPath?: string;
  anchor?: string;
  intro?: string;
  /** The card's heading; null where its section already has that title (Settings). */
  title?: string | null;
  savedRow?: SavedBankRow;
  /**
   * Told the saved bank's state each time it is read or saved ('none' when there is none, 'failed'
   * when the read failed), for the
   * direct page's numbered steps (audit #13). Left out, nothing changes.
   */
  onBank?: (bank: 'none' | 'failed' | PayoutDestinationView['status']) => void;
  /** Told once a bank is saved here, so the caller reads again what can be withdrawn. */
  onSaved?: () => void;
  /** The saved bank's word while TipMe holds it back (a business's checks); null shows its own. */
  bankWord?: string | null;
  /**
   * The server takes only the bank's own name for the account (a business, 27 Dec 2026): with none
   * found there is nothing to type, so the card asks for another number before a code is spent.
   */
  nameFromBank?: boolean;
} = {}) {
  const id = useId();
  const [state, setState] = useState<
    | { kind: 'loading' }
    | { kind: 'failed' }
    | {
        kind: 'ready';
        destination:
          (PayoutDestinationView & Partial<OwnPayoutDestinationView>) | null;
        bankChangesFrom: string | null;
        banks: PayoutBank[];
      }
  >({ kind: 'loading' });
  const [changing, setChanging] = useState(false);
  const [step, setStep] = useState<Step>('details');
  const [bankCode, setBankCode] = useState('');
  const [accountNumber, setAccountNumber] = useState('');
  // "Enter your 10-digit account number." once the field is left short; cleared on the next change.
  const [numberError, setNumberError] = useState('');
  const [typedName, setTypedName] = useState('');
  const [code, setCode] = useState('');
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState('');
  const [resent, setResent] = useState(false);

  const load = useCallback(async () => {
    const [destination, banks] = await Promise.all([
      apiFetch<PayoutDestinationState | OwnPayoutDestinationState>(
        destinationPath,
      ),
      apiFetch<PayoutBank[]>('/v1/payout-banks'),
    ]);
    setState(
      destination.ok && banks.ok
        ? {
            kind: 'ready',
            destination: destination.data.destination,
            bankChangesFrom: destination.data.bankChangesFrom,
            banks: banks.data,
          }
        : { kind: 'failed' },
    );
  }, [destinationPath]);

  useEffect(() => {
    void (async () => {
      await load();
    })();
  }, [load]);

  const bankState =
    state.kind === 'ready'
      ? (state.destination?.status ?? 'none')
      : state.kind === 'failed'
        ? 'failed'
        : null;
  useEffect(() => {
    if (bankState) onBank?.(bankState);
  }, [bankState, onBank]);

  // This page draws itself after the browser has looked for the anchor, so links to #get-paid
  // (the withdraw page and payout emails) would otherwise land at the top. Instant, so reduced
  // motion needs no special case; again once loaded, as the card's height has changed.
  const loaded = state.kind !== 'loading';
  useEffect(() => {
    if (location.hash === `#${anchor}`)
      document.getElementById(anchor)?.scrollIntoView();
  }, [loaded, anchor]);

  const resetForm = () => {
    setStep('details');
    setBankCode('');
    setAccountNumber('');
    setNumberError('');
    setTypedName('');
    setCode('');
    setError('');
    setResent(false);
  };

  // Every name check this card has made, by bank and number, kept for as long as the card is
  // mounted (resetForm leaves it), so a pair is never checked twice: the partner allows 10 a
  // day. Mutable on purpose, so claiming a check is synchronous. Its keys hold the full account
  // number, so it is never rendered, stored or logged.
  const [checks] = useState(() => new NameChecks());
  const [, redraw] = useReducer((n: number) => n + 1, 0);
  const key = nameCheckKey(bankCode, accountNumber);
  const run = useCallback(
    async (claimed: string, bank: string, number: string) => {
      redraw();
      const result = await apiFetch<PayoutBankResolveResponse>(
        `${destinationPath}/resolve`,
        { method: 'POST', body: { bankCode: bank, accountNumber: number } },
      );
      // Stored for its own pair: a late answer never shows against a newer number.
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
    [checks, destinationPath],
  );
  useEffect(() => {
    if (checks.claim(key)) void run(key, bankCode, accountNumber);
  }, [checks, key, bankCode, accountNumber, run]);
  const nameCheck = checks.view(key);

  const accountName =
    nameCheck.kind === 'found'
      ? nameCheck.accountName
      : nameCheck.kind === 'not_found' && !nameFromBank
        ? typedName.trim()
        : '';

  const sendCode = async () => {
    if (!accountName) {
      setError('Enter the name on the account.');
      return;
    }
    setBusy(true);
    setError('');
    // The email names this account, and the code saves no other.
    const result = await apiFetch(`${destinationPath}/code`, {
      method: 'POST',
      body: { bankCode, accountNumber },
    });
    setBusy(false);
    if (!result.ok) {
      setError(messageFor(result.code, result.retryAfterSeconds));
      return;
    }
    setResent(step === 'code');
    setCode('');
    setStep('code');
  };

  const save = async (event: FormEvent<HTMLFormElement>) => {
    event.preventDefault();
    if (busy) return;
    if (!/^\d{6}$/.test(code)) {
      setError('Enter the 6-digit code from your email.');
      return;
    }
    setBusy(true);
    setError('');
    const result = await apiFetch<PayoutDestinationView | null>(
      destinationPath,
      {
        method: 'PUT',
        body: { bankCode, accountNumber, accountName, emailCode: code },
      },
    );
    setBusy(false);
    if (!result.ok) {
      setCode('');
      setResent(false);
      if (result.code === 'BANK_CHANGE_HELD') void load();
      // A wrong, late or locked code spends nothing: the code step stays, with its own words.
      const codeStays = CODE_REFUSALS.has(result.code);
      setError(
        codeStays
          ? messageFor(result.code)
          : // The code is spent once it is right, so another try needs a new one.
            `${messageFor(result.code)} You’ll need a new code to try again.`,
      );
      if (!codeStays) setStep('details');
      return;
    }
    setState((current) =>
      current.kind === 'ready'
        ? { ...current, destination: result.data }
        : current,
    );
    setChanging(false);
    resetForm();
    onSaved?.();
  };

  if (state.kind === 'loading')
    return (
      <Card id={anchor} className="settings-section" aria-busy="true">
        {title && <h3>{title}</h3>}
        <p className="tm-hint">Checking your bank account…</p>
      </Card>
    );
  if (state.kind === 'failed')
    return (
      <Card id={anchor} className="settings-section">
        {title && <h3>{title}</h3>}
        <Slip
          tone="error"
          title="Couldn’t load your bank account"
          actions={
            <Button variant="secondary" onClick={() => void load()}>
              Try again
            </Button>
          }
        >
          Please try again.
        </Slip>
      </Card>
    );

  const { destination, banks, bankChangesFrom } = state;
  const showForm =
    !bankChangesFrom &&
    (changing || !destination || destination.status === 'rejected');

  return (
    <Card id={anchor} className="settings-section">
      {title && <h3>{title}</h3>}
      <p className="tm-hint">{intro}</p>
      {destination &&
        (savedRow ? (
          savedRow(
            {
              bankName: destination.bankName,
              last4: destination.last4,
              status: bankWord ?? STATUS_WORDS[destination.status],
              accountName: destination.accountName,
              waiting: bankWord !== null,
            },
            !showForm && !bankChangesFrom ? () => setChanging(true) : null,
          )
        ) : (
          <p role="status">
            {destination.bankName} ••{destination.last4}:{' '}
            <strong>{bankWord ?? STATUS_WORDS[destination.status]}</strong>
          </p>
        ))}
      {destination?.status === 'pending_review' && (
        <p className="tm-hint">
          You can withdraw once it’s confirmed. We’ll keep checking.
        </p>
      )}
      {destination?.status === 'rejected' && (
        <p className="tm-hint">
          Our payment partner can’t pay to this account. Please add another.
        </p>
      )}
      {bankChangesFrom && (
        <Slip title="Bank changes are paused for now">
          You changed your sign-in email recently, so for your security your
          bank account can’t be added or changed until{' '}
          {new Date(bankChangesFrom).toLocaleString(undefined, {
            dateStyle: 'medium',
            timeStyle: 'short',
          })}
          .
          {destination?.status === 'usable' &&
            ` Withdrawals keep going to ${destination.bankName} ••${destination.last4}.`}
        </Slip>
      )}
      {!showForm && !bankChangesFrom && !(savedRow && destination) && (
        <Button variant="secondary" onClick={() => setChanging(true)}>
          Change bank account
        </Button>
      )}
      {showForm && (
        <form onSubmit={save} className="settings-form" noValidate>
          {step === 'details' && (
            <>
              <BankPicker
                id={id}
                banks={banks}
                value={bankCode}
                disabled={busy}
                error={
                  accountNumber.length === 10 && !bankCode
                    ? 'Choose your bank.'
                    : undefined
                }
                onChange={setBankCode}
              />
              <InputField
                id={`${id}-number`}
                label="Account number"
                inputMode="numeric"
                autoComplete="off"
                maxLength={10}
                value={accountNumber}
                // busy is sending a code or saving, never checking: disabling the field while
                // checking would take focus away on the 10th digit.
                disabled={busy}
                hint={
                  accountNumber.length > 0 && accountNumber.length < 10
                    ? `${accountNumber.length} of 10`
                    : undefined
                }
                error={numberError || undefined}
                onBlur={() => {
                  if (accountNumber.length > 0 && accountNumber.length < 10)
                    setNumberError('Enter your 10-digit account number.');
                }}
                onChange={(event) => {
                  setAccountNumber(event.target.value.replace(/\D/g, ''));
                  setNumberError('');
                }}
              />
              {nameCheck.kind === 'checking' && (
                <p role="status" className="bank-check">
                  <span className="bank-check__spin" aria-hidden="true" />
                  Checking the name at your bank…
                </p>
              )}
              {nameCheck.kind === 'found' && (
                <div className="bank-found">
                  <span className="bank-found__tick" aria-hidden="true">
                    ✓
                  </span>
                  <InputField
                    id={`${id}-name`}
                    label="Name on the account"
                    value={nameCheck.accountName}
                    readOnly
                  />
                </div>
              )}
              {nameCheck.kind === 'not_found' && nameFromBank && (
                <Slip tone="error" title="We couldn’t find this account">
                  {messageFor('BANK_NAME_UNKNOWN')}
                </Slip>
              )}
              {nameCheck.kind === 'not_found' && !nameFromBank && (
                <InputField
                  id={`${id}-name`}
                  label="Name on the account"
                  hint="We couldn’t find this name at the bank. Enter it as your bank shows it."
                  maxLength={100}
                  value={typedName}
                  disabled={busy}
                  onChange={(event) => setTypedName(event.target.value)}
                />
              )}
              {nameCheck.kind === 'failed' && (
                <>
                  <Slip tone="error" title="Not saved">
                    {checkMessageFor(nameCheck.code)}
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
                      Check again
                    </Button>
                  )}
                </>
              )}
              {(nameCheck.kind === 'found' ||
                (nameCheck.kind === 'not_found' && !nameFromBank)) && (
                <Button
                  type="button"
                  disabled={busy}
                  onClick={() => void sendCode()}
                >
                  {busy ? 'Sending…' : 'Email me a code'}
                </Button>
              )}
            </>
          )}
          {step === 'code' && (
            <>
              <p className="tm-hint">
                We’ve sent a code to your email. Enter it to save this bank
                account.
              </p>
              <CodeField
                id={`${id}-code`}
                label="6-digit code"
                value={code}
                disabled={busy}
                onChange={setCode}
              />
              <Button type="submit" disabled={busy}>
                {busy ? 'Saving…' : 'Save bank account'}
              </Button>
              {resent && <p role="status">We’ve sent a new code.</p>}
              <Button
                type="button"
                variant="secondary"
                disabled={busy}
                onClick={() => void sendCode()}
              >
                Send a new code
              </Button>
              {!changing && (
                <Button
                  type="button"
                  variant="secondary"
                  disabled={busy}
                  onClick={resetForm}
                >
                  Cancel
                </Button>
              )}
            </>
          )}
          {error && (
            <Slip tone="error" title="Not saved">
              {error}
            </Slip>
          )}
          {changing && (
            <Button
              type="button"
              variant="secondary"
              disabled={busy}
              onClick={() => {
                setChanging(false);
                resetForm();
              }}
            >
              {step === 'code' ? 'Cancel' : 'Keep my current account'}
            </Button>
          )}
        </form>
      )}
    </Card>
  );
}
