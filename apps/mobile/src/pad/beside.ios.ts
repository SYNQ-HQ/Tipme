import { useRoute, useRouter } from 'expo-router';
import { useNavigationState } from 'expo-router/react-navigation';
import { createContext, useContext, useEffect, useMemo } from 'react';
import type { Goes } from '~/native/go';
import { isPlacePage } from './places';
import { usePad } from './room';

// What a list on an iPad and the pages beside it say to each other (pad/two.ios.tsx draws them). Outside the
// two there is nothing to say, and everything here is as on an iPhone.

export interface TwoSides {
  /** The list's own address: its tab, or a place in it, begins there. */
  list: string;
  /** Its page's name in the tab. */
  page: string;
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
  const tell = inList ? two?.tell : undefined;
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
  const cut = inList && two?.open ? two.list : null;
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
  const two = useTwo();
  const inList = useInList();
  const { key } = useRoute();
  const names = useNavigationState(({ routes }) => {
    const at = routes.findIndex((one) => one.key === key);
    return [routes[at - 1]?.name, routes[at]?.name] as const;
  });
  if (!pad || inList) return false;
  const [before, own] = names;
  return isPlacePage(own) || (two !== null && before === two.page);
}
