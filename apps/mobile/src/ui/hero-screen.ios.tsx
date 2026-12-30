import { Stack, useRouter } from 'expo-router';
import { useCallback, useEffect, useState, type ReactNode } from 'react';
import { RefreshControl, ScrollView, StyleSheet, View } from 'react-native';
import { useSafeAreaInsets } from 'react-native-safe-area-context';
import { Bell } from '~/pad/bell-button';
import { useBehind } from '~/pad/hero';
import { isPad, useColumns, useRoom } from '~/pad/room';
import { useShell } from '~/shell/session';
import { useUnread } from '~/shell/unread';
import { GLASS } from '~/shell/bars';
import { useWhiteClock } from './clock';
import { symbol } from './icon';
import { Photo } from './parts';
import { Press } from './press';
import { TOP } from './purple';
import { Offline, sides, type Reads } from './screen';
import { BRAND, TAP, useTheme } from './theme';
import { Toasts } from './toast';

/** The bar's height under the clock, and the middle of the clock's own line. */
const BAR = 44;
const PAD_BAR = 50;
const CLOCK = 30;

/** The purple this far down it: what is above the page on an iPad has the first part (pad/frame.ios.tsx). */
const purpleAt = (part: number): string =>
  `#${[
    [0x82, 0x6a],
    [0x3c, 0x1f],
    [0xfb, 0xe8],
  ]
    .map(([from = 0, to = 0]) =>
      Math.round(from + (to - from) * part)
        .toString(16)
        .padStart(2, '0'),
    )
    .join('')}`;

/**
 * The first page of someone's place, its money on purple. The purple stands still behind the page and the
 * page slides over it: up, and it is gone; pulled down, there is more of it. While it is behind the bar, the
 * clock and the buttons are white; after, the bar says `title`.
 */
export function HeroScreen({
  title,
  hero,
  acts,
  aside,
  children,
  reads,
  mark,
  testID,
}: {
  /** What the bar says once the top has scrolled away. */
  title: string;
  hero: ReactNode;
  /** The buttons on the purple: under the balance, or beside it where there is room. */
  acts?: ReactNode;
  children?: ReactNode;
  /** What stands in a column of its own on an iPad; under the rest on an iPhone. */
  aside?: ReactNode;
  reads?: Reads;
  /** Whose place this is, when it isn't the person's own: it stands where their photo would. */
  mark?: ReactNode;
  testID?: string;
}) {
  const t = useTheme();
  const insets = useSafeAreaInsets();
  const router = useRouter();
  const { profile } = useShell();
  const { unread } = useUnread();
  const [tall, setTall] = useState(0);
  const [past, setPast] = useState({ bar: false, clock: false });
  useWhiteClock(!past.clock);
  const [pulling, setPulling] = useState(false);
  const pull = useCallback(() => {
    setPulling(true);
    void Promise.all((reads ?? []).map((read) => read?.reload())).finally(() =>
      setPulling(false),
    );
  }, [reads]);
  // On an iPad the frame has the account, and draws the purple that is outside the page.
  const room = useRoom();
  const { y: scrolled, setEnd, setPast: tellPast, above } = useBehind();
  const bare = above > 0;
  const wide = useColumns();
  const bar = bare ? 0 : room === 'phone' ? BAR : PAD_BAR;
  const end = tall ? insets.top + bar + tall : TOP;
  useEffect(() => setEnd(end), [end, setEnd]);
  useEffect(() => tellPast(past.bar), [past.bar, tellPast]);
  const on = past.bar ? t.ink : BRAND.white;
  const news = unread.length;
  const face =
    mark ??
    (profile && (
      <Photo
        who={{
          name: profile.displayName,
          avatarPath: profile.avatarPath ?? null,
        }}
        size={36}
      />
    ));
  return (
    <View
      testID="page"
      style={[
        styles.fill,
        sides(insets),
        {
          backgroundColor: t.ground,
          // The bar's glass shows what is behind the page, so the purple goes once the page is over it.
          experimental_backgroundImage: past.bar
            ? undefined
            : `linear-gradient(to bottom, ${purpleAt(above / (above + end))} 0px, #6a1fe8 ${end}px, #6a1fe8 ${end + 360}px, ${t.ground} ${end + 360}px)`,
        },
      ]}
    >
      <Stack.Screen
        options={{
          headerShown: !bare,
          title: past.bar ? title : '',
          headerTitle: past.bar ? title : '',
          headerTintColor: on,
          // Glass on purple is dark glass: the light kind turns pink.
          headerUserInterfaceStyle: past.bar ? undefined : 'dark',
          unstable_headerRightItems: () => [
            // The bell is about their own page.
            ...(mark
              ? []
              : isPad()
                ? [
                    {
                      type: 'custom' as const,
                      hidesSharedBackground: true,
                      element: <Bell white={!past.bar} />,
                    },
                  ]
                : [
                    {
                      type: 'button' as const,
                      label: 'Notifications',
                      accessibilityLabel: `Notifications, ${news === 0 ? 'none' : news} unread`,
                      icon: {
                        type: 'sfSymbol' as const,
                        name:
                          news > 0 && !GLASS
                            ? 'bell.badge.fill'
                            : symbol('bell'),
                      },
                      tintColor: on,
                      sharesBackground: false,
                      ...(news > 0
                        ? {
                            badge: {
                              value: news > 99 ? '99+' : String(news),
                              style: {
                                color: BRAND.white,
                                backgroundColor: '#d70015',
                              },
                            },
                          }
                        : {}),
                      onPress: () =>
                        router.push('/dashboard/notifications' as never),
                    },
                  ]),
            ...(face && room === 'phone'
              ? [
                  {
                    type: 'custom' as const,
                    // The photo is the button: no glass around it.
                    hidesSharedBackground: true,
                    element: (
                      <Press
                        href="/dashboard/more"
                        accessibilityLabel="Your account"
                        style={styles.me}
                      >
                        {face}
                      </Press>
                    ),
                  },
                ]
              : []),
          ],
        }}
      />
      <ScrollView
        testID={testID}
        style={styles.fill}
        contentInsetAdjustmentBehavior="automatic"
        scrollEventThrottle={32}
        onScroll={({ nativeEvent }) => {
          const { y } = nativeEvent.contentOffset;
          scrolled?.set(y + (bare ? 0 : insets.top + bar));
          const over = tall > 0 && y + insets.top + bar / 2 > tall;
          const clock = tall > 0 && y + CLOCK > tall + above;
          if (over !== past.bar || clock !== past.clock)
            setPast({ bar: over, clock });
        }}
        refreshControl={
          reads ? (
            <RefreshControl
              refreshing={pulling}
              onRefresh={pull}
              tintColor={BRAND.white}
            />
          ) : undefined
        }
        contentContainerStyle={styles.page}
      >
        <View
          testID="hero"
          style={[
            styles.hero,
            room === 'phone' ? null : styles.padHero,
            wide ? styles.across : null,
          ]}
          onLayout={({ nativeEvent }) => setTall(nativeEvent.layout.height)}
        >
          {wide ? <View style={styles.fill}>{hero}</View> : hero}
          {acts && (
            <View style={wide ? styles.acts : styles.under}>{acts}</View>
          )}
        </View>
        <View
          style={[
            styles.body,
            room === 'phone' ? null : styles.padBody,
            { backgroundColor: t.ground },
          ]}
        >
          <Offline />
          {wide && aside ? (
            <View style={styles.columns}>
              <View testID="column" style={styles.column}>
                {children}
              </View>
              <View testID="aside" style={styles.column}>
                {aside}
              </View>
            </View>
          ) : (
            <>
              {children}
              {aside}
            </>
          )}
        </View>
      </ScrollView>
      <Toasts />
    </View>
  );
}

const styles = StyleSheet.create({
  fill: { flex: 1 },
  me: {
    width: TAP,
    height: TAP,
    alignItems: 'center',
    justifyContent: 'center',
  },
  page: { flexGrow: 1 },
  padHero: { paddingHorizontal: 28, paddingBottom: 26 },
  across: { flexDirection: 'row', alignItems: 'flex-end', gap: 32 },
  acts: { width: 350 },
  under: { marginTop: 16 },
  padBody: { paddingHorizontal: 28, paddingTop: 24 },
  columns: { flexDirection: 'row', alignItems: 'flex-start', gap: 24 },
  column: { flex: 1 },
  hero: { paddingTop: 10, paddingHorizontal: 20, paddingBottom: 22 },
  body: {
    flexGrow: 1,
    paddingHorizontal: 16,
    paddingTop: 20,
    paddingBottom: 32,
  },
});
