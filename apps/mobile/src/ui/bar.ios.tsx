import { Stack, useNavigation } from 'expo-router';
import { useIsFocused, useNavigationState } from 'expo-router/react-navigation';
import {
  createContext,
  useContext,
  useEffect,
  useEffectEvent,
  useRef,
  type ReactNode,
} from 'react';
import { useNoBack, useTwo } from '~/pad/beside';
import { GLASS } from '~/shell/bars';
import { symbol, type IconName } from './icon';
import { barMenuItem, type BarItem, type BarMenu } from './menu';
import { BRAND, useTheme } from './theme';

export interface SearchField {
  placeholder: string;
  onChange: (words: string) => void;
  /** Android: the bar itself is the field. */
  whole?: boolean;
}

/** One button at the right of the bar. `main`: the tick that keeps what was changed, purple once it can. */
/** What fetches a file. */
export const DOWNLOAD: IconName = 'box';

export interface BarAct {
  label: string;
  icon?: IconName;
  onPress: () => void;
  disabled?: boolean;
  main?: boolean;
  /** Said in words, not drawn. */
  words?: boolean;
}
/** How a button of the bar stands out: the one that finishes, once it can. */
export const mainLook = (act: BarAct, tint: string) =>
  act.main && !act.disabled
    ? {
        variant: GLASS ? ('prominent' as const) : ('done' as const),
        tintColor: GLASS ? BRAND.purple : tint,
      }
    : {};
const actItem = (act: BarAct, tint: string): BarItem => ({
  type: 'button',
  label: act.label,
  accessibilityLabel: act.label,
  icon: act.words
    ? undefined
    : { type: 'sfSymbol', name: symbol(act.icon ?? 'check') },
  disabled: act.disabled,
  onPress: act.onPress,
  ...mainLook(act, tint),
});

/**
 * Inside a sheet made of pages (shell/bars.ios.tsx), whose first page has a cross. It is told how the page in
 * sight is left, for the Escape key; none while the page has to stay.
 */
export const Rises = createContext<
  ((leave: (() => void) | null) => void) | null
>(null);
/**
 * Inside a flow (shell/flow.ios.tsx): its steps have their bars from it. A step's name is on the page, where a
 * long one can take two lines, and is said small in the bar once it has scrolled away.
 */
export const InFlow = createContext<{
  title?: string;
  away: (gone: boolean) => void;
  /** This step is the one in sight. */
  open: boolean;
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

/**
 * What the phone's own bar says on this page: its name, large until the page scrolls unless `small`, and what
 * there is to do at the right. The first page of a sheet gets a cross at the left.
 */
export function Bar({
  title = '',
  small = false,
  end,
  menu,
  act,
  search,
  held = false,
}: {
  title?: string;
  small?: boolean;
  end?: ReactNode;
  /** A menu at the right, after `act` if there is both. */
  menu?: BarMenu | null;
  act?: BarAct | null;
  /** A field to search with, where this phone keeps it. */
  search?: SearchField;
  /** Something is on its way that this page must stay for: no cross, and no pulling down. */
  held?: boolean;
}) {
  const t = useTheme();
  const rises = useContext(Rises);
  const navigation = useNavigation();
  const noBack = useNoBack();
  const beside = useTwo() !== null;
  const first = useNavigationState((state) => state.index === 0);
  const inSight = useIsFocused();
  const leave = useEffectEvent(() =>
    first ? navigation.getParent()?.goBack() : navigation.goBack(),
  );
  useEffect(() => {
    if (!rises || !inSight) return;
    rises(held ? null : () => leave());
    return () => rises(null);
  }, [rises, inSight, held]);
  return (
    <Stack.Screen
      options={{
        title,
        headerTitle: title,
        headerLargeTitleEnabled: Boolean(title) && !small,
        headerRight: end ? () => end : undefined,
        unstable_headerRightItems:
          menu || act
            ? () => [
                ...(act ? [actItem(act, t.link)] : []),
                ...(menu ? [barMenuItem(menu, t.link)] : []),
              ]
            : undefined,
        headerSearchBarOptions: search && {
          placeholder: search.placeholder,
          autoCapitalize: 'none',
          hideWhenScrolling: false,
          // In a list on an iPad, or beside one: under its name, not in the corner.
          ...(beside ? { placement: 'stacked' as const } : {}),
          onChangeText: ({ nativeEvent }) => search.onChange(nativeEvent.text),
          onCancelButtonPress: () => search.onChange(''),
        },
        gestureEnabled: !held && !noBack,
        headerBackVisible: !held && !noBack,
        unstable_headerLeftItems:
          rises && first && !held
            ? () => [
                {
                  type: 'button',
                  label: 'Close',
                  accessibilityLabel: 'Close',
                  icon: { type: 'sfSymbol', name: 'xmark' },
                  onPress: () => navigation.getParent()?.goBack(),
                },
              ]
            : undefined,
      }}
    />
  );
}

/** Said before its page is drawn: given later, the phone would draw the name small. */
export const BarSoon = Bar;
