import { StatusBar } from 'expo-status-bar';
import {
  Fragment,
  useCallback,
  useContext,
  useState,
  type ReactNode,
  type ComponentRef,
  type Ref,
} from 'react';
import {
  RefreshControl,
  StyleSheet,
  View,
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
import { useTwo } from '~/pad/beside';
import { Keys, KeysContext, type KeyField } from '~/pad/keys';
import { useColumns, usePad } from '~/pad/room';
import { SheetFoot } from '~/pad/sheet-foot';
import { MOST, useGutter, useNameOnPage, useQuestion } from '~/pad/width';
import { Bar, InFlow, type BarAct, type SearchField } from './bar';
import { useWhiteClock } from './clock';
import { Icon } from './icon';
import type { BarMenu } from './menu';
import { OnSheet, useTheme } from './theme';
import { Toasts } from './toast';
import { Txt } from './type';

/** Something a screen reads: pulling the page down reads it again. */
export type Reads = readonly (
  { reload: () => Promise<unknown> } | null | undefined
)[];

/** A phone with its clock down one side: the page keeps clear of it. */
export const sides = ({ left, right }: EdgeInsets) => ({
  paddingLeft: left,
  paddingRight: right,
});

/** The same, for a page that is one scroll with no box around it. `gutter`: an iPad's page has more room. */
export const clear = ({ left, right }: EdgeInsets, gutter = 16) => ({
  paddingLeft: gutter + left,
  paddingRight: gutter + right,
});

/**
 * One page on an iPhone. Its name is in the phone's own bar, large until the page scrolls; everything else is
 * in one scroll under it. Pull it down to read it all again.
 */
export function Screen({
  title,
  lead,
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
  /** One button, at the right of the bar. */
  end?: ReactNode;
  /** Or a menu. */
  menu?: BarMenu | null;
  /** Or a button of the phone's own. */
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
  /** A page one step in: its name stays small, in the middle of the bar. */
  small?: boolean;
  /** Something is on its way that this page must stay for. */
  held?: boolean;
  /** What is on it stands in the middle: one picture and what it says. */
  middle?: boolean;
  /** Nothing on it to type in: beside an iPad's purple, where there is room, it stands in the middle too. */
  centred?: boolean;
  /** It has two columns where there is room for them (pad/columns.tsx). */
  columns?: boolean;
  /** What not being online means here, when it is more than old news. False: nothing. */
  offline?: string | false;
}) {
  useWhiteClock(false);
  const t = useTheme();
  const insets = useSafeAreaInsets();
  const [pulling, setPulling] = useState(false);
  const pull = useCallback(() => {
    setPulling(true);
    void Promise.all((reads ?? []).map((read) => read?.reload())).finally(() =>
      setPulling(false),
    );
  }, [reads]);
  const alone = root === 'alone';
  // A step of a flow has its bar from the flow (shell/flow.ios.tsx).
  const step = useContext(InFlow);
  // On an iPad a page's name stands over what is on it, in the same column.
  const across = useColumns() && columns;
  const two = useTwo();
  const question = useQuestion();
  const most = question ? MOST.question : two ? MOST.beside : MOST.one;
  const gutter = useGutter(across ? MOST.two : most);
  const named = useNameOnPage() && !small && !step && !alone && !!title;
  const [gone, setGone] = useState(false);
  // On an iPad's sheet, a field of figures has its keys on the page.
  const [keys, setKeys] = useState<KeyField | null>(null);
  // How tall the buttons under the page are.
  const [under, setUnder] = useState(0);
  const pad = usePad();
  const draws = useContext(OnSheet) && pad;
  const Foot = draws ? SheetFoot : KeyboardStickyView;
  const heading = step ? step.title : alone || named ? title : undefined;
  // The phone finds the scroll it shrinks the page's name by only a few views down: one box more around a page
  // with a bar, and its large name stays where it is while the page goes under it.
  const Around = alone || step ? Boxed : Fragment;
  return (
    <Around>
      <StatusBar style="auto" />
      {!alone && !step && (
        <Bar
          title={named && !gone ? '' : title}
          end={end}
          menu={menu}
          act={act}
          search={search}
          small={small || named}
          held={held}
        />
      )}
      <KeyboardAwareScrollView
        ref={scrollRef as never}
        testID={testID}
        style={[styles.fill, { backgroundColor: t.ground }]}
        contentInsetAdjustmentBehavior="automatic"
        keyboardShouldPersistTaps="handled"
        keyboardDismissMode="interactive"
        onScroll={
          step?.title
            ? ({ nativeEvent }) =>
                // From under the bar, which is 44 below the clock.
                step.away(nativeEvent.contentOffset.y + insets.top + 44 > 40)
            : named
              ? ({ nativeEvent }) =>
                  setGone(nativeEvent.contentOffset.y + insets.top + 50 > 44)
              : undefined
        }
        scrollEventThrottle={32}
        // Room for the buttons that ride above the keys, and two lines of what is wrong under the field.
        bottomOffset={foot ? Math.max(128, under - insets.bottom + 44) : 60}
        refreshControl={
          reads ? (
            <RefreshControl refreshing={pulling} onRefresh={pull} />
          ) : undefined
        }
        contentContainerStyle={[
          styles.page,
          Around === Fragment
            ? clear(insets, gutter)
            : { paddingHorizontal: gutter },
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
            style={question ? styles.beside : null}
          >
            {heading}
          </Txt>
        )}
        {lead ? (
          <Txt kind="small" color={t.cardQuiet} style={styles.lead}>
            {lead}
          </Txt>
        ) : null}
        {offline !== false && <Offline words={offline} />}
        <KeysContext value={draws ? setKeys : null}>{children}</KeysContext>
      </KeyboardAwareScrollView>
      {(foot || keys) && (
        // It rides up with the keyboard, and stands 10 above either.
        <Foot
          testID="page-foot"
          onLayout={({ nativeEvent }) => setUnder(nativeEvent.layout.height)}
          offset={{ opened: insets.bottom }}
          style={[
            styles.foot,
            {
              paddingHorizontal: gutter,
              paddingBottom: keys ? 14 : insets.bottom + 10,
              experimental_backgroundImage: `linear-gradient(to bottom, ${t.ground}00, ${t.ground} 24px)`,
            },
          ]}
        >
          {foot}
          {keys && <Keys field={keys} />}
        </Foot>
      )}
      <Toasts />
    </Around>
  );
}

function Boxed({ children }: { children: ReactNode }) {
  const t = useTheme();
  const insets = useSafeAreaInsets();
  return (
    <View
      testID="page"
      style={[styles.fill, sides(insets), { backgroundColor: t.ground }]}
    >
      {children}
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
    <View style={styles.offline} accessible accessibilityLiveRegion="polite">
      <Icon name="offline" color={t.cardQuiet} size={17} />
      <Txt kind="small" color={t.cardQuiet} style={styles.shrink}>
        {words}
      </Txt>
    </View>
  );
}

/** The phone fades the page under its own bars itself. */
export const Edges = (_: { bar: boolean; clock: boolean }) => null;

const styles = StyleSheet.create({
  fill: { flex: 1 },
  page: {
    paddingHorizontal: 16,
    paddingTop: 4,
    paddingBottom: 32,
    gap: 10,
    flexGrow: 1,
  },
  middle: { justifyContent: 'center', paddingBottom: 60 },
  question: { paddingTop: 34 },
  // In line with the words under it.
  beside: { marginHorizontal: 4 },
  lead: { marginHorizontal: 4, marginBottom: 6 },
  offline: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 7,
    marginHorizontal: 4,
    marginBottom: 8,
  },
  shrink: { flexShrink: 1 },
  foot: {
    paddingHorizontal: 16,
    paddingTop: 24,
    marginTop: -24,
    gap: 12,
  },
});
