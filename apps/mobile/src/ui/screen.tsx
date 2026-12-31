import { StatusBar } from 'expo-status-bar';
import {
  useCallback,
  useContext,
  useEffect,
  useState,
  type ReactNode,
  type ComponentRef,
  type Ref,
} from 'react';
import {
  RefreshControl,
  StyleSheet,
  View,
  type NativeScrollEvent,
  type NativeSyntheticEvent,
  type ScrollView,
} from 'react-native';
import {
  KeyboardAwareScrollView,
  KeyboardStickyView,
} from 'react-native-keyboard-controller';
import {
  useSafeAreaInsets,
  type EdgeInsets,
} from 'react-native-safe-area-context';
import { useOnline } from '@/components/use-online';
import { useInList, useTwo } from '~/pad/beside';
import { useColumns } from '~/pad/room';
import { MOST, useGutter, useQuestion } from '~/pad/width';
import {
  Bar,
  InFlow,
  SearchPill,
  useTall,
  type BarAct,
  type SearchField,
} from './bar';
import { useWhiteClock } from './clock';
import { FAB, Fab } from './fab';
import { Icon } from './icon';
import type { BarMenu } from './menu';
import { Button } from './press';
import { Spaced } from './spaced';
import { useTheme } from './theme';
import { Toasts } from './toast';
import { Txt } from './type';

/** Something a screen reads: pulling the page down reads it again. */
export type Reads = readonly (
  { reload: () => Promise<unknown> } | null | undefined
)[];

/** A phone on its side has its camera or its buttons at one: the page keeps clear of them. */
export const sides = ({ left, right }: EdgeInsets) => ({
  paddingLeft: left,
  paddingRight: right,
});

/** The same, for a page that is one scroll with no box around it. */
export const clear = ({ left, right }: EdgeInsets, gutter = 16) => ({
  paddingLeft: gutter + left,
  paddingRight: gutter + right,
});

/** How far a page has gone under its bar: at all, and past its own name. */
export function useUnder() {
  const [over, setOver] = useState(false);
  const [past, setPast] = useState(false);
  const onScroll = useCallback(
    ({ nativeEvent }: NativeSyntheticEvent<NativeScrollEvent>) => {
      const { y } = nativeEvent.contentOffset;
      setOver(y > 2);
      setPast(y > 40);
    },
    [],
  );
  return { over, past, onScroll };
}

/** Pulling a page down: Google's round, in TipMe's colours. */
export function useRefresh(read: () => Promise<unknown>) {
  const t = useTheme();
  const [pulling, setPulling] = useState(false);
  return (
    <RefreshControl
      refreshing={pulling}
      onRefresh={() => {
        setPulling(true);
        void read().finally(() => setPulling(false));
      }}
      colors={[t.link]}
      progressBackgroundColor={t.high}
    />
  );
}

/**
 * One page on Android. Its name is in the bar at the top, or tall on the page until that scrolls away; everything
 * else is in one scroll under it. Pull it down to read it all again.
 */
export function Screen({
  title,
  lead,
  mark,
  end,
  menu,
  act,
  search,
  top,
  children,
  reads,
  foot,
  testID,
  scrollRef,
  root = false,
  small = false,
  held = false,
  middle = false,
  centred = false,
  columns = false,
  offline,
}: {
  title?: string;
  /** A line under the name. */
  lead?: ReactNode;
  /** In place of its name in the bar: TipMe's own mark, on Home. */
  mark?: ReactNode;
  /** One button, at the right of the bar. */
  end?: ReactNode;
  /** Or a menu. */
  menu?: BarMenu | null;
  /** Or something to do. */
  act?: BarAct | null;
  search?: SearchField;
  /** Above everything. */
  top?: ReactNode;
  children?: ReactNode;
  reads?: Reads;
  /** Stays in sight at the bottom while the page scrolls. */
  foot?: ReactNode;
  testID?: string;
  scrollRef?: Ref<ComponentRef<typeof ScrollView>>;
  /** `alone`: outside the dashboard, with no bar above it. */
  root?: boolean | 'alone';
  /** A page one step in: its name is only in the bar. */
  small?: boolean;
  /** Something is on its way that this page must stay for. */
  held?: boolean;
  /** What is on it stands in the middle: one picture and what it says. */
  middle?: boolean;
  /** Nothing on it to type in: beside a tablet's purple it stands in the middle too. */
  centred?: boolean;
  /** It has two columns where there is room for them (pad/columns.tsx). */
  columns?: boolean;
  /** What not being online means here, when it is more than old news. False: nothing. */
  offline?: string | false;
}) {
  useWhiteClock(false);
  const t = useTheme();
  const insets = useSafeAreaInsets();
  const refresh = useRefresh(() =>
    Promise.all((reads ?? []).map((read) => read?.reload())),
  );
  const alone = root === 'alone';
  // A step of a flow has its bar from the flow (shell/flow.tsx).
  const step = useContext(InFlow);
  const across = useColumns() && columns;
  const two = useTwo();
  const inList = useInList();
  const question = useQuestion();
  const gutter = useGutter(
    across
      ? MOST.two
      : question
        ? MOST.question
        : two && !inList
          ? MOST.beside
          : MOST.one,
  );
  const tall = useTall(title, small) && !step && !alone;
  const { over, past, onScroll } = useUnder();
  // How tall the buttons under the page are.
  const [under, setUnder] = useState(0);
  const heading = step ? step.title : alone || tall ? title : undefined;
  const asks = step ? step.search : search;
  const adds = act?.icon === 'plus' ? act : null;
  const own = Boolean(foot);
  const foots = step?.foots;
  useEffect(() => foots?.(own), [foots, own]);
  const buttons =
    foot ||
    (step?.done && (
      <Button full kind="purple" label="Done" onPress={step.done} />
    ));
  return (
    <View
      testID="page"
      style={[styles.fill, sides(insets), { backgroundColor: t.ground }]}
    >
      <StatusBar style="auto" />
      {!alone && !step && (
        <Bar
          title={title}
          mark={mark}
          away={!tall || past}
          over={over}
          end={end}
          menu={menu}
          act={adds ? null : act}
          search={search}
          held={held}
          gutter={gutter}
        />
      )}
      <KeyboardAwareScrollView
        ref={scrollRef as never}
        testID={testID}
        style={styles.fill}
        keyboardShouldPersistTaps="handled"
        keyboardDismissMode="on-drag"
        onScroll={(event) => {
          onScroll(event);
          const { y } = event.nativeEvent.contentOffset;
          step?.over?.(y > 2);
          step?.away(y > 40);
        }}
        scrollEventThrottle={32}
        // Room for the buttons that ride above the keys, and two lines of what is wrong under the field.
        bottomOffset={buttons ? Math.max(128, under - insets.bottom + 44) : 60}
        refreshControl={reads ? refresh : undefined}
        contentContainerStyle={[
          styles.page,
          { paddingHorizontal: gutter },
          alone ? { paddingTop: insets.top + 16 } : null,
          buttons
            ? null
            : { paddingBottom: insets.bottom + (adds ? FAB : 0) + 32 },
          question ? styles.question : null,
          middle || (question && centred) ? styles.middle : null,
        ]}
      >
        {top}
        {heading && (
          <Txt
            kind="title"
            color={t.ink}
            accessibilityRole="header"
            style={styles.heading}
          >
            {heading}
          </Txt>
        )}
        {lead ? (
          <Txt color={t.cardQuiet} style={styles.lead}>
            {lead}
          </Txt>
        ) : null}
        {offline !== false && <Offline words={offline} />}
        {asks && !asks.whole && <SearchPill search={asks} />}
        <Spaced value={GAP}>{children}</Spaced>
      </KeyboardAwareScrollView>
      {buttons && (
        // It rides up with the keyboard, and stands 12 above either.
        <KeyboardStickyView
          testID="page-foot"
          onLayout={({ nativeEvent }) => setUnder(nativeEvent.layout.height)}
          offset={{ opened: insets.bottom }}
          style={[
            styles.foot,
            {
              backgroundColor: t.ground,
              paddingHorizontal: gutter,
              paddingBottom: insets.bottom + 12,
            },
          ]}
        >
          {buttons}
        </KeyboardStickyView>
      )}
      {adds && <Fab act={adds} bottom={insets.bottom} side={gutter} />}
      <Toasts above={adds ? FAB - 16 : 0} />
    </View>
  );
}

/** Said once, at the top of whatever was read before the connection went. */
export function Offline({
  words = 'Offline. This is what we last had.',
}: {
  words?: string;
}) {
  const t = useTheme();
  const online = useOnline();
  if (online) return null;
  return (
    <View
      style={[styles.offline, { backgroundColor: t.high }]}
      accessible
      accessibilityLiveRegion="polite"
    >
      <Icon name="offline" color={t.ink} size={20} />
      <Txt kind="small" style={styles.shrink}>
        {words}
      </Txt>
    </View>
  );
}

/** An older phone's page fades under its bars; here the bar has a colour of its own. */
export const Edges = (_: { bar: boolean; clock: boolean }) => null;

/** Between the parts of a page. */
const GAP = 10;
const styles = StyleSheet.create({
  fill: { flex: 1 },
  page: { paddingTop: 4, paddingBottom: 32, gap: GAP, flexGrow: 1 },
  middle: { justifyContent: 'center', paddingBottom: 60 },
  question: { paddingTop: 34 },
  heading: { marginTop: 4, marginBottom: 6 },
  lead: { marginBottom: 10 },
  offline: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 12,
    borderRadius: 8,
    paddingVertical: 12,
    paddingHorizontal: 16,
    marginBottom: 6,
  },
  shrink: { flexShrink: 1 },
  foot: { paddingTop: 12, gap: 8 },
});
