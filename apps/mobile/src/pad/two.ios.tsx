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
  /** Its page's name in the tab. */
  page: string;
  /** The page of one of its rows, when it can be opened without the list under it. */
  row?: string;
  /** The tab it is in, for one whose rows have their address elsewhere: `rows`. */
  tab?: string;
  rows?: string;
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
  const rows = lasting?.rows ?? lasting?.list ?? '';
  if (
    lasting &&
    here &&
    last !== path &&
    (lasting.part || inside(rows, path) || path === lasting.list)
  )
    setLast(path);
  const beside =
    room !== 'phone' &&
    lasting !== null &&
    (!lasting.part || inside(lasting.list, last));
  const open = lasting ? after(rows, last) : null;
  const [said, setSaid] = useState<{ first: string | null; alone: boolean }>({
    first: null,
    alone: true,
  });
  const tell = useCallback(
    (first: string | null, alone: boolean) => setSaid({ first, alone }),
    [],
  );
  const list = lasting?.list;
  const page = lasting?.page;
  const row = lasting?.row;
  const two = useMemo(
    () =>
      beside && list && page
        ? { list, page, row, open, first: said.first, tell }
        : null,
    [beside, list, page, row, open, said.first, tell],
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
                <Pane options={options}>{lasting.draw()}</Pane>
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
const inside = (list: string, path: string) =>
  path === list || path.startsWith(`${list}/`);
const after = (list: string, path: string) =>
  path.startsWith(`${list}/`)
    ? decodeURIComponent(path.slice(list.length + 1).split('/')[0]!)
    : null;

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
