import type { ReactNode } from 'react';
import { StyleSheet, View, type TextStyle } from 'react-native';
import { usePad } from '~/pad/room';
import { Bone } from '~/ui/parts';

/** The amount is the largest thing on the sheet, with nothing around it. */
export function AmountBox({
  under,
  children,
}: {
  bad: boolean;
  under: ReactNode;
  /** The field itself. */
  children: ReactNode;
}) {
  const pad = usePad();
  return (
    <View style={[styles.amount, pad ? styles.close : null]}>
      {children}
      {under}
    </View>
  );
}

export const sizeOf = (text: string): number =>
  text.length > 9 ? 42 : text.length > 7 ? 52 : 60;
export const FIGURES: TextStyle = {
  alignSelf: 'stretch',
  height: 76,
  padding: 0,
  textAlign: 'center',
  letterSpacing: -0.5,
};
export const PICKS = { fill: true, loose: true } as const;

export const WaitBones = () => (
  <View style={styles.wait}>
    <Bone width={226} height={58} />
    <Bone width={164} height={18} />
    <View style={styles.waitList}>
      <Bone height={106} />
    </View>
  </View>
);

const styles = StyleSheet.create({
  amount: { alignItems: 'center', gap: 2, marginTop: 12, marginBottom: 8 },
  // With the keys on the sheet, what will arrive must still be in sight.
  close: { marginTop: -10, marginBottom: 0 },
  waitList: { alignSelf: 'stretch', marginTop: 14 },
  wait: { alignItems: 'center', gap: 14, marginTop: 34 },
});
