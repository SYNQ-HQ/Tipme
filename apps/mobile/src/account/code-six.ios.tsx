import { StyleSheet, View } from 'react-native';
import { useTheme } from '~/ui/theme';
import { Txt } from '~/ui/type';

const SIX = [0, 1, 2, 3, 4, 5];

/** The six of an emailed code, a box each. */
export function Six({
  value,
  refused,
  focused,
}: {
  label: string;
  value: string;
  refused: boolean;
  focused: boolean;
}) {
  const t = useTheme();
  return (
    <View style={styles.boxes}>
      {SIX.map((i) => (
        <View
          key={i}
          style={[
            styles.box,
            { backgroundColor: t.card },
            refused
              ? { borderWidth: 1.5, borderColor: t.bad }
              : focused && i === value.length
                ? { borderWidth: 2, borderColor: t.link }
                : null,
          ]}
        >
          <Txt
            color={t.ink}
            weight={600}
            center
            maxFontSizeMultiplier={1.3}
            style={styles.digit}
          >
            {value[i] ?? ''}
          </Txt>
        </View>
      ))}
    </View>
  );
}

const styles = StyleSheet.create({
  boxes: { flexDirection: 'row', gap: 8 },
  box: {
    flex: 1,
    height: 58,
    borderRadius: 16,
    borderCurve: 'continuous',
    alignItems: 'center',
    justifyContent: 'center',
  },
  digit: { fontSize: 26, lineHeight: 34 },
});
