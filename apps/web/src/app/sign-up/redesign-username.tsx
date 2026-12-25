'use client';
import type { ReactNode } from 'react';
import { useHandleClaim } from '@/components/account/use-handle-claim';
import { JoinCard } from '@/components/pub/join-card';
import { PrefixField } from '@/components/pub/prefix-field';
import { PubButton } from '@/components/pub/pub-parts';
import { usernameFace } from '@/lib/join-face';

/**
 * Choosing a username: today's live check and claim (useHandleClaim), with the link drawn in the
 * field. After the claim the welcome opens.
 */
export function RedesignUsername({
  initial,
  onClaimed,
  top,
}: {
  initial: string;
  onClaimed: () => void;
  top: ReactNode;
}) {
  const {
    id,
    host,
    raw,
    type,
    available,
    message,
    error,
    unchecked,
    busy,
    claim,
  } = useHandleClaim({ onClaimed, initial });
  const looking =
    raw.trim().length >= 3 && !available && !message && !unchecked;
  const problem =
    message ||
    error ||
    (unchecked
      ? 'We couldn’t check that name. Check your connection, then type it again.'
      : undefined);
  return (
    <JoinCard
      peek={usernameFace({
        looking,
        busy,
        refused: Boolean(message),
        failed: Boolean(error || unchecked),
      })}
    >
      {top}
      <form className="pub-form" onSubmit={claim} noValidate>
        <h1>Choose your username</h1>
        <p className="pub-lede">
          This is the link you’ll share, so pick one you’ll keep. Changing it
          later is part of Pro.
        </p>
        <PrefixField
          id={`${id}-handle`}
          label="Username"
          prefix={`${host}/@`}
          maxLength={30}
          value={raw}
          onChange={(event) => type(event.target.value)}
          error={problem}
          good={
            available ? `@${available} is yours if you want it.` : undefined
          }
          hint={looking ? 'Checking…' : undefined}
        />
        <PubButton kind="go" type="submit" busy={busy} disabled={!available}>
          {busy
            ? 'Claiming'
            : available
              ? `Claim @${available}`
              : 'Claim username'}
        </PubButton>
      </form>
    </JoinCard>
  );
}
