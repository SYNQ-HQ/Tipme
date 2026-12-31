import { StatusBar } from 'expo-status-bar';
import { useState, type ReactElement, type ReactNode } from 'react';
import {
  FlatList,
  RefreshControl,
  StyleSheet,
  type ListRenderItem,
} from 'react-native';
import { useSafeAreaInsets } from 'react-native-safe-area-context';
import { useWhiteClock } from '~/ui/clock';
import { MOST, useGutter, useNameOnPage } from '~/pad/width';
import { Bar, type BarAct, type SearchField } from '~/ui/bar';
import type { BarMenu } from '~/ui/menu';
import { Offline, clear } from '~/ui/screen';
import { useTheme } from '~/ui/theme';
import { Toasts } from '~/ui/toast';
import { Txt } from '~/ui/type';

/** ui/screen.ios.tsx's page for a long list, drawing only the rows in sight. */
export function ListScreen<T>({
  title,
  end,
  menu,
  act,
  search,
  testID,
  data,
  keyOf,
  renderItem,
  header,
  footer,
  sticky,
  onPull,
  onEnd,
}: {
  root?: boolean;
  title?: string;
  /** One button, at the right of the bar. */
  end?: ReactNode;
  /** Or a menu. */
  menu?: BarMenu | null;
  /** Or a button of the phone's own, before the menu. */
  act?: BarAct | null;
  search?: SearchField;
  testID: string;
  data: readonly T[];
  keyOf: (item: T) => string;
  renderItem: ListRenderItem<T>;
  /** Everything above the rows, the notices too: it is given them. */
  header: (notices: ReactElement) => ReactElement;
  footer: ReactElement | null;
  /** The rows that stay at the top while what is under them scrolls: the names of the groups. */
  sticky?: number[];
  onPull: () => Promise<unknown>;
  /** The end of what is loaded is near. */
  onEnd?: () => void;
}) {
  useWhiteClock(false);
  const t = useTheme();
  const insets = useSafeAreaInsets();
  const [pulling, setPulling] = useState(false);
  const gutter = useGutter(MOST.one);
  const named = useNameOnPage() && !!title;
  const [gone, setGone] = useState(false);
  return (
    // No box around it: see ui/screen.ios.tsx.
    <>
      <StatusBar style="auto" />
      <Bar
        title={named && !gone ? '' : title}
        small={named}
        end={end}
        menu={menu}
        act={act}
        search={search}
      />
      <FlatList
        testID={testID}
        style={[styles.fill, { backgroundColor: t.ground }]}
        data={data}
        keyExtractor={keyOf}
        renderItem={renderItem}
        ListHeaderComponent={
          <>
            {named && (
              <Txt kind="title" color={t.ink} accessibilityRole="header">
                {title}
              </Txt>
            )}
            {header(<Offline />)}
          </>
        }
        onScroll={
          named
            ? ({ nativeEvent }) =>
                setGone(nativeEvent.contentOffset.y + insets.top + 50 > 44)
            : undefined
        }
        scrollEventThrottle={32}
        ListFooterComponent={footer ?? undefined}
        stickyHeaderIndices={sticky}
        onEndReached={onEnd}
        onEndReachedThreshold={0.6}
        contentInsetAdjustmentBehavior="automatic"
        keyboardShouldPersistTaps="handled"
        keyboardDismissMode="on-drag"
        refreshControl={
          <RefreshControl
            refreshing={pulling}
            onRefresh={() => {
              setPulling(true);
              void onPull().finally(() => setPulling(false));
            }}
          />
        }
        contentContainerStyle={[styles.page, clear(insets, gutter)]}
      />
      <Toasts />
    </>
  );
}

const styles = StyleSheet.create({
  fill: { flex: 1 },
  page: {
    flexGrow: 1,
    paddingHorizontal: 16,
    paddingTop: 4,
    paddingBottom: 32,
  },
});
