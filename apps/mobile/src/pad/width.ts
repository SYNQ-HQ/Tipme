import { createContext, useContext, useEffect } from 'react';
import { Platform } from 'react-native';
import type { HeartMood } from '@/components/dashboard-redesign/heart';
import { useInList } from './beside';

/** How wide the page is, where a page isn't as wide as its window: null on an iPhone and on a sheet. */
export const WidthContext = createContext<number | null>(null);
export const usePageWidth = (): number | null => useContext(WidthContext);

/** Whether this is a question beside the purple (pad/purple-side.tsx). */
export const QuestionContext = createContext(false);
export const useQuestion = (): boolean => useContext(QuestionContext);

/** The face of the heart on the purple; none where a page says something no face belongs to. */
export type SideFace = HeartMood | 'none';
export const SideFaceContext = createContext<((face: SideFace) => void) | null>(
  null,
);
/** Whether there is a heart on the purple beside this page. */
export const useHeartBeside = (): boolean =>
  useContext(SideFaceContext) !== null;
/** While this page is here the heart beside it wears its face: there is never a second one. */
export function useSideFace(face: SideFace): void {
  const wear = useContext(SideFaceContext);
  useEffect(() => {
    if (!wear) return;
    wear(face);
    return () => wear('glad');
  }, [wear, face]);
}

/** What people read is never wider than this: one column, beside a list, two columns, a question. */
export const MOST =
  Platform.OS === 'android'
    ? { one: 640, beside: 640, two: 1040, question: 440 }
    : { one: 680, beside: 620, two: 1000, question: 460 };
/** The room at each side of what is on a page: it stands in the middle of a wide one. */
export const gutterFor = (width: number, most: number): number =>
  Math.max(24, (width - most) / 2);
export function useGutter(most: number = MOST.one): number {
  const width = usePageWidth();
  const inList = useInList();
  if (width === null) return 16;
  return inList && width <= 380 ? 16 : gutterFor(width, most);
}
/** On an iPad a page's name stands over what is on it, in the same column, and goes small into the bar. */
export const useNameOnPage = (): boolean => usePageWidth() !== null;
