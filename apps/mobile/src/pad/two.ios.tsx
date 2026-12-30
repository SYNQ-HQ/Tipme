import { useNavigation, usePathname, useRoute, useSegments } from 'expo-router';
import {
  NativeStackView,
  type NativeStackNavigationOptions,
} from 'expo-router/native-stack';
import {
  useCallback,
  useMemo,
  useState,
  type ComponentProps,
  type ReactNode,
} from 'react';
import { StyleSheet, View } from 'react-native';
import { useTheme } from '~/ui/theme';
import { ListContext, TwoContext, useTwo } from './beside';
import { isPad, useRoom } from './room';
import { usePageWidth, WidthContext } from './width';

const LIST = { wide: 352, upright: 320, phone: 0 } as const;

/** A list that keeps its place on an iPad. */
export interface Lasting {
  /** Its address: what is after it in a page's address is the row that is open. */
  list: string;
  /** The names of its own pages in the stack: one, or more when it has other addresses. */
  pages: readonly string[];
  /** The pages of its rows, when those can be opened without the list under them. */
  opened?: readonly string[];
  /** The pages a row's own page leads to: with a way back to it, also when the list opened it by itself. */
  inner?: readonly string[];
  /** The tab it is in, for one whose rows have their address elsewhere: `rows`. */
  tab?: string;
  rows?: string;
  /** For rows with addresses of their own: which one an address is in; null for the list, undefined for neither. */
  rowOf?: (path: string) => string | null | undefined;
  /** The tab has other pages too: the list is there only while one of its own is open. */
  part?: boolean;
  draw: () => ReactNode;
}

/**
 * On an iPad, a list at the left and at the right whatever is open in it (the board, batches 27 to 29). The pages
 * are the tab's own all the while: in a narrow window the list is the first of them again.
 */
export function Two({
  lasting,
  options,
  children,
}: {
  lasting: Lasting | null;
  /** How the bars of this tab are drawn. */
  options: NativeStackNavigationOptions;
  children: ReactNode;
}) {
  // An iPhone has the pages and nothing around them.
  if (!isPad()) return children;
  return (
    <Sides lasting={lasting} options={options}>
      {children}
    </Sides>
  );
}

function Sides({ lasting, options, children }: ComponentProps<typeof Two>) {
  const t = useTheme();
  const room = useRoom();
  const path = usePathname();
  // While another tab, or a sheet, has the address, the row that is open stays the one that was.
  const [last, setLast] = useState(path);
  const segments = useSegments() as string[];
  const here = !lasting?.tab || segments.includes(lasting.tab);
  if (
    lasting &&
    here &&
    last !== path &&
    (lasting.part || rowIn(lasting, path) !== undefined)
  )
    setLast(path);
  const beside =
    room !== 'phone' &&
    lasting !== null &&
    (!lasting.part || rowIn(lasting, last) !== undefined);
  const open = lasting ? (rowIn(lasting, last) ?? null) : null;
  const [said, setSaid] = useState(NOTHING_SAID);
  // What one list said of itself is nothing to the next one in the same tab.
  const [saying, setSaying] = useState(lasting?.list);
  if (saying !== lasting?.list) {
    setSaying(lasting?.list);
    setSaid(NOTHING_SAID);
  }
  const tell = useCallback(
    (first: string | null, alone: boolean) => setSaid({ first, alone }),
    [],
  );
  const two = useMemo(
    () =>
      beside && lasting ? { lasting, open, first: said.first, tell } : null,
    [beside, lasting, open, said.first, tell],
  );
  const alone = beside && said.alone && !open;
  const width = usePageWidth();
  const least = LIST[room];
  return (
    <TwoContext value={two}>
      <View style={styles.sides}>
        {beside && (
          <View
            testID="list-pane"
            style={
              alone
                ? styles.fill
                : [styles.list, { width: least, borderRightColor: t.cardLine }]
            }
          >
            <ListContext value>
              <WidthContext value={alone ? width : least}>
                <Pane key={lasting.list} options={options}>
                  {lasting.draw()}
                </Pane>
              </WidthContext>
            </ListContext>
          </View>
        )}
        <WidthContext value={beside && width !== null ? width - least : width}>
          <View style={alone ? styles.none : styles.fill}>{children}</View>
        </WidthContext>
      </View>
    </TwoContext>
  );
}
const NOTHING_SAID: { first: string | null; alone: boolean } = {
  first: null,
  alone: true,
};

/** For a tab with more than one such list: the one the open page is in, or the last that was open. */
export function useListOf(lists: readonly Lasting[], tab: string): Lasting {
  const path = usePathname();
  const here = (useSegments() as string[]).includes(tab);
  const of = here && lists.find((one) => rowIn(one, path) !== undefined);
  const [open, setOpen] = useState(of || lists[0]!);
  if (of && of !== open) setOpen(of);
  return open;
}

const inside = (list: string, path: string) =>
  path === list || path.startsWith(`${list}/`);
/** The row an address is in; null when it is the list's own, undefined when it is somewhere else. */
function rowIn(
  { list, rows = list, rowOf }: Lasting,
  path: string,
): string | null | undefined {
  if (rowOf) return rowOf(path);
  if (path === list || path === rows) return null;
  return inside(rows, path)
    ? decodeURIComponent(path.slice(rows.length + 1).split('/')[0]!)
    : undefined;
}

const never = () => false;
const nothing = () => undefined;

/** The list's own bar, drawn by the phone as every other: what it draws there is said the same way (ui/bar). */
function Pane({
  options,
  children,
}: {
  options: NativeStackNavigationOptions;
  children: ReactNode;
}) {
  const around = useNavigation();
  // The tab's own route: the list is in sight whenever its tab is.
  const route = useRoute();
  const [own, setOwn] = useState<NativeStackNavigationOptions>({});
  const navigation = useMemo(
    () => ({
      ...around,
      setOptions: (next: NativeStackNavigationOptions) =>
        setOwn((now) => ({ ...now, ...next })),
    }),
    [around],
  );
  return (
    <NativeStackView
      state={{ index: 0, routes: [route] }}
      descriptors={
        {
          [route.key]: {
            route,
            navigation,
            options: { ...options, ...own },
            render: () => children,
          },
        } as never
      }
      emit={nothing as never}
      pop={nothing}
      isPreloaded={never}
      isRemovalPrevented={never}
    />
  );
}

/** The list's own page on an iPad: the first of its rows, open, or `none` while there is nothing to open. */
export function FirstOf({
  list,
  draw,
  none = null,
}: {
  /** The list itself, where nothing stands beside it. */
  list: ReactNode;
  draw: (first: string) => ReactNode;
  none?: ReactNode;
}) {
  const two = useTwo();
  if (!two) return list;
  return two.first === null ? none : draw(two.first);
}

const styles = StyleSheet.create({
  sides: { flex: 1, flexDirection: 'row' },
  fill: { flex: 1 },
  none: { display: 'none' },
  list: { borderRightWidth: StyleSheet.hairlineWidth },
});
