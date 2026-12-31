import type { ReactNode } from 'react';
import { StyleSheet, View, type TextStyle } from 'react-native';
import { Bone } from '~/ui/parts';
import { RADIUS, useTheme } from '~/ui/theme';
import { Txt } from '~/ui/type';

/** Google's box to type in, as large as what is typed: its name, the figures, and what is wrong around it. */
export function AmountBox({
  bad,
  under,
  children,
}: {
  bad: boolean;
  under: ReactNode;
  /** The field itself. */
  children: ReactNode;
}) {
  const t = useTheme();
  const edge = bad ? t.bad : t.link;
  return (
    <View style={styles.all}>
      <View
        testID="amount-box"
        style={[styles.box, { backgroundColor: t.high, borderColor: edge }]}
      >
        {/* The field has its own words for someone who can't see it. */}
        <View
          accessibilityElementsHidden
          importantForAccessibility="no-hide-descendants"
        >
          <Txt
            weight={600}
            color={edge}
            maxFontSizeMultiplier={1.4}
            style={styles.name}
          >
            Amount
          </Txt>
        </View>
        {children}
      </View>
      <View style={styles.under}>{under}</View>
    </View>
  );
}

export const sizeOf = (text: string): number =>
  text.length > 11 ? 32 : text.length > 9 ? 40 : 45;
export const FIGURES: TextStyle = {
  alignSelf: 'stretch',
  height: 56,
  padding: 0,
  textAlign: 'left',
};
/** As wide as their words, from the left. */
export const PICKS = { loose: false } as const;

export const WaitBones = () => (
  <View style={styles.wait}>
    <Bone height={92} />
    <Bone width={120} height={16} />
    <View style={styles.rows}>
      <Bone height={116} />
    </View>
  </View>
);

const styles = StyleSheet.create({
  all: { gap: 6, marginTop: 4, marginBottom: 16 },
  box: {
    paddingTop: 10,
    paddingBottom: 8,
    paddingHorizontal: 14,
    borderWidth: 2,
    borderRadius: RADIUS.card,
  },
  name: { fontSize: 12, lineHeight: 16 },
  under: { marginHorizontal: 16 },
  wait: { gap: 6, marginTop: 4 },
  rows: { marginTop: 10 },
});
