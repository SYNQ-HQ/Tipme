'use client';
import {
  AccountStage,
  CardSkeleton,
  GoLink,
} from '@/components/account-poster/account-poster';
import { useVerifyEmail } from './use-verify-email';

const CHIP = 'Confirm your email';

/**
 * Confirming an email, in the poster style (the account board's A9, approved 15 Dec 2026: the same
 * poster as the other doorway pages, today's words). Purple while it confirms and once it has; ink
 * when the link doesn't work. The token's handling is today's (useVerifyEmail).
 */
export function VerifyEmailPoster() {
  const state = useVerifyEmail();
  if (state === 'checking')
    return (
      <AccountStage
        solo
        poster={{
          chip: CHIP,
          title: 'Confirm your email',
          highlight: 'email',
          sticker: false,
        }}
      >
        <CardSkeleton label="Confirming your email" />
      </AccountStage>
    );
  return state === 'confirmed' ? (
    <AccountStage
      solo
      poster={{
        chip: CHIP,
        done: true,
        title: 'Your email is verified.',
        highlight: 'verified.',
      }}
    >
      <p>
        We’ll email you when a tip is confirmed. You can also use this address
        to recover your account.
      </p>
      <GoLink href="/dashboard">Go to your dashboard</GoLink>
    </AccountStage>
  ) : (
    <AccountStage
      solo
      poster={{ ink: true, chip: CHIP, title: 'This link doesn’t work' }}
    >
      <p>
        It may have expired or already been used. Ask for a new one in your
        settings.
      </p>
      <GoLink href="/dashboard/settings">Open settings</GoLink>
    </AccountStage>
  );
}
