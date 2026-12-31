import { StyleSheet, View } from 'react-native';
import { useTheme } from '~/ui/theme';

const SIX = [0, 1, 2, 3, 4, 5];

/** A PIN: a box each, the next one edged. All of them are red after a wrong one. */
export function Four({
  of,
  length,
  focused,
  bad,
}: {
  of: 4 | 6;
  length: number;
  focused: boolean;
  bad: boolean;
}) {
  const t = useTheme();
  const wrong = bad && length === 0;
  return (
    <View style={[styles.row, of > 4 && styles.six]}>
      {SIX.slice(0, of).map((i) => (
        <View
          key={i}
          testID="pin-box"
          style={[
            styles.box,
            of > 4 && styles.share,
            { borderColor: t.edge },
            wrong
              ? { borderWidth: 2, borderColor: t.bad }
              : focused && i === length
                ? { borderWidth: 2, borderColor: t.link }
                : null,
          ]}
        >
          {i < length && (
            <View style={[styles.dot, { backgroundColor: t.ink }]} />
          )}
        </View>
      ))}
    </View>
  );
}

/** Where they stand, and how high. */
export const SPACE = {
  height: 64,
  alignItems: 'flex-start',
  marginBottom: 6,
} as const;

const styles = StyleSheet.create({
  row: { flexDirection: 'row', gap: 12 },
  // Six share the page, as wide as they are on a phone.
  six: { gap: 8, maxWidth: 348 },
  share: { flex: 1, width: undefined },
  box: {
    width: 56,
    height: 64,
    borderRadius: 12,
    borderWidth: 1,
    alignItems: 'center',
    justifyContent: 'center',
  },
  dot: { width: 12, height: 12, borderRadius: 6 },
});
