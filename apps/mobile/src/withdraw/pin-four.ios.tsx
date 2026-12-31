import { StyleSheet, View } from 'react-native';
import { useTheme } from '~/ui/theme';

const FOUR = [0, 1, 2, 3];

/** The four of a PIN as the phone's own passcode has them: dots. */
export function Four({
  length,
  focused,
}: {
  length: number;
  focused: boolean;
  bad: boolean;
}) {
  const t = useTheme();
  return (
    <View style={styles.dots}>
      {FOUR.map((i) => (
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
  dot: { width: 14, height: 14, borderRadius: 7, borderWidth: 1.5 },
});
