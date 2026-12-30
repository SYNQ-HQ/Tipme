import type { ReactNode } from 'react';
import { StyleSheet, View } from 'react-native';
import { useSafeAreaInsets } from 'react-native-safe-area-context';
import { useTheme } from '~/ui/theme';
import { GridSide } from '~/ui/tiles';
import { Toasts } from '~/ui/toast';
import { pictureSide } from './inspector';

/** The phone's bar over the page, and how wide what stands beside it is. */
const BAR = 54;
const PANE = 390;

/** Design on an iPad: the whole page on a phone at the left, and at the right what changes it (the board, batch 28). */
export function Designing({
  shown,
  children,
}: {
  /** The page as it would be. `top`: the room the bar takes over it. */
  shown: (top: number) => ReactNode;
  children: ReactNode;
}) {
  const t = useTheme();
  const top = useSafeAreaInsets().top + BAR;
  return (
    <View style={styles.sides}>
      {shown(top)}
      <View
        testID="design-pane"
        style={[
          styles.pane,
          {
            paddingTop: top,
            backgroundColor: t.ground,
            borderLeftColor: t.cardLine,
          },
        ]}
      >
        <GridSide value={pictureSide(PANE)}>{children}</GridSide>
      </View>
      <Toasts />
    </View>
  );
}

const styles = StyleSheet.create({
  sides: { flex: 1, flexDirection: 'row' },
  pane: { width: PANE, borderLeftWidth: StyleSheet.hairlineWidth },
});
