import { useNavigation } from 'expo-router';
import { useIsFocused, useNavigationState } from 'expo-router/react-navigation';
import {
  createContext,
  useContext,
  useEffect,
  useEffectEvent,
  useRef,
  useState,
  type ComponentRef,
  type ReactNode,
} from 'react';
import { BackHandler, StyleSheet, TextInput, View } from 'react-native';
import Animated, { useReducedMotion } from 'react-native-reanimated';
import { useSafeAreaInsets } from 'react-native-safe-area-context';
import { useInList, useNoBack, useTwo } from '~/pad/beside';
import { Icon, type IconName } from './icon';
import { Leaves } from './leaves';
import { MenuButton, type BarMenu } from './menu';
import { IconButton, Press } from './press';
import { RADIUS, TAP, useTheme } from './theme';
import { FONT, Txt } from './type';

export interface SearchField {
  placeholder: string;
  onChange: (words: string) => void;
  /** The page is for searching: the bar itself is the field. Otherwise it is on the page. */
  whole?: boolean;
}

/** One button at the right of the bar. `main`: the one that keeps what was changed, said in words. */
/** What fetches a file. */
export const DOWNLOAD: IconName = 'down';

export interface BarAct {
  label: string;
  icon?: IconName;
  onPress: () => void;
  disabled?: boolean;
  main?: boolean;
  /** Said in words; with `main`, on a ground of its own. */
  words?: boolean;
}

/**
 * Inside pages that cover a place (shell/bars.tsx), whose first page has a cross. It is told how the page in sight
 * is left; none while the page has to stay.
 */
export const Rises = createContext<
  ((leave: (() => void) | null) => void) | null
>(null);
/** Pages that cover a place but are one themselves: the account. Its first page goes back, and has no cross. */
export const GoesBack = createContext(false);
/**
 * Inside a flow (shell/flow.tsx): its steps have their bars from it. A step's name is on the page, where a long
 * one can take two lines, and is said small in the bar once it has scrolled away.
 */
export const InFlow = createContext<{
  title?: string;
  away: (gone: boolean) => void;
  /** Something of the page is under the bar. */
  over?: (under: boolean) => void;
  /** This step is the one in sight. */
  open: boolean;
  /** A field to search with, at the top of the page. */
  search?: SearchField;
  /** It is the last: a wide button at the foot says so. */
  done?: () => void;
  /** The page has buttons of its own there. */
  foots?: (own: boolean) => void;
} | null>(null);

/** Runs when a step is come back to: the phone doesn't give its field the keyboard again by itself. */
export function useComeBack(then: () => void): void {
  const open = useContext(InFlow)?.open ?? true;
  const was = useRef(open);
  const back = useEffectEvent(then);
  useEffect(() => {
    if (open && !was.current) back();
    was.current = open;
  }, [open]);
}

/** While `on`, the phone's own way back does this. */
export function useHardwareBack(on: boolean, then: () => void): void {
  const back = useEffectEvent(then);
  useEffect(() => {
    if (!on) return;
    const sub = BackHandler.addEventListener('hardwareBackPress', () => {
      back();
      return true;
    });
    return () => sub.remove();
  }, [on]);
}

/** How high the bar is, under the clock. */
export const BAR = 64;

/** The bar as it looks. What it does is said by `Bar` for a page, and by a flow for its steps. */
export function BarLook({
  title = '',
  mark,
  way,
  away = true,
  over = false,
  middle,
  end,
  menu,
  acts = [],
  search,
  gutter = 0,
}: {
  title?: string;
  /** In place of a name: TipMe's own mark, on Home. */
  mark?: ReactNode;
  /** The button at the left. */
  way?: { icon: 'back' | 'x'; label: string; onPress: () => void } | null;
  /** The name is on the page, and this far it is still in sight there: not said twice. */
  away?: boolean;
  /** Something is under it. */
  over?: boolean;
  /** How far along they are. */
  middle?: ReactNode;
  end?: ReactNode;
  menu?: BarMenu | null;
  acts?: readonly BarAct[];
  search?: SearchField;
  /** On a wide page it stands over the page's own column. */
  gutter?: number;
}) {
  const t = useTheme();
  const { top } = useSafeAreaInsets();
  const still = useReducedMotion();
  const fades = still ? null : styles.fades;
  const asks = search?.whole ? search : undefined;
  return (
    <Animated.View
      testID="top-bar"
      style={[
        fades,
        { paddingTop: top, backgroundColor: over ? t.bar : t.ground },
      ]}
    >
      <View
        style={[styles.bar, { marginHorizontal: Math.max(0, gutter - 16) }]}
      >
        {way && (
          <IconButton icon={way.icon} label={way.label} onPress={way.onPress} />
        )}
        {asks ? (
          <Field search={asks} way={Boolean(way)} />
        ) : (
          <View style={[styles.name, way ? null : styles.alone]}>
            {mark ?? middle ?? (
              <Animated.View
                style={[fades, { opacity: away ? 1 : 0 }]}
                // While it is on the page, it is read there.
                accessibilityElementsHidden={!away}
                importantForAccessibility={
                  away ? 'auto' : 'no-hide-descendants'
                }
              >
                <Txt
                  kind="sheet"
                  numberOfLines={1}
                  accessibilityRole="header"
                  maxFontSizeMultiplier={1.2}
                >
                  {title}
                </Txt>
              </Animated.View>
            )}
          </View>
        )}
        {acts.map((act) => (
          <Act key={act.label} act={act} />
        ))}
        {end}
        {menu && <MenuButton menu={menu} />}
      </View>
    </Animated.View>
  );
}

/** Google writes what a button does: "Save", never a tick. */
function Act({ act }: { act: BarAct }) {
  const t = useTheme();
  if (act.icon && !act.words && !act.main)
    return (
      <IconButton
        icon={act.icon}
        label={act.label}
        disabled={act.disabled}
        onPress={act.onPress}
      />
    );
  const filled = act.main && act.words && !act.disabled;
  const ink = act.disabled ? t.cardQuiet : filled ? t.mainInk : t.link;
  return (
    <Press
      accessibilityLabel={act.label}
      accessibilityState={{ disabled: act.disabled }}
      disabled={act.disabled}
      onPress={act.onPress}
      ripple={ink}
      style={[
        styles.act,
        filled ? [styles.filled, { backgroundColor: t.main }] : null,
      ]}
    >
      <Txt kind="card" color={ink} maxFontSizeMultiplier={1.3}>
        {act.label}
      </Txt>
    </Press>
  );
}

/** The bar as a field: what is typed, and a cross to empty it. */
function Field({ search, way }: { search: SearchField; way: boolean }) {
  const t = useTheme();
  const own = useRef<ComponentRef<typeof TextInput>>(null);
  const [words, setWords] = useState('');
  const say = (next: string) => {
    setWords(next);
    search.onChange(next);
  };
  return (
    <>
      <TextInput
        ref={own}
        autoFocus
        accessibilityLabel="Search"
        accessibilityRole="search"
        placeholder={search.placeholder}
        placeholderTextColor={t.cardQuiet}
        selectionColor={`${t.link}66`}
        cursorColor={t.link}
        autoCapitalize="none"
        autoCorrect={false}
        returnKeyType="search"
        maxFontSizeMultiplier={1.4}
        value={words}
        onChangeText={say}
        style={[styles.field, way ? null : styles.alone, { color: t.ink }]}
      />
      {words !== '' && (
        <IconButton
          icon="x"
          label="Clear search"
          onPress={() => {
            say('');
            own.current?.focus();
          }}
        />
      )}
    </>
  );
}

/** A field to search what is on the page with, at its top. */
export function SearchPill({ search }: { search: SearchField }) {
  const t = useTheme();
  const own = useRef<ComponentRef<typeof TextInput>>(null);
  const [words, setWords] = useState('');
  const say = (next: string) => {
    setWords(next);
    search.onChange(next);
  };
  return (
    <View style={[styles.pill, { backgroundColor: t.high }]}>
      <Icon name="search" color={t.cardQuiet} size={24} />
      <TextInput
        ref={own}
        accessibilityLabel={search.placeholder}
        accessibilityRole="search"
        placeholder={search.placeholder}
        placeholderTextColor={t.cardQuiet}
        selectionColor={`${t.link}66`}
        cursorColor={t.link}
        autoCapitalize="none"
        autoCorrect={false}
        returnKeyType="search"
        maxFontSizeMultiplier={1.6}
        value={words}
        onChangeText={say}
        style={[styles.field, styles.inPill, { color: t.ink }]}
      />
      {words !== '' && (
        <IconButton
          icon="x"
          label="Clear search"
          color={t.cardQuiet}
          onPress={() => {
            say('');
            own.current?.focus();
          }}
        />
      )}
    </View>
  );
}

/**
 * The bar of a page: what it is called at the left after the way back, and what there is to do at the right. The
 * first page of what covers a place has a cross.
 */
export function Bar({
  title,
  end,
  menu,
  first,
  act,
  search,
  held = false,
  mark,
  away,
  over,
  gutter,
}: {
  title?: string;
  /** For an iPhone, whose bar can be tall itself. */
  small?: boolean;
  end?: ReactNode;
  /** A menu at the right, after `act` if there is both. */
  menu?: BarMenu | null;
  /** Before the rest: searching a list. */
  first?: BarAct | null;
  act?: BarAct | null;
  search?: SearchField;
  /** Something is on its way that this page must stay for: no way back, the phone's own neither. */
  held?: boolean;
  mark?: ReactNode;
  away?: boolean;
  over?: boolean;
  gutter?: number;
}) {
  const rises = useContext(Rises);
  const goesBack = useContext(GoesBack);
  const navigation = useNavigation();
  const { first: outermost, noWay } = useWay();
  const leaves = useContext(Leaves);
  const inSight = useIsFocused();
  const out = () =>
    leaves
      ? leaves()
      : outermost
        ? navigation.getParent()?.goBack()
        : navigation.goBack();
  const leave = useEffectEvent(out);
  useEffect(() => {
    if (!rises || !inSight) return;
    rises(held ? null : () => leave());
    return () => rises(null);
  }, [rises, inSight, held]);
  useHardwareBack((held || leaves !== null) && inSight, () => {
    if (!held) leaves?.();
  });
  const crosses = outermost && !leaves && rises !== null && !goesBack;
  return (
    <BarLook
      title={title}
      mark={mark}
      away={away}
      over={over}
      gutter={gutter}
      end={end}
      menu={menu}
      acts={[first, act].filter((one) => one != null)}
      search={search}
      way={
        held || (noWay && !leaves)
          ? null
          : {
              icon: crosses ? 'x' : 'back',
              label: crosses ? 'Close' : 'Back',
              onPress: () => {
                // Pressed twice, it must not leave what is behind it too.
                if (navigation.isFocused()) out();
              },
            }
      }
    />
  );
}

/** Whether the page is the first of its own, and whether there is nothing to go back to from it. */
export function useWay(): { first: boolean; noWay: boolean } {
  const rises = useContext(Rises);
  const noBack = useNoBack();
  const inList = useInList();
  const first = useNavigationState((state) => state.index === 0);
  return { first, noWay: noBack || inList || (first && rises === null) };
}

/** Said before its page is drawn on an iPhone, whose own bar would otherwise come up small. Here the page has it. */
export const BarSoon = (_: { title: string; small?: boolean }) => null;

/** Whether a page's name stands tall on it, as well as in the bar once it has scrolled away: not a tab's first page. */
export function useTall(title: string | undefined, small: boolean): boolean {
  const rises = useContext(Rises);
  const inList = useInList();
  const two = useTwo();
  const { first } = useWay();
  // Beside its pages a list has its name as it does alone: tall, when the tab has a first page before it.
  const inside = inList ? two?.lasting.part === true : !first || rises !== null;
  return Boolean(title) && !small && inside;
}

const styles = StyleSheet.create({
  fades: {
    transitionProperty: ['backgroundColor', 'opacity'],
    transitionDuration: 150,
  } as never,
  bar: {
    flexDirection: 'row',
    alignItems: 'center',
    minHeight: BAR,
    paddingHorizontal: 4,
  },
  name: { flex: 1, minWidth: 0, paddingLeft: 4, paddingRight: 8 },
  alone: { paddingLeft: 12 },
  act: {
    minHeight: TAP,
    minWidth: TAP,
    alignItems: 'center',
    justifyContent: 'center',
    paddingHorizontal: 16,
    marginHorizontal: 4,
    borderRadius: RADIUS.full,
  },
  filled: { minHeight: 40, paddingHorizontal: 20 },
  field: {
    flex: 1,
    minWidth: 0,
    minHeight: TAP,
    padding: 0,
    paddingLeft: 4,
    fontFamily: FONT[500],
    fontSize: 16,
  },
  pill: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 12,
    minHeight: 56,
    paddingLeft: 16,
    paddingRight: 4,
    borderRadius: RADIUS.full,
  },
  inPill: { paddingLeft: 0 },
});
