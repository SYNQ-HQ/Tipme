import { useRef, useState, type Ref, useImperativeHandle } from 'react';
import { StyleSheet, TextInput, View } from 'react-native';
import { useComeBack } from '~/ui/bar';
import type { InputHandle } from '~/ui/field';
import { useTheme } from '~/ui/theme';
import { Six } from './code-six';

/**
 * The six of a code and one field over them, so the phone can offer the code from Mail and a paste fills all six.
 * After a refusal the six stay to be looked at; the next digit typed is the first of a new try.
 */
export function CodeBoxes({
  label = '6-digit code',
  value,
  onChange,
  refused = false,
  busy = false,
  ref,
}: {
  label?: string;
  value: string;
  onChange: (digits: string) => void;
  refused?: boolean;
  /** On its way to be checked. */
  busy?: boolean;
  ref?: Ref<InputHandle>;
}) {
  const t = useTheme();
  const field = useRef<InputHandle>(null);
  useImperativeHandle(ref, () => field.current as InputHandle);
  useComeBack(() => field.current?.focus());
  const [focused, setFocused] = useState(false);
  const old = useRef('');
  const typed = (text: string) => {
    // Never switched off instead: that closes the number pad.
    if (busy) return;
    let digits = text.replace(/\D/g, '');
    // The phone's field keeps the refused six until this page has answered, so quick typing brings them more than once.
    if (refused) old.current = value;
    const before = old.current;
    if (before && digits.length > before.length && digits.startsWith(before))
      digits = digits.slice(before.length);
    else {
      old.current = '';
      if (refused && digits !== value && value.startsWith(digits)) digits = '';
    }
    onChange(digits.slice(0, 6));
  };
  return (
    <View collapsable={false} style={busy ? styles.busy : null}>
      <View
        accessibilityElementsHidden
        importantForAccessibility="no-hide-descendants"
      >
        <Six label={label} value={value} refused={refused} focused={focused} />
      </View>
      <TextInput
        ref={field}
        accessibilityLabel={label}
        accessibilityState={{ busy }}
        autoFocus
        keyboardType="number-pad"
        textContentType="oneTimeCode"
        autoComplete="one-time-code"
        keyboardAppearance={t.dark ? 'dark' : 'light'}
        caretHidden
        selectionColor="transparent"
        value={value}
        onChangeText={typed}
        onFocus={() => setFocused(true)}
        onBlur={() => setFocused(false)}
        style={styles.field}
      />
    </View>
  );
}

const styles = StyleSheet.create({
  busy: { opacity: 0.55 },
  // Pressed and pasted into as any field is; its own words are the boxes'.
  field: { ...StyleSheet.absoluteFill, color: 'transparent', fontSize: 1 },
});
