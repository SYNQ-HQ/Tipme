import { usePathname, useRouter, useSegments } from 'expo-router';
import {
  useCallback,
  useEffect,
  useMemo,
  useState,
  type ComponentProps,
  type ReactNode,
} from 'react';
import { Pressable, StyleSheet, useWindowDimensions, View } from 'react-native';
import Animated, {
  FadeIn,
  FadeOut,
  SlideInLeft,
  SlideOutLeft,
  useAnimatedStyle,
  useReducedMotion,
  useSharedValue,
} from 'react-native-reanimated';
import { SafeAreaProvider } from 'react-native-safe-area-context';
import { useAccount } from '@/components/account/account-context';
import { maskEmail } from '@/components/account/use-email-code';
import {
  useAmountsHidden,
  writeAmountsHidden,
} from '@/components/dashboard-poster/hidden-amount';
import { useDeveloperOpen } from '@/lib/developers/use-developer-open';
import { go } from '~/native/go';
import { useShell } from '~/shell/session';
import { Logo } from '~/ui/avatar';
import type { IconName } from '~/ui/icon';
import { Face, Photo } from '~/ui/parts';
import { TOP } from '~/ui/purple';
import { useTheme } from '~/ui/theme';
import { BehindContext, useBehind, type Behind } from './hero';
import { own, placeAt, run, tabOf, type Place, type Places } from './places';
import { bell as notices, useBellOpen } from './bell';
import { Bell } from './bell-button';
import { useMenuBar } from './menu-bar';
import { Notices } from './notices';
import { isPad, sidebar, useRoom, useSidebar, useWindowed } from './room';
import { Sidebar, TopBar, type Who } from './sidebar';
import { WidthContext } from './width';

/** What the sidebar takes from the page beside it, and the bar from the page under it. */
export const SIDE = 266;
export const ABOVE = 80;
/** A window of its own has no clock at the top. */
const CLOCK = 24;
const CAMPAIGNS = '/dashboard/campaigns';
const PRINT = '/dashboard/qr/print';
/** The first page of someone's place: its purple goes on behind the frame. */
const FIRST = /^\/dashboard(\/business|\/giving)?$/;

/**
 * The iPad's frame around a set of places (the board, batches 27 to 29): a sidebar beside them, a bar over them,
 * or, in a narrow window, nothing. The pages are the same ones all the while, so a window can change its size
 * with one open. An iPhone has only the pages.
 */
export function Frame(props: ComponentProps<typeof OnPad>) {
  return isPad() ? <OnPad {...props} /> : props.children;
}

function OnPad({
  places,
  who,
  account = false,
  bell = false,
  leads = false,
  children,
}: {
  places: Places;
  who: Who;
  /** The account is what is open, not one of the places. */
  account?: boolean;
  /** These are the person's own places: what happened is behind a bell on Home. */
  bell?: boolean;
  /** Each place has a frame of its own: this one is left for it. */
  leads?: boolean;
  children: ReactNode;
}) {
  const t = useTheme();
  const router = useRouter();
  const { needsFix } = useShell();
  const room = useRoom();
  const side = useSidebar();
  const still = useReducedMotion();
  // A sheet over the places has an address too: what is under it stays the one that is open.
  const path = usePathname();
  const tab = tabOf(useSegments());
  const [{ last, from }, setLast] = useState(() =>
    placeAt(places, path)
      ? { last: path, from: tab }
      : { last: places.main[0]?.href ?? path, from: null },
  );
  if ((last !== path || from !== tab) && placeAt(places, path))
    setLast({ last: path, from: tab });
  const windowed = useWindowed();
  const rung = useBellOpen();
  useEffect(() => notices.leave, [path]);
  const at = account ? null : placeAt(places, last, from);

  const y = useSharedValue(0);
  const [end, setEnd] = useState(TOP);
  const [past, setPast] = useState(false);
  const above =
    room === 'upright' || (room === 'wide' && !side)
      ? ABOVE - (windowed ? CLOCK : 0)
      : 0;
  const behind = useMemo(
    (): Behind => ({ y, end, setEnd, past, setPast, above }),
    [y, end, past, above],
  );

  const onPlace = useCallback(
    (place: Place) => {
      sidebar.leave();
      if (leads) {
        go(router, place.href, 'push');
        return;
      }
      // The first page of its tab, and then the page over it: a window made narrow has a way back.
      router.dismissTo(place.tab as never);
      if (!isFirst(place)) router.push(place.href as never);
    },
    [router, leads],
  );
  const onAccount = useCallback(() => {
    sidebar.leave();
    if (!account) router.push('/dashboard/more' as never);
  }, [router, account]);

  const hidden = useAmountsHidden();
  const campaigns = places.more.find((one) => one.href === CAMPAIGNS);
  const print = places.more.find((one) => one.href === PRINT);
  useMenuBar([
    {
      id: 'account',
      title: 'Account',
      part: 'settings',
      key: ',',
      run: onAccount,
    },
    ...(campaigns
      ? [
          {
            id: 'campaign',
            title: 'New campaign',
            part: 'file' as const,
            key: 'n',
            run: () => {
              onPlace(campaigns);
              router.push(`${CAMPAIGNS}/new` as never);
            },
          },
        ]
      : []),
    ...(print
      ? [
          {
            id: 'print',
            title: 'Print your code',
            part: 'file' as const,
            key: 'p',
            run: () => onPlace(print),
          },
        ]
      : []),
    ...(places.find
      ? [
          {
            id: 'find',
            title: 'Search',
            part: 'edit' as const,
            key: 'f',
            run: () => places.find && onPlace(places.find),
          },
        ]
      : []),
    ...places.main.slice(0, 9).map((place, i) => ({
      id: place.href,
      title: place.label,
      part: 'places' as const,
      key: String(i + 1),
      run: () => onPlace(place),
    })),
    {
      id: 'amounts',
      title: hidden ? 'Show amounts' : 'Hide amounts',
      part: 'view',
      run: () => writeAmountsHidden(!hidden),
    },
    {
      id: 'sidebar',
      title: side ? 'Hide sidebar' : 'Show sidebar',
      part: 'view',
      // A narrow window has no room for one.
      off: room === 'phone',
      run: () => sidebar.toggle(room),
    },
  ]);

  const pad = room !== 'phone';
  const { width } = useWindowDimensions();
  const taken = side === 'beside' ? SIDE : 0;
  const home = pad && !account && FIRST.test(last);
  const parts = {
    places,
    at,
    who,
    needsFix,
    onPlace,
    onAccount,
    onSide: () => sidebar.toggle(room),
  };
  return (
    <BehindContext value={behind}>
      <View style={[styles.fill, { backgroundColor: t.ground }]}>
        {home && <Purple />}
        <View
          style={[
            styles.fill,
            pad && {
              marginLeft: taken,
              marginTop: above,
            },
          ]}
        >
          <WidthContext value={pad ? width - taken : null}>
            <SafeAreaProvider style={styles.clear}>{children}</SafeAreaProvider>
          </WidthContext>
        </View>
        {pad && side !== 'beside' && (
          <TopBar
            {...parts}
            white={home && !past}
            windowed={windowed}
            bell={bell && home && <Bell white={!past} />}
          />
        )}
        {rung && home && bell && <Notices />}
        {side === 'over' && (
          <Animated.View
            entering={FadeIn.duration(200)}
            exiting={FadeOut.duration(150)}
            style={StyleSheet.absoluteFill}
          >
            <Pressable
              accessibilityLabel="Close sidebar"
              onPress={() => sidebar.leave()}
              style={[styles.fill, styles.dim]}
            />
          </Animated.View>
        )}
        {side && (
          <Animated.View
            key={side}
            testID="sidebar"
            accessibilityViewIsModal={side === 'over'}
            onAccessibilityEscape={
              side === 'over' ? () => sidebar.leave() : undefined
            }
            entering={
              still
                ? FadeIn.duration(150)
                : SlideInLeft.springify().duration(300).dampingRatio(1)
            }
            exiting={still ? FadeOut.duration(120) : SlideOutLeft.duration(200)}
            style={[styles.side, windowed ? styles.higher : null]}
          >
            <Sidebar {...parts} width={side === 'over' ? 290 : 246} />
          </Animated.View>
        )}
      </View>
    </BehindContext>
  );
}
/** Whether a place is where its tab begins. */
const isFirst = ({ tab, href }: Place) =>
  tab.replace(/\/\([^)]*\)/g, '') === href;

/** The purple behind the frame, and the page's own ground sliding up over it as the page is scrolled. */
function Purple() {
  const t = useTheme();
  const { y, end, above } = useBehind();
  const slides = useAnimatedStyle(() => ({
    transform: [{ translateY: Math.max(0, above + end - (y?.get() ?? 0)) }],
  }));
  return (
    <View
      testID="behind"
      style={[
        StyleSheet.absoluteFill,
        {
          experimental_backgroundImage: `linear-gradient(to bottom, #823cfb 0px, #6a1fe8 ${above + end}px)`,
        },
      ]}
      pointerEvents="none"
    >
      <Animated.View
        style={[StyleSheet.absoluteFill, { backgroundColor: t.ground }, slides]}
      />
    </View>
  );
}

/** The places of a business or an organisation, with its picture and name: the account is behind them. */
export function PlaceFrame({
  places,
  name = '',
  small,
  icon,
  src,
  children,
}: {
  places: Places;
  /** None until it is read. */
  name?: string;
  small: string;
  icon: IconName;
  src: string | null;
  children: ReactNode;
}) {
  const mark = (
    <Logo
      name={name}
      src={src}
      size={36}
      letter={<Face icon={icon} size={36} />}
    />
  );
  return (
    <Frame places={places} who={{ name, small, mark }}>
      {children}
    </Frame>
  );
}

/** The person's own places, with their photo and name; `account` when what is open is the account itself. */
export function OwnFrame({
  account,
  children,
}: {
  account?: boolean;
  children: ReactNode;
}) {
  const { profile } = useShell();
  const developers = useDeveloperOpen();
  const places = useMemo(() => own(developers), [developers]);
  if (!profile) return account ? <NoPage>{children}</NoPage> : children;
  return (
    <Frame
      places={places}
      account={account}
      bell
      who={{
        name: profile.displayName,
        small: `@${profile.handle}`,
        mark: (
          <Photo
            who={{
              name: profile.displayName,
              avatarPath: profile.avatarPath ?? null,
            }}
            size={36}
          />
        ),
      }}
    >
      {children}
    </Frame>
  );
}

/** The account of a login with no page: beside it, what the person runs. */
function NoPage({ children }: { children: ReactNode }) {
  const { hats } = useShell();
  const { account } = useAccount();
  const places = useMemo(() => run(hats), [hats]);
  return (
    <Frame
      places={places}
      account
      leads
      who={{
        name: account?.email ? maskEmail(account.email) : '',
        small: 'Your account',
        mark: <Face icon="person" size={36} />,
      }}
    >
      {children}
    </Frame>
  );
}

const styles = StyleSheet.create({
  fill: { flex: 1 },
  clear: { backgroundColor: 'transparent' },
  side: {
    position: 'absolute',
    left: 10,
    top: 34,
    bottom: 14,
    borderRadius: 28,
    boxShadow: '0 10px 34px #0000001f',
  },
  higher: { top: 10 },
  dim: { backgroundColor: '#0003' },
});
