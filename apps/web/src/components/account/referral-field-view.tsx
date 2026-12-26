import type { FocusEventHandler } from 'react';
import { InputField } from '@tipme/ui';

/**
 * The sign-up form's referral code. With a code from a link it is read-only and says so; with
 * none it is optional and editable. A code we could not find is said once and never blocks.
 */
export function ReferralFieldView({
  id,
  locked,
  value,
  onChange,
  onBlur,
  error,
  loading = false,
  label = 'Referral code',
}: {
  id: string;
  locked: boolean;
  value: string;
  onChange?: (value: string) => void;
  onBlur?: FocusEventHandler<HTMLInputElement>;
  error?: string | undefined;
  /** The config or the pending code is still on its way: the same frame, read-only and empty. */
  loading?: boolean;
  label?: string | undefined;
}) {
  return (
    <InputField
      id={id}
      label={label}
      hint={
        loading
          ? 'Checking for a referral link…'
          : locked
            ? 'From a referral link'
            : 'Optional'
      }
      value={loading ? '' : value}
      readOnly={locked || loading}
      aria-busy={loading || undefined}
      autoComplete="off"
      autoCapitalize="characters"
      spellCheck={false}
      maxLength={64}
      onChange={(event) => onChange?.(event.target.value)}
      onBlur={onBlur}
      error={error}
    />
  );
}
