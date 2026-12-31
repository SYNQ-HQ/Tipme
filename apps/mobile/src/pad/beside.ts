import { useRoute, useRouter } from 'expo-router';
import { useNavigationState } from 'expo-router/react-navigation';
import {
  createContext,
  useContext,
  useEffect,
  useEffectEvent,
  useMemo,
} from 'react';
import type { Goes } from '~/native/go';
import { Leaves } from '~/ui/leaves';
import { isPlacePage } from './places';
import { useAllPlaces, usePad } from './room';

// What a list on an iPad and the pages beside it say to each other (pad/two.tsx draws them). Outside the
// two there is nothing to say, and everything here is as on an iPhone.

export interface TwoSides {
  /** The list’s own address, the names of its pages, and of its rows’ that need no list under them. `part`: the tab has pages before it. */
  lasting: {
    list: string;
    pages: readonly string[];
    opened?: readonly string[];
    inner?: readonly string[];
    part?: boolean;
  };
  /** What is open at the right: the end of its address. Nothing chosen: the first of the list. */
  open: string | null;
  first: string | null;
  /** The list says what comes first in it, and whether it has anything to stand beside. */
  tell: (first: string | null, alone: boolean) => void;
}
/** On both sides. */
export const TwoContext = createContext<TwoSides | null>(null);
/** Only inside the list. */
export const ListContext = createContext(false);

export const useTwo = (): TwoSides | null => useContext(TwoContext);
export const useInList = (): boolean => useContext(ListContext);

/** For a list: which of its rows is open beside it. Null on an iPhone, and wherever it stands alone. */
export function useOpenRow(
  first: string | null,
  alone: boolean,
): string | null {
  const two = useTwo();
  const inList = useInList();
  // A search over the list says nothing for it.
  const over = useContext(Leaves) !== null;
  const tell = inList && !over ? two?.tell : undefined;
  useEffect(() => tell?.(first, alone), [tell, first, alone]);
  return inList && two ? (two.open ?? two.first) : null;
}

/**
 * Where links go. From a list beside its pages, what is opened takes the place of what was: the way back is
 * to the list, never through every row that was looked at.
 */
export function useGoes(): Goes {
  const router = useRouter();
  const two = useTwo();
  const inList = useInList();
  const cut = inList && two?.open ? two.lasting.list : null;
  return useMemo(
    () =>
      cut
        ? {
            push: (href, how) => {
              router.dismissTo(cut as never);
              router.push(href, how);
            },
            replace: (href, how) => router.replace(href, how),
          }
        : router,
    [router, cut],
  );
}

/** A page with its way back in sight already: a place of the sidebar, or one opened from the list beside it. */
export function useNoBack(): boolean {
  const pad = usePad();
  const all = useAllPlaces();
  const two = useTwo();
  const inList = useInList();
  const { key } = useRoute();
  const names = useNavigationState(({ routes }) => {
    const at = routes.findIndex((one) => one.key === key);
    return [routes[at - 1]?.name, routes[at]?.name] as const;
  });
  if (!pad || inList) return false;
  const [before = '', own = ''] = names;
  if (all && isPlacePage(own)) return true;
  if (!two) return false;
  const { pages, opened = [], inner = [] } = two.lasting;
  // One webhook has the address of all of them: over its own list it is a page further in.
  if (inner.includes(own) || own === before) return false;
  return pages.includes(before) || pages.includes(own) || opened.includes(own);
}

/** The lists in sight that read again when a page beside them changes one of their rows. */
const lists = new Map<string, Set<() => void>>();
/** For a page: what it changed is in the list at this address too. */
export const changed = (list: string): void =>
  lists.get(list)?.forEach((read) => read());
/** For a list: reads it again then. Where it stands alone it does so by itself, when it is come back to. */
export const useChanged = (list: string, read: () => void): void =>
  useHears(list, read, useInList());
/** The same, for anything else beside the page that changed something. */
export function useHears(list: string, read: () => void, on = true): void {
  const again = useEffectEvent(read);
  useEffect(() => {
    if (!on) return;
    const own = () => again();
    const all = lists.get(list) ?? new Set();
    lists.set(list, all.add(own));
    return () => void all.delete(own);
  }, [on, list]);
}
