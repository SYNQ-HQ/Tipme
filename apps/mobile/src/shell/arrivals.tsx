import {
  createContext,
  useContext,
  useEffect,
  useRef,
  useState,
  type ReactNode,
} from 'react';
import { AccessibilityInfo, AppState } from 'react-native';
import type { MyTipRow } from '@tipme/contracts';
import { useIsFocused } from 'expo-router';
import { useRecipient } from '@/components/account/recipient-context';
import { momentsOnNow } from '@/components/dashboard-poster/device-prefs';
import { useAmountsHidden } from '@/components/dashboard-poster/hidden-amount';
import { usePanel } from '@/components/dashboard/use-panel';
import { formatNaira } from '@/lib/demo-amount';
import {
  ARRIVALS_LIMIT,
  newTips,
  parseSeen,
  SEEN_KEY,
  seenFrom,
} from '@/lib/tip-arrival';
import { buzz } from '~/ui/press';

/** The newest tip this phone had not shown before. `away`: it came while the app was closed. */
export interface Arrived {
  tip: MyTipRow;
  away: boolean;
}
const ArrivedContext = createContext<{
  arrived: Arrived | null;
  forget: () => void;
}>({ arrived: null, forget: () => undefined });

/** "Just now" is only true for so long. */
const FRESH_MS = 60_000;
const LIVE = ['tips.changed'] as const;

/**
 * Knows when a tip is new to this person. Home shows it where it belongs, in the note's own card and the balance
 * (home/note-card.tsx), on Android after its moment (home/moment.tsx). No other page mentions it.
 */
export function Arrivals({ children }: { children: ReactNode }) {
  const { handle } = useRecipient().profile;
  const hidden = useAmountsHidden();
  const { data } = usePanel<{ items: MyTipRow[]; nextCursor: string | null }>(
    `/v1/me/tips?status=paid&limit=${ARRIVALS_LIMIT}`,
    { live: LIVE },
  );
  const [arrived, setArrived] = useState<Arrived | null>(null);
  const hiddenNow = useRef(hidden);
  useEffect(() => {
    hiddenNow.current = hidden;
  });
  const opened = useRef(false);
  useEffect(() => {
    if (!data) return;
    const seen = parseSeen(localStorage.getItem(SEEN_KEY), handle);
    const [tip] = newTips(seen, data.items);
    const away = !opened.current || AppState.currentState === 'background';
    opened.current = true;
    localStorage.setItem(
      SEEN_KEY,
      JSON.stringify(seenFrom(handle, data.items, data.nextCursor !== null)),
    );
    if (!tip || !momentsOnNow()) return;
    setArrived({ tip, away });
    if (!away)
      AccessibilityInfo.announceForAccessibility(
        `${tip.supporterLabel ?? 'Someone'} tipped you${hiddenNow.current ? '' : `. You keep ${formatNaira(tip.netMinor)}`}`,
      );
  }, [data, handle]);
  useEffect(() => {
    if (!arrived || arrived.away) return;
    const timer = setTimeout(() => setArrived(null), FRESH_MS);
    return () => clearTimeout(timer);
  }, [arrived]);
  const [value] = useState(() => ({ forget: () => setArrived(null) }));
  return (
    <ArrivedContext value={{ ...value, arrived }}>{children}</ArrivedContext>
  );
}

/** The tip that just came, for what only shows it. */
export const useNewest = (): Arrived | null =>
  useContext(ArrivedContext).arrived;

/** For Home: the tip that just came. Looked at and left, it is a tip like the others. */
export function useArrived(): Arrived | null {
  const { arrived, forget } = useContext(ArrivedContext);
  const focused = useIsFocused();
  const showed = useRef<string | null>(null);
  const id = arrived?.tip.tipId ?? null;
  useEffect(() => {
    if (focused && id && id !== showed.current) {
      showed.current = id;
      buzz.done();
    } else if (!focused && id && id === showed.current) forget();
  }, [focused, id, forget]);
  return arrived;
}
