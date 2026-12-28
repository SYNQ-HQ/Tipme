import { StatusBar } from 'expo-status-bar';
import {
  useCallback,
  useState,
  useSyncExternalStore,
  type ReactNode,
  type Ref,
} from 'react';
import {
  Platform,
  RefreshControl,
  StyleSheet,
  useWindowDimensions,
  View,
  type ScrollView,
} from 'react-native';
import { KeyboardAwareScrollView } from 'react-native-keyboard-controller';
import {
  useSafeAreaInsets,
  type EdgeInsets,
} from 'react-native-safe-area-context';
import { useOnline } from '@/components/use-online';
import { demoOn, setDemo, subscribeDemo } from '~/demo/mode';
import { useRouter } from 'expo-router';
import { Notice } from './parts';
import { GAP, useTheme } from './theme';
import { Toasts } from './toast';
import { Txt } from './type';

/** Something a screen reads: pulling the page down reads it again. */
export type Reads = readonly (
  { reload: () => Promise<unknown> } | null | undefined
)[];

/** A foldable iPhone has its clock and bottom bar down one side when closed: the page keeps clear of them. */
export const sides = ({ left, right }: EdgeInsets) => ({
  paddingLeft: left,
  paddingRight: right,
});

/**
 * One screen: the coloured ground, everything on it in one scroll, and what is true of the whole app said
 * first (offline, or the demo). Pull it down to read it all again.
 */
export function Screen({
  title,
  lead,
  end,
  top,
  children,
  reads,
  foot,
  testID,
  scrollRef,
  root = false,
}: {
  /** The page's name, at the top. */
  title?: string;
  /** A line under it. */
  lead?: ReactNode;
  /** Beside the title: one button. */
  end?: ReactNode;
  /** Above the title: the logo row on the first screens. */
  top?: ReactNode;
  children?: ReactNode;
  reads?: Reads;
  /** Stays in sight at the bottom while the page scrolls. */
  foot?: ReactNode;
  testID?: string;
  scrollRef?: Ref<ScrollView>;
  /** Nothing above it but the status bar: one of the bottom bar's own screens, or one that stands `alone`. */
  root?: boolean | 'alone';
}) {
  const t = useTheme();
  const online = useOnline();
  const insets = useSafeAreaInsets();
  const [pulling, setPulling] = useState(false);
  const pull = useCallback(() => {
    setPulling(true);
    void Promise.all((reads ?? []).map((read) => read?.reload())).finally(() =>
      setPulling(false),
    );
  }, [reads]);
  return (
    <View
      testID="page"
      style={[styles.fill, sides(insets), { backgroundColor: t.ground }]}
    >
      <StatusBar style={t.dark ? 'light' : 'dark'} />
      <KeyboardAwareScrollView
        ref={scrollRef as never}
        testID={testID}
        style={styles.fill}
        contentInsetAdjustmentBehavior="automatic"
        keyboardShouldPersistTaps="handled"
        keyboardDismissMode="interactive"
        // Room for the button that follows what is being typed.
        bottomOffset={100}
        indicatorStyle={t.dark ? 'white' : 'black'}
        refreshControl={
          reads ? (
            <RefreshControl
              refreshing={pulling}
              onRefresh={pull}
              tintColor={t.ink}
              colors={['#7a32f9']}
              title={undefined}
            />
          ) : undefined
        }
        contentContainerStyle={[
          styles.page,
          root && Platform.OS === 'android'
            ? { paddingTop: insets.top + 10 }
            : null,
          !root && Platform.OS === 'android'
            ? { paddingBottom: insets.bottom + 32 }
            : null,
        ]}
      >
        {top}
        {title && (
          <View style={styles.title}>
            <Txt
              kind="title"
              color={t.ink}
              accessibilityRole="header"
              style={styles.titleWords}
            >
              {title}
            </Txt>
            {end}
          </View>
        )}
        {lead ? (
          <Txt kind="small" weight={600} color={t.ink} style={styles.lead}>
            {lead}
          </Txt>
        ) : null}
        <DemoNotice />
        {!online && (
          <Notice
            quiet
            icon="info"
            body="You’re offline. Showing what we last had."
          />
        )}
        {children}
      </KeyboardAwareScrollView>
      <Edges bar={root === true} clock={root !== false} />
      {foot && (
        <View
          style={[
            styles.foot,
            { paddingBottom: insets.bottom + 10, backgroundColor: t.ground },
          ]}
        >
          {foot}
        </View>
      )}
      <Toasts />
    </View>
  );
}

/**
 * The page's top and bottom. Words never run under the clock (on Android a page with a back bar starts below
 * it, so only the `clock` pages need covering); and under iOS's glass bar, on the bar's own screens, the page
 * fades into the ground, so the bar's names stay readable over a white card.
 */
export function Edges({ bar, clock }: { bar: boolean; clock: boolean }) {
  const t = useTheme();
  const insets = useSafeAreaInsets();
  // On an iPad the bar is at the top, and on a closed foldable at the side.
  const below =
    useWindowDimensions().width < 600 && !insets.left && !insets.right;
  return (
    <>
      {(clock || Platform.OS === 'ios') && (
        <View
          style={[
            styles.clock,
            { height: insets.top, backgroundColor: t.ground },
          ]}
          pointerEvents="none"
        />
      )}
      {bar && Platform.OS === 'ios' && below && (
        <View
          style={[
            styles.under,
            {
              experimental_backgroundImage: `linear-gradient(to bottom, ${t.ground}00, ${t.ground}d9 55%, ${t.ground})`,
            },
          ]}
          pointerEvents="none"
        />
      )}
    </>
  );
}

/** Said on every screen of the demo, so nobody takes made-up money for their own. */
function DemoNotice() {
  const on = useSyncExternalStore(subscribeDemo, demoOn);
  const router = useRouter();
  if (!on) return null;
  return (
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
  );
}

const styles = StyleSheet.create({
  fill: { flex: 1 },
  page: {
    width: '100%',
    maxWidth: 1088,
    alignSelf: 'center',
    paddingHorizontal: 16,
    paddingTop: 10,
    paddingBottom: 32,
    gap: GAP,
    flexGrow: 1,
  },
  title: {
    flexDirection: 'row',
    flexWrap: 'wrap',
    alignItems: 'center',
    justifyContent: 'space-between',
    gap: 8,
    minHeight: 44,
  },
  titleWords: { flexShrink: 1 },
  lead: { marginTop: -4 },
  clock: { position: 'absolute', top: 0, left: 0, right: 0 },
  under: { position: 'absolute', bottom: 0, left: 0, right: 0, height: 118 },
  foot: { paddingHorizontal: 16, paddingTop: 10 },
});
