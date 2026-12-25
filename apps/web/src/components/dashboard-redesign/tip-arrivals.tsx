'use client';
import { usePathname, useRouter } from 'next/navigation';
import {
  createContext,
  useCallback,
  useContext,
  useEffect,
  useRef,
  useState,
  type ReactNode,
} from 'react';
import { createPortal } from 'react-dom';
import type { MyTipRow, NotificationPrefsView } from '@tipme/contracts';
import { useRecipient } from '@/components/account/recipient-context';
import { usePanel } from '@/components/dashboard/use-panel';
import { momentsOnNow } from '@/components/dashboard-poster/device-prefs';
import { useAmountsHidden } from '@/components/dashboard-poster/hidden-amount';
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
import { TipLine, TipMoment } from './tip-moment';

interface Arrival {
  tips: MyTipRow[];
  /** They came before this page was opened, or while its tab was in the background. */
  away: boolean;
  /** More came than one read lists. */
  more: boolean;
  /** The only tip this page has ever had. */
  first: boolean;
  detailsHidden: boolean;
}

type Shown =
  | { kind: 'moment'; arrival: Arrival }
  | { kind: 'line'; arrival: Arrival; over: Element | null };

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

/** How often news that is waiting looks for its moment. */
const LOOK_MS = 500;

const LIVE = ['tips.changed'] as const;
const openSheet = () => {
  const open = document.querySelectorAll('dialog[open]');
  return open[open.length - 1] ?? null;
};

function readSeen(handle: string) {
  try {
    return parseSeen(localStorage.getItem(SEEN_KEY), handle);
  } catch {
    return null;
  }
}

/**
 * Tells the person about a new tip, once, in the redesigned dashboard: the full moment on a resting
 * Home, one line anywhere else (lib/tip-arrival.ts holds the rules). What this browser has told
 * them is remembered, so tips that came while they were away are told together on the next Home.
 */
export function TipArrivals({ children }: { children: ReactNode }) {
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
  // Not shown yet: a background tab, or a moment already playing.
  const waiting = useRef<Arrival | null>(null);
  // Told over an open sheet: said again, with "See it", once the sheet is gone.
  const again = useRef<Arrival | null>(null);
  const touchedAt = useRef<number | null>(null);
  const now = useRef({ pathname, shown });
  useEffect(() => {
    now.current = { pathname, shown };
  });

  useEffect(() => {
    const touched = () => {
      touchedAt.current = performance.now();
    };
    const kinds = ['pointerdown', 'keydown', 'wheel', 'touchmove', 'scroll'];
    const how = { capture: true, passive: true };
    kinds.forEach((kind) => window.addEventListener(kind, touched, how));
    return () =>
      kinds.forEach((kind) => window.removeEventListener(kind, touched, how));
  }, []);

  /** Shows what is waiting, where it may be shown now. */
  const tell = useCallback(() => {
    const arrival = waiting.current ?? again.current;
    if (!arrival) return;
    const sheet = openSheet();
    // The same news isn't repeated over the sheet it was told over.
    if (!waiting.current && sheet) return;
    const place = placeFor({
      visible: document.visibilityState === 'visible',
      playing: now.current.shown?.kind === 'moment',
      sheetOpen: sheet !== null,
      onHome: now.current.pathname === '/dashboard',
      restedMs:
        touchedAt.current === null
          ? Infinity
          : performance.now() - touchedAt.current,
      // Told once already: only "See it" plays the moment now.
      momentsOn: momentsOnNow() && waiting.current !== null,
    });
    if (place === 'hold') return;
    waiting.current = null;
    again.current = place === 'line-waiting' ? arrival : null;
    setShown(
      place === 'moment'
        ? { kind: 'moment', arrival }
        : { kind: 'line', arrival, over: sheet },
    );
  }, []);

  // A background tab comes back, a sheet closes or a moment ends: whatever still waits is looked at
  // again. A sheet taken off the page with its state says nothing as it goes, so this looks instead.
  useEffect(() => {
    const timer = window.setInterval(tell, LOOK_MS);
    return () => window.clearInterval(timer);
  }, [tell]);

  const opened = useRef(false);
  useEffect(() => {
    if (!data) return;
    const { items, nextCursor } = data;
    const seen = readSeen(handle);
    const fresh = newTips(seen, items);
    const atOpen = !opened.current;
    opened.current = true;
    // Opened on Tips: the page itself is about to list them.
    if (atOpen && now.current.pathname.startsWith('/dashboard/tips'))
      fresh.length = 0;
    try {
      localStorage.setItem(
        SEEN_KEY,
        JSON.stringify(seenFrom(handle, items, nextCursor !== null)),
      );
    } catch {
      // Storage blocked: without it nothing is remembered, so nothing is told twice or at all.
    }
    if (fresh.length === 0) return;
    const away = atOpen || document.visibilityState === 'hidden';
    void apiFetch<NotificationPrefsView>(
      '/v1/me/notification-preferences',
    ).then((prefs) => {
      const visible = now.current.shown;
      // More while the last news is still up, or still waiting: told together.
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
        // A failed read hides them (POPUP_PREFS_UNKNOWN).
        detailsHidden: popupPrefsFrom(prefs).hideTipDetailsInPopups,
      };
      tell();
    });
  }, [data, handle, tell]);

  const end = (arrival: Arrival) => {
    setShown(null);
    const { minor } = words(arrival);
    if (minor !== null) home.current?.landed(minor);
  };
  const words = (arrival: Arrival) =>
    momentWords(arrival.tips, { ...arrival, amountsHidden });
  const line = shown?.kind === 'line' && (
    <TipLine
      words={lineWords(shown.arrival.tips, shown.arrival)}
      onSee={
        shown.over
          ? null
          : () => setShown({ kind: 'moment', arrival: shown.arrival })
      }
      onGone={(closed) => {
        if (closed) again.current = null;
        setShown(null);
      }}
    />
  );
  return (
    <HomeHooksContext.Provider value={home}>
      {children}
      <div role="status" className="dr-line-region">
        {shown?.kind === 'line' && !shown.over && line}
      </div>
      {/* Over an open sheet everything outside it is inert, so the line goes inside. */}
      {shown?.kind === 'line' &&
        shown.over &&
        createPortal(
          <div role="status" className="dr-line-region">
            {line}
          </div>,
          shown.over,
        )}
      {shown?.kind === 'moment' && (
        <TipMoment
          words={words(shown.arrival)}
          addBank={
            shown.arrival.first && collect && bankMissing(collect)
              ? () => {
                  end(shown.arrival);
                  if (home.current) home.current.addBank();
                  else router.push('/dashboard/withdraw');
                }
              : null
          }
          onDone={() => end(shown.arrival)}
        />
      )}
    </HomeHooksContext.Provider>
  );
}
