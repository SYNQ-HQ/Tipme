import {
  createContext,
  useContext,
  useEffect,
  useRef,
  useState,
  type ReactNode,
} from 'react';
import { AccessibilityInfo, AppState } from 'react-native';
import type { MyTipRow, NotificationPrefsView } from '@tipme/contracts';
import { useIsFocused } from 'expo-router';
import { useRecipient } from '@/components/account/recipient-context';
import { momentsOnNow } from '@/components/dashboard-poster/device-prefs';
import { useAmountsHidden } from '@/components/dashboard-poster/hidden-amount';
import { usePanel } from '@/components/dashboard/use-panel';
import { formatNaira } from '@/lib/demo-amount';
import { popupPrefsFrom } from '@/lib/popup-prefs';
import { apiFetch } from '@/lib/session-client';
import {
  ARRIVALS_LIMIT,
  lineWords,
  newTips,
  parseSeen,
  SEEN_KEY,
  seenFrom,
} from '@/lib/tip-arrival';
import { buzz } from '~/ui/press';

/** The tips this phone had not shown before. */
export interface Arrived {
  /** The newest of them. */
  tip: MyTipRow;
  tips: readonly MyTipRow[];
  /** There are more than were read. */
  more: boolean;
  /** They came while the app was closed. */
  away: boolean;
  /** "Hide the name, note and amount": that one came is all that is said. */
  detailsHidden: boolean;
}

/** "Halima tipped you", "3 people tipped you"; with their details hidden, "You got a new tip". */
export function whoTipped(
  arrived: Pick<Arrived, 'tips' | 'more' | 'detailsHidden'>,
): string {
  const { who, rest } = lineWords(arrived.tips, arrived);
  return who ? `${who} ${rest}` : rest;
}

const readPrefs = () =>
  apiFetch<NotificationPrefsView>('/v1/me/notification-preferences');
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
  // Asked for at once when the app opens, so what came meanwhile isn't kept waiting for it.
  const [atOpen] = useState(readPrefs);
  useEffect(() => {
    if (!data) return;
    const seen = parseSeen(localStorage.getItem(SEEN_KEY), handle);
    const tips = newTips(seen, data.items);
    const [tip] = tips;
    const first = !opened.current;
    const away = first || AppState.currentState === 'background';
    opened.current = true;
    localStorage.setItem(
      SEEN_KEY,
      JSON.stringify(seenFrom(handle, data.items, data.nextCursor !== null)),
    );
    if (!tip || !momentsOnNow()) return;
    const more = data.nextCursor !== null && tips.length === data.items.length;
    void (first ? atOpen : readPrefs()).then((prefs) => {
      // Not read is hidden: a phone on a counter never names someone because a read failed.
      const detailsHidden = popupPrefsFrom(prefs).hideTipDetailsInPopups;
      const news = { tip, tips, more, away, detailsHidden };
      setArrived(news);
      if (away) return;
      const { minor } = lineWords(tips, news);
      AccessibilityInfo.announceForAccessibility(
        `${whoTipped(news)}${hiddenNow.current || minor === null ? '' : `. You keep ${formatNaira(minor)}`}`,
      );
    });
  }, [data, handle, atOpen]);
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
