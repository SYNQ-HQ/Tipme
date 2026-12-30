import { createContext, useContext } from 'react';
import { useInList } from './beside';

/** How wide the page is, where a page isn't as wide as its window: null on an iPhone and on a sheet. */
export const WidthContext = createContext<number | null>(null);
export const usePageWidth = (): number | null => useContext(WidthContext);

/** What people read is never wider than this: one column, beside a list, two columns. */
export const MOST = { one: 680, beside: 620, two: 1000 } as const;
/** The room at each side of what is on a page: it stands in the middle of a wide one. */
export const gutterFor = (width: number, most: number): number =>
  Math.max(24, (width - most) / 2);
export function useGutter(most: number = MOST.one): number {
  const width = usePageWidth();
  const inList = useInList();
  if (width === null) return 16;
  return inList && width <= 352 ? 16 : gutterFor(width, most);
}
/** On an iPad a page's name stands over what is on it, in the same column, and goes small into the bar. */
export const useNameOnPage = (): boolean => usePageWidth() !== null;
