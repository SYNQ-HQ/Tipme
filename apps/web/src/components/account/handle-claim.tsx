'use client';
import { Button, InputField } from '@tipme/ui';
import { useHandleClaim } from '@/components/account/use-handle-claim';

/**
 * Choose a handle, with a live availability check, and claim it. The steps live in
 * useHandleClaim (shared with the poster form); this is today's markup.
 */
export function HandleClaim({
  onClaimed,
  initial = '',
}: {
  onClaimed: () => void;
  /** A handle to start with (from Home's claim field): editable, and checked like any other. */
  initial?: string;
}) {
  const { id, host, raw, type, available, message, error, busy, claim } =
    useHandleClaim({ onClaimed, initial });

  return (
    <form className="auth-form" onSubmit={claim} noValidate>
      <h2>Choose your username</h2>
      <p className="tm-hint">
        It becomes your link, so choose one you’ll keep. Changing it later is
        part of TipMe Pro.
      </p>
      <p className="handle-link" aria-hidden="true">
        {host}/@<span>{raw.trim() || 'yourusername'}</span>
      </p>
      <InputField
        id={`${id}-handle`}
        label="Username"
        autoComplete="off"
        autoCapitalize="none"
        spellCheck={false}
        maxLength={30}
        value={raw}
        onChange={(event) => type(event.target.value)}
        error={message || error || undefined}
      />
      <p aria-live="polite" className="handle-status">
        {available ? `@${available} is available` : ''}
      </p>
      <Button
        type="submit"
        variant="continue"
        disabled={!available || busy}
        aria-busy={busy}
      >
        {available ? `Claim @${available}` : 'Claim username'}
      </Button>
    </form>
  );
}
