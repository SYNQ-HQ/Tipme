'use client';
import Link from 'next/link';
import { useState, type ReactNode } from 'react';
import { JoinCard } from '@/components/pub/join-card';
import { PubButton, PubNote, pubButton } from '@/components/pub/pub-parts';
import { unsubscribedName, useUnsubscribe } from './use-unsubscribe';

const EMAILS = '/dashboard/settings#emails';

/** The question, before the link has been read and while it is asked. */
export function UnsubscribeQuestion({
  face = 'wonder',
  accountant = false,
  children,
}: {
  face?: 'wonder' | 'busy' | 'oops';
  accountant?: boolean;
  children?: ReactNode;
}) {
  return (
    <JoinCard peek={face}>
      <h1>Turn off this email?</h1>
      <p className="pub-lede">
        {accountant
          ? 'Your link keeps working, so you can still open the reports.'
          : 'Sign-in codes, security warnings and account emails always reach you.'}
      </p>
      {children}
    </JoinCard>
  );
}

/**
 * Turning off one kind of email from the link in it, redesigned (approved on the review board, 25 Dec
 * 2026), behind the public_redesign switch. It asks first, as today: mail scanners open every
 * link, and opening this one must change nothing. The one request is today's (useUnsubscribe).
 */
export function RedesignUnsubscribe() {
  const [press, setPress] = useState<'' | 'busy' | 'failed'>('');
  const { state, type, turnOff, accountant } = useUnsubscribe({
    pending: press === 'busy',
    start: () => setPress('busy'),
    clear: () => setPress(''),
    failed: () => setPress('failed'),
  });
  if (state === 'done')
    return (
      <JoinCard inside="glad">
        <div role="status">
          <h1>You’re unsubscribed</h1>
          <p className="pub-lede">
            You won’t get {unsubscribedName(type)} any more.{' '}
            {accountant
              ? 'Your link still opens the reports.'
              : 'Security emails will still reach you, because they protect your account.'}
          </p>
        </div>
        {!accountant && (
          <div className="pub-acts">
            <Link className={pubButton()} href={EMAILS}>
              Manage your emails
            </Link>
          </div>
        )}
      </JoinCard>
    );
  if (state === 'invalid')
    return (
      <JoinCard peek="wonder">
        <div role="status">
          <h1>This link doesn’t work</h1>
          <p className="pub-lede">It may have been copied wrongly.</p>
        </div>
        <div className="pub-acts">
          <Link className={pubButton('go')} href={EMAILS}>
            Change your emails in settings
          </Link>
        </div>
      </JoinCard>
    );
  const busy = press === 'busy';
  const failed = press === 'failed';
  return (
    <UnsubscribeQuestion
      face={busy ? 'busy' : failed ? 'oops' : 'wonder'}
      accountant={accountant}
    >
      {failed && (
        <PubNote tone="bad" title="That didn’t go through">
          Please try again.
        </PubNote>
      )}
      <div className="pub-acts">
        <PubButton kind="go" busy={busy} onClick={() => void turnOff()}>
          {busy
            ? 'Turning it off'
            : failed
              ? 'Try again'
              : 'Turn off this email'}
        </PubButton>
      </div>
      {!accountant && (
        <p className="pub-switch">
          <Link className="pub-link" href={EMAILS}>
            Change any email in your settings
          </Link>
        </p>
      )}
    </UnsubscribeQuestion>
  );
}
