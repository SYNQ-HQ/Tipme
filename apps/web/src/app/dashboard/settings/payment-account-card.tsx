'use client';
import { useCallback, useEffect, useId, useState } from 'react';
import type { FormEvent } from 'react';
import {
  DEFAULT_PAYMENT_COUNTRY,
  PAYMENT_COUNTRIES,
  type BachsOnboardingResponse,
  type BachsPaymentAccountStatus,
  type PaymentCountryCode,
} from '@tipme/contracts';
import { Button, Card, Slip } from '@tipme/ui';
import { useRecipient } from '@/components/account/recipient-context';
import { useLiveEvents } from '@/components/live/live-provider';
import { apiFetch } from '@/lib/session-client';
import {
  onboardingRequirements,
  requirementWords,
} from '@/lib/owner-attention';
import {
  paymentAccountCopy,
  type PaymentAccountCopy,
} from '@/lib/payment-account-copy';

const PAYMENTS_CHANGED = ['payments.changed'] as const;

type Load =
  | { kind: 'loading' }
  | { kind: 'failed' }
  | { kind: 'ready'; account: BachsPaymentAccountStatus };

const messageFor = (code: string, copy: PaymentAccountCopy): string => {
  if (code === 'EMAIL_VERIFICATION_REQUIRED') return copy.verifyEmailFirst;
  if (code === 'COUNTRY_NOT_SUPPORTED')
    return 'Payment accounts can’t be set up in that country yet. Choose a country from the list.';
  if (code === 'PROVIDER_OUTCOME_UNKNOWN')
    return 'We couldn’t confirm whether your payment account was created. TipMe support will check it. Please don’t try again.';
  return 'We couldn’t reach our payment partner. Please try again in a moment.';
};

/**
 * The payment account's read and setup, as the old card had them: the same read, the same return
 * from the partner's page (re-checked by the server, never trusted from the URL), the same live
 * updates and the same request. The direct page's numbered steps (audit #13) draw it as step 1 and
 * step 3; nothing here changed but where it is drawn.
 */
export function usePaymentAccount() {
  const [load, setLoad] = useState<Load>({ kind: 'loading' });
  const [country, setCountry] = useState<PaymentCountryCode>(
    DEFAULT_PAYMENT_COUNTRY,
  );
  const [entityType, setEntityType] = useState<'individual' | 'company'>(
    'individual',
  );
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState('');
  const { refreshAttention } = useRecipient();

  const readCard = useCallback(async () => {
    const result = await apiFetch<BachsPaymentAccountStatus>(
      '/v1/me/payment-account',
    );
    // A failed re-read keeps the last good account on screen (review M5): only a first read that
    // fails says so, so the steps never collapse back to the old cards on a blip.
    setLoad((prev) =>
      result.ok
        ? { kind: 'ready', account: result.data }
        : prev.kind === 'ready'
          ? prev
          : { kind: 'failed' },
    );
  }, []);
  const refresh = useCallback(async () => {
    await readCard();
    // The dashboard's "needs your attention" notice reads the same account.
    refreshAttention();
  }, [readCard, refreshAttention]);
  // Changed by our payment partner's update or another tab (live updates). The shell re-reads the
  // notice itself, so only the card is read here.
  useLiveEvents(PAYMENTS_CHANGED, readCard, { resync: false });

  useEffect(() => {
    const returning =
      new URLSearchParams(location.search).get('payment-account') === 'return';
    void (async () => {
      // Coming back from onboarding: the server re-checks with the provider; the URL proves nothing.
      // Only an account that already exists is re-synced, so a hand-made URL can't create one. No
      // country is sent: the API then only re-checks, and never creates an account.
      if (returning) {
        const current = await apiFetch<BachsPaymentAccountStatus>(
          '/v1/me/payment-account',
        );
        if (
          current.ok &&
          (current.data.status === 'ONBOARDING' ||
            current.data.status === 'RESTRICTED')
        )
          await apiFetch<BachsOnboardingResponse>(
            '/v1/me/payment-account/onboarding',
            {
              method: 'POST',
              body: { entityType: 'individual' },
            },
          );
        history.replaceState(null, '', location.pathname);
      }
      await refresh();
    })();
  }, [refresh]);

  const start = async (event: FormEvent<HTMLFormElement>) => {
    event.preventDefault();
    if (busy) return;
    setBusy(true);
    setError('');
    const result = await apiFetch<BachsOnboardingResponse>(
      '/v1/me/payment-account/onboarding',
      { method: 'POST', body: { country, entityType } },
    );
    if (!result.ok) {
      setBusy(false);
      setError(
        messageFor(
          result.code,
          paymentAccountCopy(
            load.kind === 'ready' ? load.account.environment : null,
          ),
        ),
      );
      await refresh();
      return;
    }
    if ('onboardingUrl' in result.data) {
      location.assign(result.data.onboardingUrl);
      return;
    }
    setBusy(false);
    await refresh();
  };

  return {
    load,
    refresh,
    start,
    busy,
    error,
    country,
    setCountry,
    entityType,
    setEntityType,
  };
}

export type PaymentAccount = ReturnType<typeof usePaymentAccount>;

/** Before the account is read, or when the read failed: the old card's words. */
export function PaymentAccountUnread({ payment }: { payment: PaymentAccount }) {
  if (payment.load.kind === 'loading')
    return (
      <Card id="payments" className="settings-section" aria-busy="true">
        <h3>{paymentAccountCopy(null).heading}</h3>
        <p className="tm-hint">Checking your payment account…</p>
      </Card>
    );
  return (
    <Card id="payments" className="settings-section">
      <h3>{paymentAccountCopy(null).heading}</h3>
      <Slip
        tone="error"
        title="Couldn’t load your payment account"
        actions={
          <Button variant="secondary" onClick={() => void payment.refresh()}>
            Try again
          </Button>
        }
      >
        Please try again.
      </Slip>
    </Card>
  );
}

const setupError = (error: string) =>
  error && (
    <Slip tone="error" title="Not set up">
      {error}
    </Slip>
  );

/**
 * Step 1, Set up your payment account: the old card's Country and Account type, and its button.
 * Done, it says so in a line; waiting, the old "we're checking" note.
 */
export function PaymentAccountSetup({
  payment,
  account,
}: {
  payment: PaymentAccount;
  account: BachsPaymentAccountStatus;
}) {
  const id = useId();
  const { busy, country, entityType } = payment;
  const status = account.status;
  const copy = paymentAccountCopy(account.environment);
  const pending = status === 'CREATING' || status === 'UNKNOWN';
  const started = status !== null && status !== 'FAILED' && !pending;
  return (
    <Card className="settings-section">
      {/* Once set up, the partner's page belongs to step 3 (review M3b). */}
      {!started && <p className="tm-hint">{copy.intro}</p>}
      {/* In test mode, step 1 keeps saying so once set up (G2 #3: not step 3's line any more). */}
      {started && copy.testLine && <p className="tm-hint">{copy.testLine}</p>}
      {pending && (
        <Slip title="We’re checking your account">
          We couldn’t confirm your payment account yet. TipMe support will check
          it; please don’t start again.
        </Slip>
      )}
      {started && <p role="status">Your payment account is set up.</p>}
      {!pending && !started && (
        <>
          <p role="status">
            Tips can’t be paid until you set up your payment account.
          </p>
          {setupError(payment.error)}
          <form onSubmit={payment.start} className="settings-form" noValidate>
            <div className="tm-field">
              <label htmlFor={`${id}-country`}>Country</label>
              <select
                id={`${id}-country`}
                className="tm-input"
                autoComplete="country"
                value={country}
                disabled={busy}
                aria-describedby={
                  country === 'NG' ? undefined : `${id}-country-hint`
                }
                onChange={(event) => {
                  const chosen = PAYMENT_COUNTRIES.find(
                    (option) => option.code === event.target.value,
                  );
                  if (chosen) payment.setCountry(chosen.code);
                }}
              >
                {PAYMENT_COUNTRIES.map((option) => (
                  <option key={option.code} value={option.code}>
                    {option.name} — {option.code}
                  </option>
                ))}
              </select>
              {country !== 'NG' && (
                <p id={`${id}-country-hint`} className="tm-hint">
                  TipMe pays out in naira to Nigerian bank accounts for now.
                </p>
              )}
            </div>
            <div className="tm-field">
              <label htmlFor={`${id}-entity`}>Account type</label>
              <select
                id={`${id}-entity`}
                className="tm-input"
                value={entityType}
                disabled={busy}
                onChange={(event) =>
                  payment.setEntityType(
                    event.target.value === 'company' ? 'company' : 'individual',
                  )
                }
              >
                <option value="individual">Individual</option>
                <option value="company">Company</option>
              </select>
            </div>
            <Button type="submit" disabled={busy}>
              {busy ? 'Opening…' : copy.setUp}
            </Button>
          </form>
        </>
      )}
    </Card>
  );
}

/**
 * Step 3, Confirm who you are: what is still needed, and the old card's Continue setup (the same
 * request, which for an account that exists only opens the partner's page again). It is always
 * there for an account that exists (review I2): Home's "Confirm who you are" reminder sends here.
 * Done, the old "Ready to receive tips". Words: the card's existing intro, no new ones (M3b).
 */
export function PaymentAccountConfirm({
  payment,
  account,
  waiting,
  primary,
}: {
  payment: PaymentAccount;
  account: BachsPaymentAccountStatus;
  /** Nothing more to give: our payment partner is finishing its check. */
  waiting: boolean;
  /** The current step: its button is the primary one; otherwise secondary. */
  primary: boolean;
}) {
  const copy = paymentAccountCopy(account.environment);
  const active = account.status === 'ACTIVE' && account.chargesEnabled;
  // An account that exists: Continue setup only re-opens the partner's page for it.
  const started =
    account.status === 'ONBOARDING' ||
    account.status === 'RESTRICTED' ||
    account.status === 'ACTIVE';
  return (
    <Card className="settings-section">
      {active ? (
        <p role="status" className="page-state page-state--live">
          {copy.ready}
        </p>
      ) : (
        <>
          {waiting ? (
            <p role="status">This page updates when it’s done.</p>
          ) : (
            <p className="tm-hint">{copy.confirmIntro}</p>
          )}
          {onboardingRequirements(account.requirementsDue).length > 0 && (
            <p className="tm-hint">
              Still needed:{' '}
              {requirementWords(account.requirementsDue).join(', ')}
            </p>
          )}
          {setupError(payment.error)}
          {started && (
            <form onSubmit={payment.start} className="settings-form" noValidate>
              <Button
                type="submit"
                variant={primary ? 'primary' : 'secondary'}
                disabled={payment.busy}
              >
                {payment.busy ? 'Opening…' : 'Continue setup'}
              </Button>
            </form>
          )}
        </>
      )}
    </Card>
  );
}
