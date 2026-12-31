import { StyleSheet, View } from 'react-native';
import { useTheme } from '~/ui/theme';

const SIX = [0, 1, 2, 3, 4, 5];

/** A PIN as the phone's own passcode has them: dots. */
export function Four({
  of,
  length,
  focused,
}: {
  of: 4 | 6;
  length: number;
  focused: boolean;
  bad: boolean;
}) {
  const t = useTheme();
  return (
    <View style={[styles.dots, of > 4 && styles.six]}>
      {SIX.slice(0, of).map((i) => (
        <View
          key={i}
          style={[
            styles.dot,
            { borderColor: focused || i < length ? t.ink : t.cardQuiet },
            i < length ? { backgroundColor: t.ink } : null,
          ]}
        />
      ))}
    </View>
  );
}

/** Where they stand, and how high. */
export const SPACE = { height: 52, alignItems: 'center' } as const;

const styles = StyleSheet.create({
  dots: { flexDirection: 'row', gap: 22 },
  six: { gap: 18, justifyContent: 'center' },
  dot: { width: 14, height: 14, borderRadius: 7, borderWidth: 1.5 },
});
