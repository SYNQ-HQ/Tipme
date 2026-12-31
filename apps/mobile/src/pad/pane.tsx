import type { NativeStackNavigationOptions } from 'expo-router/native-stack';
import { useContext, type ReactNode } from 'react';
import { StyleSheet, useWindowDimensions, View } from 'react-native';
import {
  SafeAreaProvider,
  useSafeAreaInsets,
} from 'react-native-safe-area-context';
import { StandsOn } from '~/ui/stands-on';
import { RADIUS, useTheme } from '~/ui/theme';
import { useRoom } from './room';
import { WidthContext } from './width';

/** Around the page beside a list. */
const GAP = { start: 16, end: 24, foot: 24 } as const;

/** How wide a list is that stands beside its pages; null where there is no room for one: under 840. */
export function useListWidth(): number | null {
  const { width } = useWindowDimensions();
  return useRoom() === 'wide' ? (width >= 1200 ? 380 : 360) : null;
}

/** The list's side, on the page's own ground. `width`: null when it has all of it, with nothing to stand beside. */
export const List = ({
  width,
  children,
}: {
  width: number | null;
  children: ReactNode;
}) => (
  <View testID="list-pane" style={width === null ? styles.fill : { width }}>
    {children}
  </View>
);

/**
 * The pages' side: with a list beside it, a page of its own with round corners. The same views all the while, so
 * nothing typed goes when a phone is unfolded.
 */
export function Detail({
  width,
  list,
  hidden,
  children,
}: {
  width: number | null;
  list: number | null;
  hidden: boolean;
  children: ReactNode;
}) {
  const t = useTheme();
  const { top, bottom } = useSafeAreaInsets();
  const around = useContext(StandsOn);
  const beside = list !== null;
  const taken = beside ? list + GAP.start + GAP.end : 0;
  return (
    <WidthContext value={width === null ? null : width - taken}>
      <View
        testID="detail-pane"
        style={[
          styles.fill,
          beside
            ? [
                styles.pane,
                {
                  marginTop: top,
                  marginBottom: Math.max(GAP.foot, bottom),
                  backgroundColor: t.sheet,
                },
              ]
            : null,
          hidden ? styles.none : null,
        ]}
      >
        <StandsOn value={beside ? 'pane' : around}>
          <SafeAreaProvider style={styles.clear}>{children}</SafeAreaProvider>
        </StandsOn>
      </View>
    </WidthContext>
  );
}

/** What is in the list draws its own bar (ui/bar.tsx), as every page does. */
export const Pane = ({
  children,
}: {
  options: NativeStackNavigationOptions;
  children: ReactNode;
}) => <View style={styles.fill}>{children}</View>;

const styles = StyleSheet.create({
  fill: { flex: 1 },
  none: { display: 'none' },
  clear: { flex: 1, backgroundColor: 'transparent' },
  pane: {
    marginLeft: GAP.start,
    marginRight: GAP.end,
    borderRadius: RADIUS.sheet,
    overflow: 'hidden',
  },
});
