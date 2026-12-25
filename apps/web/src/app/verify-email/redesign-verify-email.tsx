'use client';
import Link from 'next/link';
import type { ComponentProps, ReactNode } from 'react';
import { JoinCard } from '@/components/pub/join-card';
import { PubButton, pubButton } from '@/components/pub/pub-parts';
import { useVerifyLink } from './use-verify-email';

type Screen = {
  title: string;
  say: string;
  action?: ReactNode;
} & Pick<ComponentProps<typeof JoinCard>, 'peek' | 'inside'>;

/**
 * Confirming an email from its link, redesigned (approved on the review board, 25 Dec 2026), behind
 * the dashboard_redesign switch. The token's handling is today's (useVerifyLink); a check that got no
 * answer says so and can be sent again, instead of calling the link bad.
 */
export function RedesignVerifyEmail() {
  const { state, again } = useVerifyLink();
  const { title, say, action, ...face }: Screen = {
    checking: {
      peek: 'busy' as const,
      title: 'Confirming your email',
      say: 'This takes a moment.',
    },
    confirmed: {
      inside: 'glad' as const,
      title: 'Your email is verified',
      say: 'We’ll email you when a tip is confirmed. You can also use this address to recover your account.',
      action: (
        <Link className={pubButton('go')} href="/dashboard">
          Go to your dashboard
        </Link>
      ),
    },
    invalid: {
      peek: 'wonder' as const,
      title: 'This link doesn’t work',
      say: 'It may have expired or already been used. Ask for a new one in your settings.',
      action: (
        <Link className={pubButton('go')} href="/dashboard/settings">
          Open settings
        </Link>
      ),
    },
    unreached: {
      peek: 'oops' as const,
      title: 'We couldn’t check your link',
      say: 'Check your connection, then try again.',
      action: (
        <PubButton kind="go" onClick={again}>
          Try again
        </PubButton>
      ),
    },
  }[state];
  return (
    <JoinCard {...face}>
      <div role="status">
        <h1>{title}</h1>
        <p className="pub-lede">{say}</p>
      </div>
      {action && <div className="pub-acts">{action}</div>}
    </JoinCard>
  );
}
