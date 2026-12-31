import { StyleSheet, View } from 'react-native';
import { RADIUS, useTheme } from '~/ui/theme';
import { moneyFace, Txt } from '~/ui/type';

/** The six of an emailed code: one box, as any field is, its figures apart. */
export function Six({
  label,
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
  const edge = refused ? t.bad : focused ? t.link : t.edge;
  return (
    <View
      testID="code-box"
      style={[
        styles.box,
        { borderColor: edge },
        refused || focused ? styles.on : null,
      ]}
    >
      <Txt
        weight={600}
        color={edge === t.edge ? t.cardQuiet : edge}
        maxFontSizeMultiplier={1.4}
        style={styles.name}
      >
        {label}
      </Txt>
      <View style={styles.row}>
        {[...value].map((digit, i) => (
          <Txt
            key={i}
            color={t.ink}
            maxFontSizeMultiplier={1.2}
            style={[styles.digit, moneyFace(600)]}
          >
            {digit}
          </Txt>
        ))}
        {focused && !refused && value.length < 6 && (
          <View style={[styles.caret, { backgroundColor: t.link }]} />
        )}
      </View>
    </View>
  );
}

const styles = StyleSheet.create({
  box: {
    minHeight: 72,
    paddingTop: 8,
    paddingBottom: 6,
    paddingHorizontal: 15,
    borderWidth: 1,
    borderRadius: RADIUS.field,
  },
  // The words stay where they are as the edge thickens.
  on: {
    borderWidth: 2,
    paddingTop: 7,
    paddingBottom: 5,
    paddingHorizontal: 14,
  },
  name: { fontSize: 12, lineHeight: 16 },
  row: { flexDirection: 'row', alignItems: 'center', minHeight: 36 },
  digit: { minWidth: 26, fontSize: 24, lineHeight: 36 },
  caret: { width: 2, height: 28 },
});
