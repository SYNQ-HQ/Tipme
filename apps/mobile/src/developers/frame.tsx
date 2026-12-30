import { useCanGoBack, useRouter } from 'expo-router';
import {
  useCallback,
  useEffect,
  useMemo,
  useRef,
  useState,
  type ComponentRef,
  type ReactNode,
} from 'react';
import { ScrollView, StyleSheet, View } from 'react-native';
import type { ApiKeyMode, DeveloperOverview } from '@tipme/contracts';
import { useRead } from '@/components/dashboard-redesign/dev-parts';
import { developerApi } from '@/lib/developers/developer-api';
import { devMode } from '@/lib/redesign-developers';
import { PullsHere, usePulls, useSeenAgain } from '~/business/again';
import { Empty } from '~/ui/parts';
import { buzz, Press, TextButton } from '~/ui/press';
import { Screen, type Reads } from '~/ui/screen';
import { RADIUS, TAP, useTheme } from '~/ui/theme';
import { Txt } from '~/ui/type';
import { Failed, Mark, Wait } from './parts';

/** The website keeps the chosen mode under this name too. */
const MODE_KEY = 'tipme-developer-mode';
export const keptMode = (): ApiKeyMode =>
  localStorage.getItem(MODE_KEY) === 'live' ? 'live' : 'test';

/** The one every screen starts in next. */
export const keepMode = (mode: ApiKeyMode): void =>
  localStorage.setItem(MODE_KEY, mode);

/** The mode a link asks for, if it names one. */
export const modeAsked = (asked: string | undefined): ApiKeyMode | null =>
  asked === 'test' || asked === 'live' ? asked : null;

export type Dev = {
  overview: DeveloperOverview;
  mode: ApiKeyMode;
  setMode: (mode: ApiKeyMode) => void;
};

/**
 * What every Developers screen starts from: what is open here and what the account has done, and Test or
 * Live (`asked`: the one a link wants). All a screen's reads are done again together when it is pulled down.
 */
export function useDevelopers(asked: ApiKeyMode | null = null) {
  const { value, reload } = useRead(
    useCallback(() => developerApi.overview(), []),
  );
  const [chosen, setChosen] = useState(() => asked ?? keptMode());
  useEffect(() => {
    if (asked) keepMode(asked);
  }, [asked]);
  // Another screen, over this one, may have changed either.
  useSeenAgain(() => {
    setChosen(keptMode());
    return reload();
  });
  const setMode = useCallback((mode: ApiKeyMode) => {
    setChosen(mode);
    keepMode(mode);
  }, []);
  const { all, reads } = usePulls();
  const overview = value.kind === 'ok' ? value.data : null;
  return {
    value,
    reload,
    overview,
    mode: overview ? devMode(chosen, overview.modes) : chosen,
    setMode,
    pulls: all,
    reads: useMemo((): Reads => [...reads, { reload }], [reads, reload]),
  };
}

/** Developers isn't open here, still loading, or didn't load; otherwise what it's asked to show. */
export function Body({
  of: { value, reload, overview, mode, setMode, pulls },
  children,
}: {
  of: ReturnType<typeof useDevelopers>;
  children: (dev: Dev) => ReactNode;
}) {
  if (value.kind === 'loading') return <Wait words="Loading Developers" />;
  if (value.kind === 'failed')
    return value.status === 404 ? (
      <Empty
        title="Developer tools aren’t open yet"
        body="Your tip page works as usual."
      />
    ) : (
      <Failed what="Your developer tools" onRetry={reload} />
    );
  return (
    <PullsHere value={pulls}>
      {overview && children({ overview, mode, setMode })}
    </PullsHere>
  );
}

/**
 * A page of its own over the tabs: one webhook, one app, a new app. The phone's own back leads to its
 * list; `up` does when nothing is behind it (a link opened the app here).
 */
export function DevPage({
  title,
  up,
  marked = false,
  children,
}: {
  title: string;
  up: { label: string; href: string };
  /** Say whether this is Test or Live. */
  marked?: boolean;
  children: (dev: Dev) => ReactNode;
}) {
  const t = useTheme();
  const router = useRouter();
  const under = useCanGoBack();
  const of = useDevelopers();
  return (
    <Screen
      title={title}
      reads={of.reads}
      testID="developers-page"
      end={
        marked && of.overview ? (
          <Mark tone="plain" on="ground">
            {of.mode === 'live' ? 'Live' : 'Test'}
          </Mark>
        ) : undefined
      }
      top={
        under ? undefined : (
          <TextButton
            label={up.label}
            color={t.ink}
            onPress={() => router.replace(up.href as never)}
          />
        )
      }
    >
      <Body of={of}>{children}</Body>
    </Screen>
  );
}

/** Tabs that slide sideways: the one you are on is brought into view, also once another joins them. */
export function Tabs<T extends string>({
  label,
  tabs,
  now,
  onChange,
}: {
  label: string;
  tabs: readonly { id: T; name: string }[];
  now: T;
  onChange: (id: T) => void;
}) {
  const t = useTheme();
  const list = useRef<ComponentRef<typeof ScrollView>>(null);
  const places = useRef<Partial<Record<T, number>>>({});
  const show = useCallback(() => {
    const x = places.current[now];
    if (x !== undefined)
      list.current?.scrollTo({ x: Math.max(0, x - 60), animated: true });
  }, [now]);
  useEffect(show, [show]);
  return (
    <ScrollView
      ref={list}
      horizontal
      showsHorizontalScrollIndicator={false}
      accessibilityRole="tablist"
      accessibilityLabel={label}
      onContentSizeChange={show}
      style={styles.tabs}
      contentContainerStyle={styles.tabsInside}
    >
      {tabs.map(({ id, name }) => (
        <View
          key={id}
          onLayout={(event) => {
            places.current[id] = event.nativeEvent.layout.x;
            if (id === now) show();
          }}
        >
          <Press
            accessibilityRole="tab"
            accessibilityState={{ selected: id === now }}
            accessibilityLabel={name}
            onPress={() => {
              if (id === now) return;
              buzz.step();
              onChange(id);
            }}
            style={[
              styles.tab,
              { backgroundColor: id === now ? t.on : t.tile },
            ]}
          >
            <Txt kind="small" weight={700} color={id === now ? t.onInk : t.ink}>
              {name}
            </Txt>
          </Press>
        </View>
      ))}
    </ScrollView>
  );
}

/** Test or Live, over everything that has a mode. */
export function ModeSwitch({
  mode,
  open,
  onChange,
}: {
  mode: ApiKeyMode;
  /** Which are open; null until it's known. */
  open: Record<ApiKeyMode, boolean> | null;
  onChange: (mode: ApiKeyMode) => void;
}) {
  const t = useTheme();
  return (
    <View
      accessibilityRole="radiogroup"
      accessibilityLabel="Test or live"
      style={styles.modes}
    >
      {(['test', 'live'] as const).map((option) => {
        const on = option === mode;
        const shut = !open?.[option];
        return (
          <Press
            key={option}
            accessibilityRole="radio"
            accessibilityLabel={option === 'live' ? 'Live' : 'Test'}
            accessibilityState={{ checked: on, disabled: shut }}
            disabled={shut}
            onPress={() => {
              if (on) return;
              buzz.step();
              onChange(option);
            }}
            style={[
              styles.tab,
              { backgroundColor: on ? t.on : t.tile },
              shut ? styles.shut : null,
            ]}
          >
            <Txt kind="small" weight={700} color={on ? t.onInk : t.ink}>
              {option === 'live' ? 'Live' : 'Test'}
            </Txt>
          </Press>
        );
      })}
    </View>
  );
}

const styles = StyleSheet.create({
  tabs: { marginHorizontal: -16, flexGrow: 0 },
  tabsInside: { gap: 6, paddingHorizontal: 16, paddingVertical: 2 },
  tab: {
    minHeight: TAP,
    minWidth: TAP,
    justifyContent: 'center',
    alignItems: 'center',
    paddingHorizontal: 16,
    borderRadius: RADIUS.full,
  },
  modes: { flexDirection: 'row', gap: 6 },
  shut: { opacity: 0.55 },
});
