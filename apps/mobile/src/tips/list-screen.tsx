import { StatusBar } from 'expo-status-bar';
import type { ReactElement, ReactNode } from 'react';
import { FlatList, StyleSheet, View, type ListRenderItem } from 'react-native';
import { useSafeAreaInsets } from 'react-native-safe-area-context';
import { MOST, useGutter } from '~/pad/width';
import { Bar, useTall, type BarAct, type SearchField } from '~/ui/bar';
import { useWhiteClock } from '~/ui/clock';
import type { BarMenu } from '~/ui/menu';
import { Offline, sides, useRefresh, useUnder } from '~/ui/screen';
import { useTheme } from '~/ui/theme';
import { Toasts } from '~/ui/toast';
import { Txt } from '~/ui/type';
import { useFinds } from './finds';

/** ui/screen.tsx's page for a long list, drawing only the rows in sight. */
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
  /** Or something to do, before the menu. */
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
  const finds = useFinds();
  const t = useTheme();
  const insets = useSafeAreaInsets();
  const refresh = useRefresh(onPull);
  const gutter = useGutter(MOST.one);
  const tall = useTall(title, false);
  const { over, past, onScroll } = useUnder();
  return (
    <View
      testID="page"
      style={[styles.fill, sides(insets), { backgroundColor: t.ground }]}
    >
      <StatusBar style="auto" />
      <Bar
        title={title}
        away={!tall || past}
        over={over}
        end={end}
        menu={menu}
        first={finds}
        act={act}
        search={search}
        gutter={gutter}
      />
      <FlatList
        testID={testID}
        style={styles.fill}
        data={data}
        keyExtractor={keyOf}
        renderItem={renderItem}
        ListHeaderComponent={
          <>
            {tall && (
              <Txt
                kind="title"
                accessibilityRole="header"
                style={styles.heading}
              >
                {title}
              </Txt>
            )}
            {header(<Offline />)}
          </>
        }
        onScroll={onScroll}
        scrollEventThrottle={32}
        ListFooterComponent={footer ?? undefined}
        stickyHeaderIndices={sticky}
        // Hiding the rows out of sight can't be stopped once begun, and names that stay at the top stop it: the
        // phone loses the rows it had hidden, and the app closes. So a list that will have them never begins.
        removeClippedSubviews={sticky ? false : undefined}
        onEndReached={onEnd}
        onEndReachedThreshold={0.6}
        keyboardShouldPersistTaps="handled"
        keyboardDismissMode="on-drag"
        refreshControl={refresh}
        contentContainerStyle={[
          styles.page,
          { paddingHorizontal: gutter, paddingBottom: insets.bottom + 32 },
        ]}
      />
      <Toasts />
    </View>
  );
}

const styles = StyleSheet.create({
  fill: { flex: 1 },
  heading: { marginTop: 4, marginBottom: 16 },
  page: { flexGrow: 1, paddingTop: 4 },
});
