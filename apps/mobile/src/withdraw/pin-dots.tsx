import { useEffect, useEffectEvent, useRef, useState } from 'react';
import { StyleSheet, TextInput, View } from 'react-native';
import Animated, {
  useAnimatedStyle,
  useReducedMotion,
  useSharedValue,
  withSequence,
  withTiming,
  Easing,
} from 'react-native-reanimated';
import { useKeys } from '~/pad/keys';
import { useComeBack } from '~/ui/bar';
import type { InputHandle } from '~/ui/list';
import { buzz } from '~/ui/press';
import { useTheme } from '~/ui/theme';
import { Wrong } from './page';
import { Four, SPACE } from './pin-four';

/** Side to side, as the phone's own passcode is refused: 340 ms in all. */
const SHAKE = [-9, 9, -7, 7, 0];
const EACH = { duration: 68, easing: Easing.linear };

/**
 * A PIN's four or six, typed on the phone's own number pad. The last digit sends it on; there is no button.
 * What is typed is hidden from the screen, from pictures of it, and from the phone's password manager.
 */
export function PinDots({
  label,
  value,
  onChange,
  onFull,
  problem,
  refused = true,
  busy = false,
  length = 4,
  middle,
}: {
  label: string;
  value: string;
  onChange: (digits: string) => void;
  /** All of them are there. */
  onFull: (digits: string) => void;
  problem: string;
  /** The problem is that it was the wrong one, not that this one won't do. */
  refused?: boolean;
  /** On its way to be checked. */
  busy?: boolean;
  /** The app's own PIN has six. */
  length?: 4 | 6;
  /** On a page whose words stand in the middle. */
  middle?: boolean;
}) {
  const t = useTheme();
  const still = useReducedMotion();
  const field = useRef<InputHandle>(null);
  const [focused, setFocused] = useState(false);
  const focus = () => field.current?.focus();
  useComeBack(focus);
  const x = useSharedValue(0);
  const shaken = useEffectEvent(() => {
    buzz.refused();
    if (!still) x.set(withSequence(...SHAKE.map((to) => withTiming(to, EACH))));
  });
  useEffect(() => {
    if (problem) shaken();
  }, [problem]);
  const moved = useAnimatedStyle(() => ({
    transform: [{ translateX: x.get() }],
  }));
  // The ones last sent on: until this page answers, the phone's field keeps them, and quick typing brings
  // them again with the next digit. They must never count as another try.
  const old = useRef('');
  const typed = (text: string) => {
    // Never switched off instead: that closes the number pad.
    if (busy) return;
    let digits = text.replace(/\D/g, '');
    const before = old.current;
    if (before && digits.length > before.length && digits.startsWith(before))
      digits = digits.slice(before.length);
    else old.current = '';
    digits = digits.slice(0, length);
    onChange(digits);
    if (digits.length < length) return;
    old.current = digits;
    onFull(digits);
  };
  const keys = useKeys((key) =>
    typed(key === null ? value.slice(0, -1) : value + key),
  );
  return (
    <View style={styles.all}>
      <View collapsable={false} style={[styles.space, SPACE]}>
        <Animated.View
          style={[length > 4 && styles.wide, busy ? styles.busy : null, moved]}
          accessibilityElementsHidden
          importantForAccessibility="no-hide-descendants"
        >
          <Four
            of={length}
            length={value.length}
            focused={focused}
            bad={refused && problem !== ''}
          />
        </Animated.View>
        <TextInput
          ref={field}
          accessibilityLabel={label}
          accessibilityState={{ busy }}
          autoFocus
          secureTextEntry
          keyboardType="number-pad"
          showSoftInputOnFocus={!keys}
          // Else an empty bar stays at the bottom of the screen.
          disableKeyboardShortcuts={keys}
          // Said to be a passing code, so nothing offers to keep it as a password.
          textContentType="oneTimeCode"
          autoComplete="off"
          contextMenuHidden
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
      <Wrong middle={middle}>{problem}</Wrong>
    </View>
  );
}

const styles = StyleSheet.create({
  all: { gap: 2 },
  space: { justifyContent: 'center' },
  wide: { alignSelf: 'stretch' },
  busy: { opacity: 0.5 },
  field: { ...StyleSheet.absoluteFill, color: 'transparent', fontSize: 1 },
});
