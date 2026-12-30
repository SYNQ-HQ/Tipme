import {
  createContext,
  use,
  useCallback,
  useEffect,
  useRef,
  useState,
} from 'react';
import { useFocusEffect } from 'expo-router';

type Read = () => unknown;
/** What pulling a page down reads again: whatever its cards put in with `usePull`. */
export const PullsHere = createContext<Set<Read> | null>(null);

export function usePulls() {
  const [all] = useState(() => new Set<Read>());
  const [reads] = useState(() => [
    { reload: () => Promise.all([...all].map((read) => read())) },
  ]);
  return { all, reads };
}

function useLatest(read: Read) {
  const latest = useRef(read);
  useEffect(() => {
    latest.current = read;
  });
  return latest;
}
export function usePull(read: Read): void {
  const all = use(PullsHere);
  const latest = useLatest(read);
  useEffect(() => {
    if (!all) return;
    const one = () => latest.current();
    all.add(one);
    return () => void all.delete(one);
  }, [all, latest]);
}

/** Runs when a screen is seen again: something may have changed on one that was over it. */
export function useSeenAgain(read: Read): void {
  const latest = useLatest(read);
  const seen = useRef(false);
  useFocusEffect(
    useCallback(() => {
      if (seen.current) void latest.current();
      seen.current = true;
    }, [latest]),
  );
}

/** One read, made as the screen opens and again when asked; null until it is answered. */
export function useRead<T>(run: () => Promise<T>) {
  const [answer, setAnswer] = useState<T | null>(null);
  const [first] = useState(() => run);
  const read = useCallback(() => first().then(setAnswer), [first]);
  useEffect(() => {
    void read();
  }, [read]);
  return { answer, read };
}
