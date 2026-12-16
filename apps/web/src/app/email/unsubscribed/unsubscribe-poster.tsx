'use client';
import Link from 'next/link';
import { useState } from 'react';
import {
  AccountStage,
  CardSlip,
  CheckIcon,
  GoButton,
  GoLink,
  Icon,
  ICON,
  type PosterProps,
} from '@/components/account-poster/account-poster';
import { unsubscribedName, useUnsubscribe } from './use-unsubscribe';

/** The poster's words while it asks (the public pages board's U1). */
export const UNSUBSCRIBE_POSTER: PosterProps = {
  chip: 'Email settings',
  title: 'Turn off this email?',
  highlight: 'email?',
  lede: 'Sign-in codes, security warnings and account emails always reach you.',
};

/** After it is done, the poster headline is "Done." (board question 6); the card keeps today's words. */
const DONE_POSTER: PosterProps = {
  ...UNSUBSCRIBE_POSTER,
  title: 'Done.',
  highlight: 'Done.',
};

function SettingsLine() {
  return (
    <p className="acx-sw">
      Change any email in{' '}
      <Link href="/dashboard/settings#emails">your settings</Link>.
    </p>
  );
}

/**
 * Turning off one kind of email, in the poster style (the public pages board's U1, approved 16 Dec
 * 2026): the account board's frame, a purple poster beside one calm card. It asks first, as today:
 * mail scanners open every link, and opening this one must change nothing. The request and every
 * outcome are today's (useUnsubscribe).
 */
export function UnsubscribePoster() {
  const [busy, setBusy] = useState(false);
  const [failed, setFailed] = useState(false);
  const { state, type, turnOff } = useUnsubscribe({
    pending: busy,
    start: () => {
      setBusy(true);
      setFailed(false);
    },
    clear: () => setBusy(false),
    failed: () => {
      setBusy(false);
      setFailed(true);
    },
  });
  if (state === 'done')
    return (
      <AccountStage poster={DONE_POSTER}>
        <div className="pbx-u-col" role="status">
          <span className="pbx-u-done" aria-hidden="true">
            <CheckIcon />
          </span>
          <h2>You’re unsubscribed.</h2>
          <p className="acx-p1">
            You won’t get {unsubscribedName(type)} any more. Security emails
            will still reach you, because they protect your account.
          </p>
          <GoLink secondary href="/dashboard/settings#emails">
            Manage your emails
          </GoLink>
        </div>
      </AccountStage>
    );
  if (state === 'invalid')
    return (
      <AccountStage poster={UNSUBSCRIBE_POSTER}>
        <CardSlip tone="error" title="This link doesn’t work">
          It may have been copied wrongly.
        </CardSlip>
        <SettingsLine />
      </AccountStage>
    );
  return (
    <AccountStage poster={UNSUBSCRIBE_POSTER}>
      <div className="pbx-u-col">
        <GoButton type="button" busy={busy} onClick={() => void turnOff()}>
          {busy
            ? 'Turning off…'
            : failed
              ? 'That didn’t go through · Try again'
              : 'Turn off this email'}
        </GoButton>
        {failed && (
          <p className="pbx-u-err" role="alert">
            <Icon d={ICON.warn} />
            Please try again.
          </p>
        )}
        <SettingsLine />
      </div>
    </AccountStage>
  );
}
