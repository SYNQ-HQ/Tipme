import { StyleSheet, View } from 'react-native';
import { useTheme } from '~/ui/theme';

const FOUR = [0, 1, 2, 3];

/** The four of a PIN: a box each, the next one edged. All of them are red after a wrong one. */
export function Four({
  length,
  focused,
  bad,
}: {
  length: number;
  focused: boolean;
  bad: boolean;
}) {
  const t = useTheme();
  const wrong = bad && length === 0;
  return (
    <View style={styles.row}>
      {FOUR.map((i) => (
        <View
          key={i}
          testID="pin-box"
          style={[
            styles.box,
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
