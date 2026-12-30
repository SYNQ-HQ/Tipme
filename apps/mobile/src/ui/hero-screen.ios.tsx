import { Stack, useRouter } from 'expo-router';
import { useCallback, useState, type ReactNode } from 'react';
import { RefreshControl, ScrollView, StyleSheet, View } from 'react-native';
import { useSafeAreaInsets } from 'react-native-safe-area-context';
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
const CLOCK = 30;

/**
 * The first page of someone's place, its money on purple. The purple stands still behind the page and the
 * page slides over it: up, and it is gone; pulled down, there is more of it. While it is behind the bar, the
 * clock and the buttons are white; after, the bar says `title`.
 */
export function HeroScreen({
  title,
  hero,
  children,
  reads,
  mark,
  testID,
}: {
  /** What the bar says once the top has scrolled away. */
  title: string;
  hero: ReactNode;
  children?: ReactNode;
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
  const end = tall ? insets.top + BAR + tall : TOP;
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
            : `linear-gradient(to bottom, #823cfb 0px, #6a1fe8 ${end}px, #6a1fe8 ${end + 360}px, ${t.ground} ${end + 360}px)`,
        },
      ]}
    >
      <Stack.Screen
        options={{
          title: past.bar ? title : '',
          headerTitle: past.bar ? title : '',
          headerTintColor: on,
          // Glass on purple is dark glass: the light kind turns pink.
          headerUserInterfaceStyle: past.bar ? undefined : 'dark',
          unstable_headerRightItems: () => [
            // The bell is about their own page.
            ...(mark
              ? []
              : [
                  {
                    type: 'button' as const,
                    label: 'Notifications',
                    accessibilityLabel: `Notifications, ${news === 0 ? 'none' : news} unread`,
                    icon: {
                      type: 'sfSymbol' as const,
                      name:
                        news > 0 && !GLASS ? 'bell.badge.fill' : symbol('bell'),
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
            ...(face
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
          const bar = tall > 0 && y + insets.top + BAR / 2 > tall;
          const clock = tall > 0 && y + CLOCK > tall;
          if (bar !== past.bar || clock !== past.clock) setPast({ bar, clock });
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
          style={styles.hero}
          onLayout={({ nativeEvent }) => setTall(nativeEvent.layout.height)}
        >
          {hero}
        </View>
        <View style={[styles.body, { backgroundColor: t.ground }]}>
          <Offline />
          {children}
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
  hero: { paddingTop: 10, paddingHorizontal: 20, paddingBottom: 22 },
  body: {
    flexGrow: 1,
    paddingHorizontal: 16,
    paddingTop: 20,
    paddingBottom: 32,
  },
});
