'use client';
import { useRouter } from 'next/navigation';
import { useHandleClaim } from '@/components/account/use-handle-claim';
import { Field, Main, SetSheet } from './settings-parts';

/**
 * A login with no page makes one: sign-up's own check, claim and words, in this design's fields. After
 * the claim the welcome opens.
 */
export function OwnPageSheet({ onClose }: { onClose: () => void }) {
  const router = useRouter();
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
  } = useHandleClaim({ onClaimed: () => router.replace('/dashboard/welcome') });
  const looking =
    raw.trim().length >= 3 && !available && !message && !unchecked;
  return (
    <SetSheet title="Choose your username" busy={busy} onClose={onClose}>
      <p className="dr-soft">
        This is the link you’ll share, so pick one you’ll keep. Changing it
        later is part of Pro.
      </p>
      <form onSubmit={claim} noValidate>
        <Field
          id={`${id}-handle`}
          label="Username"
          autoComplete="off"
          autoCapitalize="none"
          spellCheck={false}
          maxLength={30}
          value={raw}
          onChange={(event) => type(event.target.value)}
          error={
            message ||
            error ||
            (unchecked
              ? 'We couldn’t check that name. Check your connection, then type it again.'
              : undefined)
          }
        />
        <p className="dr-hint dr-ownname" aria-live="polite">
          {available
            ? `@${available} is yours if you want it.`
            : looking
              ? 'Checking…'
              : message || error || unchecked
                ? ''
                : `${host}/@${raw.trim() || 'yourusername'}`}
        </p>
        <Main busy={busy} disabled={!available}>
          {busy
            ? 'Claiming'
            : available
              ? `Claim @${available}`
              : 'Claim username'}
        </Main>
      </form>
    </SetSheet>
  );
}
