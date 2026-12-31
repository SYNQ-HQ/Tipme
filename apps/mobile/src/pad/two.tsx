import { usePathname, useSegments } from 'expo-router';
import type { NativeStackNavigationOptions } from 'expo-router/native-stack';
import {
  useCallback,
  useMemo,
  useState,
  type ComponentProps,
  type ReactNode,
} from 'react';
import { StyleSheet, View } from 'react-native';
import { ListContext, TwoContext, useTwo } from './beside';
import { Detail, List, Pane, useListWidth } from './pane';
import { isPad } from './room';
import { usePageWidth, WidthContext } from './width';

/** A list that keeps its place beside its pages where there is room. */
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
 * Where there is room, a list at the left and at the right whatever is open in it (the board, batches 27 to 29
 * and 39 to 41). The pages are the tab's own all the while: in a narrow window the list is the first of them again.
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
  const list = useListWidth();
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
    list !== null &&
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
  return (
    <TwoContext value={two}>
      <View style={styles.sides}>
        {beside && (
          <List width={alone ? null : list}>
            <ListContext value>
              <WidthContext value={alone ? width : list}>
                <Pane key={lasting.list} options={options}>
                  {lasting.draw()}
                </Pane>
              </WidthContext>
            </ListContext>
          </List>
        )}
        <Detail width={width} list={beside ? list : null} hidden={alone}>
          {children}
        </Detail>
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
});
