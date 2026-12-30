import type { Ref } from 'react';
import { Field, type InputHandle } from '~/ui/field';

/**
 * A short number on its own line: the emailed code, or the PIN (never shown as typed). A PIN is not a
 * password to the phone: no manager may offer to keep it, fill it or make one up.
 */
export function DigitsField({
  label,
  length,
  secret = false,
  value,
  onChange,
  onSubmit,
  problem,
  ref,
}: {
  label: string;
  length: number;
  secret?: boolean;
  value: string;
  onChange: (digits: string) => void;
  onSubmit: () => void;
  problem: string;
  ref?: Ref<InputHandle>;
}) {
  return (
    <Field
      ref={ref}
      label={label}
      digits
      problem={problem}
      secureTextEntry={secret}
      contextMenuHidden={secret}
      keyboardType="number-pad"
      inputMode="numeric"
      // iOS takes every hidden field for a password unless it is told it is a code.
      textContentType="oneTimeCode"
      autoComplete={secret ? 'off' : 'one-time-code'}
      importantForAutofill={secret ? 'no' : 'yes'}
      autoCorrect={false}
      value={value}
      onChangeText={(text) =>
        onChange(text.replace(/\D/g, '').slice(0, length))
      }
      onSubmitEditing={onSubmit}
    />
  );
}
