import { useRouter } from 'expo-router';
import { useCallback, useEffect, useRef, type ReactNode } from 'react';
import { StyleSheet } from 'react-native';
import type { ApiKeyMode, DeveloperOverview } from '@tipme/contracts';
import { DEVELOPERS } from '@/lib/developers/developer-paths';
import { devMode } from '@/lib/redesign-developers';
import { PullsHere } from '~/business/again';
import { go } from '~/native/go';
import { changed, useChanged, useHears, useTwo } from '~/pad/beside';
import { useShell } from '~/shell/session';
import { ListRow, Section } from '~/ui/list';
import type { BarMenu } from '~/ui/menu';
import { Alone, LoadFailed, RowBones } from '~/ui/parts';
import { Screen, type Reads } from '~/ui/screen';
import { useTheme } from '~/ui/theme';
import { Icon } from '~/ui/icon';
import { Txt } from '~/ui/type';
import { keptMode, useDevelopers, type Dev } from './frame';
import { MONO } from './parts';
import { COPY_BY_HAND, useCopy } from './use-copy';

// What every Developers page of the iPhone is made of (the board, batch 26). Each part has a page of its own
// in the QR tab; what is made or changed there rises in a sheet (dev-sheet.ios.tsx).

/** What was last read, for the page that opens next: it is there at once, and read again. */
const known = new WeakMap<object, DeveloperOverview>();
const NOBODY = {};
const MODE = 'developers: test or live';

/** What is open here, as `useDevelopers` reads it, and as it was last read until that has come. */
export function useOverview(asked: ApiKeyMode | null = null) {
  const { profile } = useShell();
  const of = useDevelopers(asked);
  const { value, overview: read, setMode: keep } = of;
  // On an iPad the list and what is open beside it are in one mode, whichever of them it was chosen in.
  useHears(MODE, () => keep(keptMode()), useTwo() !== null);
  const setMode = useCallback(
    (mode: ApiKeyMode) => {
      keep(mode);
      changed(MODE);
    },
    [keep],
  );
  useEffect(() => {
    if (asked) changed(MODE);
  }, [asked]);
  useChanged(DEVELOPERS, () => of.reads?.forEach((one) => void one?.reload()));
  const shut = value.kind === 'failed' && value.status === 404;
  useEffect(() => {
    if (read) known.set(profile ?? NOBODY, read);
  }, [read, profile]);
  return {
    of: { ...of, setMode },
    overview: read ?? (shut ? null : (known.get(profile ?? NOBODY) ?? null)),
    /** Developers isn't open to them, or it didn't load. */
    without: shut
      ? ('shut' as const)
      : value.kind === 'failed'
        ? ('failed' as const)
        : ('loading' as const),
  };
}

export const Shut = () => (
  <Alone
    icon="code"
    title="Developer tools aren’t open yet"
    body="Your tip page works as usual."
  />
);

export type DevHere = Dev & { reads: Reads };

/** A page of Developers: once it is known what is open here, it draws itself. */
export function DevPlace({
  title,
  large = false,
  rows = 4,
  asked = null,
  children,
}: {
  title: string;
  large?: boolean;
  /** How many rows it is likely to have. */
  rows?: number;
  /** The mode a link wants. */
  asked?: ApiKeyMode | null;
  children: (dev: DevHere) => ReactNode;
}) {
  const { of, overview, without } = useOverview(asked);
  if (!overview)
    return (
      <Screen
        title={without === 'shut' ? '' : title}
        small={without === 'shut' || !large}
        middle={without !== 'loading'}
      >
        {without === 'shut' ? (
          <Shut />
        ) : without === 'failed' ? (
          <LoadFailed onRetry={of.reload} body={CHECK} />
        ) : (
          <Section>
            <RowBones rows={rows} label="Loading Developers" />
          </Section>
        )}
      </Screen>
    );
  return (
    <PullsHere value={of.pulls}>
      {children({
        overview,
        mode: devMode(of.mode, overview.modes),
        setMode: of.setMode,
        reads: of.reads,
      })}
    </PullsHere>
  );
}
export const CHECK = 'Check your connection and try again.';

/** A list that is still coming, or didn't come. Null: it is there. */
export const notYet = (
  read: {
    value: { kind: 'loading' } | { kind: 'failed' } | { kind: 'ok' };
    reload: () => Promise<unknown>;
  },
  label: string,
  rows = 4,
): ReactNode =>
  read.value.kind === 'loading' ? (
    <Section>
      <RowBones rows={rows} label={label} />
    </Section>
  ) : read.value.kind === 'failed' ? (
    <LoadFailed onRetry={read.reload} body={CHECK} />
  ) : null;

/** What this page was about isn't there. */
export const Gone = ({ title, body }: { title: string; body: string }) => (
  <Screen title="" small middle>
    <Alone icon="search" title={title} body={body} />
  </Screen>
);

/** Test or Live, over everything that has a mode. */
export function modeMenu({ mode, setMode, overview: { modes } }: Dev): BarMenu {
  return {
    label: 'Test or live',
    words: mode === 'live' ? 'Live' : 'Test',
    groups: [
      (['test', 'live'] as const).map((one) => ({
        label: one === 'live' ? 'Live' : 'Test',
        note: modes[one] ? undefined : 'Not open yet',
        on: one === mode,
        off: !modes[one],
        onPress: () => setMode(one),
      })),
    ],
  };
}

/** To a sheet or a page, from a button of the phone's own bar. */
export function useOpen(): (href: string) => void {
  const router = useRouter();
  return (href) => go(router, href, 'push');
}

/** An older address asks for a sheet at once (`?make=live`): once, over the page it belongs to. */
export function useOpensOnce(href: string | null): void {
  const open = useOpen();
  const done = useRef(false);
  useEffect(() => {
    if (!href || done.current) return;
    done.current = true;
    open(href);
  });
}

/** Code, in the phone's own typewriter face. */
export function Code({
  children,
  testID,
  quiet = false,
}: {
  children: string;
  testID?: string;
  quiet?: boolean;
}) {
  const t = useTheme();
  return (
    <Txt
      kind="small"
      selectable
      testID={testID}
      color={quiet ? t.cardQuiet : t.cardInk}
      style={styles.mono}
    >
      {children}
    </Txt>
  );
}

/** One line to copy, at a touch anywhere on it. */
export function CopyRow({ text, name }: { text: string; name: string }) {
  const t = useTheme();
  const { said, copy } = useCopy(text);
  return (
    <ListRow
      title={<Code>{text}</Code>}
      small={said === 'by-hand' ? COPY_BY_HAND : undefined}
      label={said === 'done' ? `Copied ${name}` : `Copy ${name}`}
      onPress={() => void copy()}
      end={
        <Icon
          name={said === 'done' ? 'check' : 'copy'}
          color={t.link}
          size={18}
        />
      }
    />
  );
}

/** A tick before something that is so. */
export const Ticked = () => {
  const t = useTheme();
  return <Icon name="check" color={t.link} size={17} width={3} />;
};

const styles = StyleSheet.create({
  mono: { fontFamily: MONO, letterSpacing: 0 },
});
