import { useRouter } from 'expo-router';
import { StatusBar } from 'expo-status-bar';
import { useState, useSyncExternalStore, type ReactElement } from 'react';
import {
  FlatList,
  Platform,
  RefreshControl,
  StyleSheet,
  View,
  type ListRenderItem,
} from 'react-native';
import { useSafeAreaInsets } from 'react-native-safe-area-context';
import { useOnline } from '@/components/use-online';
import { demoOn, setDemo, subscribeDemo } from '~/demo/mode';
import { Notice } from '~/ui/parts';
import { BRAND, GAP, useTheme } from '~/ui/theme';
import { Toasts } from '~/ui/toast';

/**
 * ui/screen.tsx's screen for a long list: the same ground, notices and pull to read again, drawing only the
 * rows in sight.
 */
export function ListScreen<T>({
  root,
  testID,
  data,
  keyOf,
  renderItem,
  header,
  footer,
  onPull,
}: {
  root: boolean;
  testID: string;
  data: readonly T[];
  keyOf: (item: T) => string;
  renderItem: ListRenderItem<T>;
  /** Everything above the rows, the notices too: it is given them. */
  header: (notices: ReactElement) => ReactElement;
  footer: ReactElement | null;
  onPull: () => Promise<unknown>;
}) {
  const t = useTheme();
  const insets = useSafeAreaInsets();
  const [pulling, setPulling] = useState(false);
  const android = Platform.OS === 'android';
  return (
    <View style={[styles.fill, { backgroundColor: t.ground }]}>
      <StatusBar style={t.dark ? 'light' : 'dark'} />
      <FlatList
        testID={testID}
        style={styles.fill}
        data={data}
        keyExtractor={keyOf}
        renderItem={renderItem}
        ListHeaderComponent={header(<Notices />)}
        ListFooterComponent={footer ?? undefined}
        contentInsetAdjustmentBehavior="automatic"
        keyboardShouldPersistTaps="handled"
        keyboardDismissMode="on-drag"
        indicatorStyle={t.dark ? 'white' : 'black'}
        refreshControl={
          <RefreshControl
            refreshing={pulling}
            onRefresh={() => {
              setPulling(true);
              void onPull().finally(() => setPulling(false));
            }}
            tintColor={t.ink}
            colors={[BRAND.purple]}
          />
        }
        contentContainerStyle={[
          styles.page,
          android && root ? { paddingTop: insets.top + 10 } : null,
          android && !root ? { paddingBottom: insets.bottom + 32 } : null,
        ]}
      />
      {/* Words never run under the clock. */}
      {root && (
        <View
          style={[
            styles.clock,
            { height: insets.top, backgroundColor: t.ground },
          ]}
          pointerEvents="none"
        />
      )}
      <Toasts />
    </View>
  );
}

function Notices() {
  const demo = useSyncExternalStore(subscribeDemo, demoOn);
  const online = useOnline();
  const router = useRouter();
  return (
    <>
      {demo && (
        <Notice
          quiet
          icon="info"
          body="Demo. These people and amounts are made up."
          action={{
            label: 'Leave',
            onPress: () => {
              setDemo(false);
              router.replace('/start' as never);
            },
          }}
        />
      )}
      {!online && (
        <Notice
          quiet
          icon="info"
          body="You’re offline. Showing what we last had."
        />
      )}
    </>
  );
}

const styles = StyleSheet.create({
  fill: { flex: 1 },
  page: {
    width: '100%',
    maxWidth: 1088,
    alignSelf: 'center',
    paddingHorizontal: 16,
    paddingTop: GAP,
    paddingBottom: 32,
  },
  clock: { position: 'absolute', top: 0, left: 0, right: 0 },
});
