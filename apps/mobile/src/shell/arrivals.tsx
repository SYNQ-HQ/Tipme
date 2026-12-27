import { usePathname, useRouter } from 'expo-router';
import {
  createContext,
  useCallback,
  useContext,
  useEffect,
  useRef,
  useState,
  type ReactNode,
} from 'react';
import { AppState, View } from 'react-native';
import type { MyTipRow, NotificationPrefsView } from '@tipme/contracts';
import { useRecipient } from '@/components/account/recipient-context';
import { momentsOnNow } from '@/components/dashboard-poster/device-prefs';
import { useAmountsHidden } from '@/components/dashboard-poster/hidden-amount';
import { usePanel } from '@/components/dashboard/use-panel';
import { formatNaira } from '@/lib/demo-amount';
import { popupPrefsFrom } from '@/lib/popup-prefs';
import { bankMissing } from '@/lib/redesign-home';
import { apiFetch } from '@/lib/session-client';
import {
  ARRIVALS_LIMIT,
  lineWords,
  momentWords,
  newTips,
  parseSeen,
  placeFor,
  SEEN_KEY,
  seenFrom,
} from '@/lib/tip-arrival';
import { say, sheetIsOpen } from '~/ui/toast';
import { TipLine, TipMoment } from './tip-moment';

interface Arrival {
  tips: MyTipRow[];
  away: boolean;
  more: boolean;
  first: boolean;
  detailsHidden: boolean;
}
type Shown = { kind: 'moment' | 'line'; arrival: Arrival };
interface HomeHooks {
  /** Opens the bank form over Home. */
  addBank: () => void;
  /** The moment closed: these kobo were in it. */
  landed: (minor: bigint) => void;
}
const HomeHooksContext = createContext<{ current: HomeHooks | null }>({
  current: null,
});

/** Home, while it is on screen, takes the moment's next steps itself. */
export function useMomentOnHome(hooks: HomeHooks) {
  const slotRef = useContext(HomeHooksContext);
  useEffect(() => {
    slotRef.current = hooks;
    return () => {
      slotRef.current = null;
    };
  });
}

const LOOK_MS = 500;
const LIVE = ['tips.changed'] as const;

/**
 * Tells the person about a new tip, once: the full moment on a resting Home, one line anywhere else
 * (lib/tip-arrival.ts holds the rules; the website's tip-arrivals.tsx, on a phone). Over a sheet it is the
 * sheet's own short message, and the line comes once the sheet is gone.
 */
export function Arrivals({ children }: { children: ReactNode }) {
  const { profile, collect } = useRecipient();
  const { handle } = profile;
  const pathname = usePathname();
  const router = useRouter();
  const amountsHidden = useAmountsHidden();
  const { data } = usePanel<{ items: MyTipRow[]; nextCursor: string | null }>(
    `/v1/me/tips?status=paid&limit=${ARRIVALS_LIMIT}`,
    { live: LIVE },
  );
  const [shown, setShown] = useState<Shown | null>(null);
  const home = useRef<HomeHooks | null>(null);
  const waiting = useRef<Arrival | null>(null);
  const again = useRef<Arrival | null>(null);
  const touchedAt = useRef<number | null>(null);
  const now = useRef({ pathname, shown, amountsHidden });
  useEffect(() => {
    now.current = { pathname, shown, amountsHidden };
  });

  const tell = useCallback(() => {
    const arrival = waiting.current ?? again.current;
    if (!arrival) return;
    const sheet = sheetIsOpen();
    if (!waiting.current && sheet) return;
    const place = placeFor({
      visible: AppState.currentState === 'active',
      playing: now.current.shown?.kind === 'moment',
      sheetOpen: sheet,
      onHome: now.current.pathname === '/dashboard',
      restedMs:
        touchedAt.current === null
          ? Infinity
          : performance.now() - touchedAt.current,
      momentsOn: momentsOnNow() && waiting.current !== null,
    });
    if (place === 'hold') return;
    waiting.current = null;
    again.current = place === 'line-waiting' ? arrival : null;
    if (place === 'line-waiting') {
      const words = lineWords(arrival.tips, arrival);
      const amount =
        words.minor === null || now.current.amountsHidden
          ? ''
          : ` ${formatNaira(words.minor)}`;
      say(`${words.who ? `${words.who} ` : ''}${words.rest}${amount}`);
      return;
    }
    setShown({ kind: place, arrival });
  }, []);
  useEffect(() => {
    const timer = setInterval(tell, LOOK_MS);
    return () => clearInterval(timer);
  }, [tell]);

  const opened = useRef(false);
  useEffect(() => {
    if (!data) return;
    const { items, nextCursor } = data;
    const seen = parseSeen(localStorage.getItem(SEEN_KEY), handle);
    const fresh = newTips(seen, items);
    const atOpen = !opened.current;
    opened.current = true;
    if (atOpen && now.current.pathname.startsWith('/dashboard/tips'))
      fresh.length = 0;
    localStorage.setItem(
      SEEN_KEY,
      JSON.stringify(seenFrom(handle, items, nextCursor !== null)),
    );
    if (fresh.length === 0) return;
    const away = atOpen || AppState.currentState !== 'active';
    void apiFetch<NotificationPrefsView>(
      '/v1/me/notification-preferences',
    ).then((prefs) => {
      const visible = now.current.shown;
      const before =
        waiting.current ??
        again.current ??
        (visible?.kind === 'line' ? visible.arrival : null);
      const known = new Set(fresh.map((tip) => tip.tipId));
      waiting.current = {
        tips: [
          ...fresh,
          ...(before?.tips.filter((tip) => !known.has(tip.tipId)) ?? []),
        ],
        away: before ? before.away && away : away,
        more:
          (nextCursor !== null && fresh.length === items.length) ||
          (before?.more ?? false),
        first: items.length === 1 && nextCursor === null,
        detailsHidden: popupPrefsFrom(prefs).hideTipDetailsInPopups,
      };
      tell();
    });
  }, [data, handle, tell]);

  const wordsOf = (arrival: Arrival) =>
    momentWords(arrival.tips, { ...arrival, amountsHidden });
  const end = (arrival: Arrival) => {
    setShown(null);
    const { minor } = wordsOf(arrival);
    if (minor !== null) home.current?.landed(minor);
  };
  return (
    <HomeHooksContext value={home}>
      <View
        style={{ flex: 1 }}
        // Heard, never taken: how long Home has been left alone.
        onStartShouldSetResponderCapture={() => {
          touchedAt.current = performance.now();
          return false;
        }}
      >
        {children}
      </View>
      {shown?.kind === 'line' && (
        <TipLine
          words={lineWords(shown.arrival.tips, shown.arrival)}
          onSee={() => setShown({ kind: 'moment', arrival: shown.arrival })}
          onGone={(closed) => {
            if (closed) again.current = null;
            setShown(null);
          }}
        />
      )}
      {shown?.kind === 'moment' && (
        <TipMoment
          words={wordsOf(shown.arrival)}
          addBank={
            shown.arrival.first && collect && bankMissing(collect)
              ? () => {
                  end(shown.arrival);
                  if (home.current) home.current.addBank();
                  else router.push('/dashboard/withdraw' as never);
                }
              : null
          }
          onDone={() => end(shown.arrival)}
        />
      )}
    </HomeHooksContext>
  );
}
