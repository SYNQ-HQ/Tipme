import type { ReactNode } from 'react';
import { Platform, StyleSheet, View } from 'react-native';
import { useSafeAreaInsets } from 'react-native-safe-area-context';
import { StandsOn } from '~/ui/stands-on';
import { RADIUS, useTheme } from '~/ui/theme';
import { GridSide } from '~/ui/tiles';
import { Toasts } from '~/ui/toast';
import { pictureSide } from './inspector';

/** The phone's bar over the page, and how wide what stands beside it is. */
const BAR = 54;
/** Android's bar has room of its own, and the pane is a page with round corners, clear of the edges (batch 40). */
const FLOATS = Platform.OS === 'android';
const PANE = FLOATS ? 380 : 390;
const GAP = 24;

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
  const insets = useSafeAreaInsets();
  const top = FLOATS ? 0 : insets.top + BAR;
  return (
    <View style={styles.sides}>
      {shown(top)}
      <View
        testID="design-pane"
        style={[
          styles.pane,
          FLOATS
            ? {
                marginBottom: Math.max(GAP, insets.bottom),
                backgroundColor: t.sheet,
              }
            : {
                paddingTop: top,
                backgroundColor: t.ground,
                borderLeftColor: t.cardLine,
              },
        ]}
      >
        <GridSide value={pictureSide(PANE)}>
          {FLOATS ? <StandsOn value="sheet">{children}</StandsOn> : children}
        </GridSide>
      </View>
      <Toasts />
    </View>
  );
}

const styles = StyleSheet.create({
  sides: { flex: 1, flexDirection: 'row' },
  pane: FLOATS
    ? {
        width: PANE,
        marginRight: GAP,
        paddingTop: 8,
        borderRadius: RADIUS.sheet,
        overflow: 'hidden',
      }
    : { width: PANE, borderLeftWidth: StyleSheet.hairlineWidth },
});
