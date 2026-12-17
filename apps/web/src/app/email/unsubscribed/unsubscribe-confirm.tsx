'use client';
import Link from 'next/link';
import {
  ActionLink,
  ResultKey,
  Slip,
  StateLine,
  useKeyResult,
} from '@tipme/ui';
import { unsubscribedName, useUnsubscribe } from './use-unsubscribe';

/** Asks first: mail scanners open every link, and opening this one must change nothing. */
export function UnsubscribeConfirm() {
  // One click's refusal: the key says it (Concept B), with one plain line under it.
  const key = useKeyResult({ onRetry: () => void turnOff() });
  const { state, type, turnOff } = useUnsubscribe({
    pending: key.pending,
    start: key.start,
    clear: key.clear,
    failed: () =>
      key.failed({ label: 'That didn’t go through', retryLabel: 'Try again' }),
  });
  const settings = (
    <p className="auth-switch">
      Change any email in{' '}
      <Link href="/dashboard/settings#emails">your settings</Link>.
    </p>
  );
  if (state === 'done')
    return (
      <div className="confirm-body" role="status">
        <h2 className="confirm-title">You’re unsubscribed.</h2>
        <p>
          You won’t get {unsubscribedName(type)} any more. Security emails will
          still reach you, because they protect your account.
        </p>
        <ActionLink variant="secondary" href="/dashboard/settings#emails">
          Manage your emails
        </ActionLink>
      </div>
    );
  if (state === 'invalid')
    return (
      <>
        <Slip tone="error" title="This link doesn’t work">
          It may have been copied wrongly.
        </Slip>
        {settings}
      </>
    );
  return (
    <div className="auth-form">
      <ResultKey
        variant="continue"
        onClick={() => void turnOff()}
        result={key.result}
        pending={key.pending}
      >
        Turn off this email
      </ResultKey>
      <StateLine tone="error">
        {key.result?.kind === 'failed' ? 'Please try again.' : ''}
      </StateLine>
      {settings}
    </div>
  );
}
