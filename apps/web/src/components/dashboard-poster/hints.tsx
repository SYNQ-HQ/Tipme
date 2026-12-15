'use client';
import Link from 'next/link';
import {
  useCallback,
  useEffect,
  useLayoutEffect,
  useId,
  useRef,
  useState,
  useSyncExternalStore,
  type RefObject,
} from 'react';
import { createPortal } from 'react-dom';
import {
  allHintsDone,
  countHintVisit,
  EMPTY_SESSION,
  hintActive,
  hintNudgeDue,
  HINT_WORDS,
  HINTS_KEY,
  HINTS_SESSION_KEY,
  markHintDone,
  markHintNudged,
  parseHintSession,
  parseHintStore,
  pickEverywhere,
  resetHints,
  retireHints,
  type HintId,
  type HintSession,
  type HintStore,
} from '@/lib/dashboard-hints';
import { readDashboardLite } from '@/lib/dashboard-lite';
import { effectRuns } from '@/lib/dashboard-prefs';
import {
  MODAL_OPEN_SELECTOR,
  parseStickers,
  STICKER_KEY,
  stickersShownAt,
} from '@/lib/sticker-bomb';
import { momentsOnNow, usePosterCursor } from './device-prefs';
import { useModalOpen } from './sticker-bomb';
import { useSoundOn } from './sound-toggle';

// The dashboard hints (owner, 15 Dec 2026; hints board H1–H16, S1): a small black tape label
// beside each hidden move, with one gentle nudge. The rules are lib/dashboard-hints.ts; this is the
// browser side: the kept store (localStorage, per device) and this session's part
// (sessionStorage), the pill, the watch that counts a visit when a hint is on screen and plays its
// nudge once, and the "Everywhere" hints (+ Sticker, sound, money moments, heart cursor) that hang
// beside the frame's own buttons. Only poster screens draw any of it, so with the dashboard_poster
// switch off nothing shows and nothing is written.

/** The pill's id, for the control's aria-describedby. */
export const hintDomId = (id: HintId) => `dphx-${id}`;

// ---------- the store ----------

let store: HintStore = {};
let session: HintSession = EMPTY_SESSION;
let loaded = false;
/** Changes whenever the store does: the snapshot readers follow. */
let version = 0;
/** Changes on "Show tips again": a hint kept on screen after its move goes at once. */
let epoch = 0;
const listeners = new Set<() => void>();

function read(kind: 'local' | 'session', key: string): string | null {
  try {
    return (kind === 'local' ? localStorage : sessionStorage).getItem(key);
  } catch {
    return null;
  }
}

function load() {
  if (loaded || typeof window === 'undefined') return;
  loaded = true;
  store = parseHintStore(read('local', HINTS_KEY));
  session = parseHintSession(read('session', HINTS_SESSION_KEY));
}

function save() {
  try {
    localStorage.setItem(HINTS_KEY, JSON.stringify(store));
    sessionStorage.setItem(HINTS_SESSION_KEY, JSON.stringify(session));
  } catch {
    // Storage refused (private mode): the hints last until the page is left.
  }
  version += 1;
  listeners.forEach((listener) => listener());
}

function subscribe(onChange: () => void) {
  listeners.add(onChange);
  // Another tab made a move or turned the tips off: the same here.
  const other = (event: StorageEvent) => {
    if (event.key !== HINTS_KEY) return;
    store = parseHintStore(event.newValue);
    version += 1;
    onChange();
  };
  window.addEventListener('storage', other);
  return () => {
    listeners.delete(onChange);
    window.removeEventListener('storage', other);
  };
}

const snapshot = () => {
  load();
  return version;
};

/** The store's version; -1 on the server, where no hint shows. */
function useHintsVersion(): number {
  return useSyncExternalStore(subscribe, snapshot, () => -1);
}

/** The person made the move: the hint is done for good on this device. */
export function hintDone(id: HintId) {
  load();
  const next = markHintDone(store, id);
  if (next === store) return;
  store = next;
  save();
}

function hintSeen(id: HintId) {
  load();
  const next = countHintVisit(store, session, id);
  if (next.store === store && next.session === session) return;
  ({ store, session } = next);
  save();
}

/** S1, "Show tips again": on brings every dashboard hint back from the start; off ends them now. */
export function useHintsOn(): [boolean, (on: boolean) => void] {
  const v = useHintsVersion();
  const on = v >= 0 && !allHintsDone(store, session);
  const set = useCallback((next: boolean) => {
    load();
    store = next ? resetHints(store) : retireHints(store);
    if (next) session = EMPTY_SESSION;
    epoch += 1;
    save();
  }, []);
  return [on, set];
}

/**
 * Whether hint `id` shows here. It starts only while `eligible` and still to show, then stays
 * while this screen is open even once its move is made, so nothing jumps under a hand (board
 * rules); "Show tips again" off takes it away at once.
 */
export function useHint(id: HintId, eligible: boolean): boolean {
  const v = useHintsVersion();
  const active = v >= 0 && hintActive(store, session, id);
  const [stuck, setStuck] = useState<number | null>(null);
  if (eligible && active && stuck !== epoch) setStuck(epoch);
  return eligible && (active || stuck === epoch);
}

// ---------- the nudge ----------

const reduced = () =>
  typeof matchMedia === 'function' &&
  matchMedia('(prefers-reduced-motion: reduce)').matches;
/** Reduced motion and lite: the words without the nudge (board rules). */
const stillNow = () => reduced() || readDashboardLite(window);

/** A sheet, dialog or money moment open that the element is not inside: no hint counts or nudges. */
function blocked(el: Element): boolean {
  const open = document.querySelector(MODAL_OPEN_SELECTOR);
  return open !== null && !open.contains(el);
}

declare global {
  interface Window {
    /** Tests only (an automated browser): the nudges played on this page load, per hint. */
    __dphxNudges?: Record<string, number>;
  }
}

/** Plays `cls` once on `el` (its animation, then the class is taken off). */
export function playOnce(el: Element | null, cls: string, ms: number) {
  if (!el) return;
  el.classList.remove(cls);
  void (el as HTMLElement).offsetWidth;
  el.classList.add(cls);
  window.setTimeout(() => el.classList.remove(cls), ms);
}

/**
 * A pretend hold (board "ghost"): `--h` rises to `peak` and falls back over `ms`, as if someone
 * started to hold and let go. A real press stops it at once.
 */
export function ghostHold(
  el: HTMLElement | null,
  peak: number,
  ms: number,
  cls?: string,
) {
  if (!el) return;
  let stop = false;
  const cancel = () => {
    stop = true;
  };
  el.addEventListener('pointerdown', cancel, { once: true });
  el.addEventListener('keydown', cancel, { once: true });
  if (cls) el.classList.add(cls);
  const t0 = performance.now();
  const step = (t: number) => {
    const k = Math.min(1, (t - t0) / ms);
    if (stop || k >= 1) {
      // Cancelled or done, the fill goes back to empty: a real hold repaints it on its next frame.
      el.style.setProperty('--h', '0');
      if (cls) el.classList.remove(cls);
      el.removeEventListener('pointerdown', cancel);
      el.removeEventListener('keydown', cancel);
      return;
    }
    el.style.setProperty('--h', (peak * Math.sin(Math.PI * k)).toFixed(3));
    requestAnimationFrame(step);
  };
  requestAnimationFrame(step);
}

/**
 * Watches a shown hint's element: the first time half of it is on screen (and no sheet is over it)
 * the visit is counted, and once per session its nudge plays `delay` ms later (0.7 s unless said),
 * never with reduced motion or lite. `nudge` returns false when it could not play.
 */
export function useHintWatch(
  ref: RefObject<Element | null>,
  id: HintId,
  shown: boolean,
  options: { nudge?: () => boolean | void; delay?: number; pop?: boolean } = {},
) {
  const nudge = useRef(options.nudge);
  useEffect(() => {
    nudge.current = options.nudge;
  });
  const delay = options.delay ?? 700;
  const pop = options.pop ?? false;
  useEffect(() => {
    const el = ref.current;
    if (!shown || !el) return;
    let timer = 0;
    const observer = new IntersectionObserver(
      (entries) => {
        // The first callback always comes, for any overlap: only half on screen counts.
        if (
          !entries.some(
            (entry) => entry.isIntersecting && entry.intersectionRatio >= 0.5,
          )
        )
          return;
        observer.disconnect();
        if (blocked(el)) return;
        hintSeen(id);
        if (stillNow() || !hintNudgeDue(store, session, id)) return;
        session = markHintNudged(session, id);
        save();
        if (pop) playOnce(el, 'dphx-pop', 600);
        timer = window.setTimeout(() => {
          if (!el.isConnected || blocked(el)) return;
          if (nudge.current?.() === false) return;
          if (navigator.webdriver) {
            const n = (window.__dphxNudges ??= {});
            n[id] = (n[id] ?? 0) + 1;
          }
        }, delay);
      },
      { threshold: 0.5 },
    );
    observer.observe(el);
    return () => {
      observer.disconnect();
      window.clearTimeout(timer);
    };
  }, [ref, id, shown, delay, pop]);
}

// ---------- the pill ----------

/** The board's sparkle, in the pill's lavender (purple on a white pill). */
function Star() {
  return (
    <svg viewBox="0 0 24 24" aria-hidden="true" focusable="false">
      <path
        fill="currentColor"
        d="M12 2l2.2 7.8L22 12l-7.8 2.2L12 22l-2.2-7.8L2 12l7.8-2.2z"
      />
    </svg>
  );
}

/**
 * A hint's pill: plain words, read through the control's aria-describedby (never announced), or
 * hidden from screen readers for a pointer-only toy (`srHidden`). Escape on its control hides it
 * for this screen. `hide` keeps its place but hides it (H8 mid-hold).
 */
export function HintTip({
  id,
  text,
  srHidden = false,
  hide = false,
  nudge,
  delay,
  className,
  watch = true,
}: {
  id: HintId;
  text: string;
  srHidden?: boolean;
  hide?: boolean;
  nudge?: () => boolean | void;
  delay?: number;
  className?: string;
  /** False while it is not placed yet: nothing is counted until it is really on screen. */
  watch?: boolean;
}) {
  const ref = useRef<HTMLSpanElement>(null);
  const [dismissed, setDismissed] = useState(false);
  useHintWatch(ref, id, watch, { nudge, delay, pop: true });
  useEffect(() => {
    const domId = hintDomId(id);
    const onKey = (event: KeyboardEvent) => {
      if (event.key !== 'Escape') return;
      const described =
        document.activeElement?.getAttribute('aria-describedby');
      if (described?.split(/\s+/).includes(domId)) setDismissed(true);
    };
    document.addEventListener('keydown', onKey);
    return () => document.removeEventListener('keydown', onKey);
  }, [id]);
  return (
    <span
      ref={ref}
      // Dismissed, it drops its id: the control's aria-describedby no longer reads it.
      id={dismissed ? undefined : hintDomId(id)}
      data-hint={id}
      className={`dphx-tip${hide || dismissed ? ' dphx-hide' : ''}${className ? ` ${className}` : ''}`}
      aria-hidden={srHidden || undefined}
    >
      <Star />
      <span>{text}</span>
    </span>
  );
}

// ---------- first of its kind on a page (H15, H16) ----------

const slots = new Map<HintId, string>();

/**
 * Whether this element is the first on the page to claim hint `id` (H15: the first hold pill, H16:
 * the first switch). Claimed before paint, so the hint never jumps in; never inside a sheet.
 */
export function useFirstOnPage(
  id: HintId,
  ref: RefObject<Element | null>,
  wanted: boolean,
): boolean {
  const token = useId();
  const [mine, setMine] = useState(false);
  useLayoutEffect(() => {
    if (!wanted) return;
    const holder = slots.get(id);
    if (holder && holder !== token) return;
    if (ref.current?.closest('dialog')) return;
    slots.set(id, token);
    setMine(true);
    return () => {
      if (slots.get(id) === token) slots.delete(id);
      setMine(false);
    };
  }, [id, token, ref, wanted]);
  return mine;
}

// ---------- money moments (H12) ----------

const momentListeners = new Set<() => void>();
/** A money moment closed (MoneyAct, TipAct): H12 may follow it. */
export function hintMomentClosed() {
  momentListeners.forEach((listener) => listener());
}

// ---------- Everywhere: + Sticker, sound, heart cursor, money moments ----------

const SETTINGS = '/dashboard/settings#this-device';
const noSubscribe = () => () => undefined;
/** The slip leaves by itself (board H12, H13). */
const SLIP_MS = 9000;
/** After a moment closes, its slip waits a beat. */
const AFTER_MOMENT_MS = 950;

const hasStickers = () => parseStickers(read('local', STICKER_KEY)).length > 0;
const fineNow = () =>
  typeof matchMedia === 'function' &&
  matchMedia('(hover: hover) and (pointer: fine)').matches;

/** The anchor a floating hint hangs from: the shown "+ Sticker", or the speaker. */
function anchorFor(id: HintId): HTMLElement | null {
  if (id === 'H11')
    return document.querySelector<HTMLElement>('.dps-nav [data-sound-toggle]');
  return (
    Array.from(document.querySelectorAll<HTMLElement>('.dps .dp-stkfab')).find(
      (el) => el.getClientRects().length > 0,
    ) ?? null
  );
}

type Spot = { top: number; right: number };

/**
 * Where a floating pill sits, in page coordinates: under its anchor, right-aligned to it; beside
 * it on the left when "+ Sticker" sits in the page on a phone. Inside the page's width always.
 */
function spotFor(anchor: HTMLElement, pill: HTMLElement): Spot {
  const a = anchor.getBoundingClientRect();
  const width = document.documentElement.clientWidth;
  const inline = anchor.classList.contains('dp-stkfab-inline');
  if (inline && a.left > 180)
    return {
      top: a.top + scrollY + (a.height - pill.offsetHeight) / 2,
      right: Math.max(12, width - a.left + 12),
    };
  return {
    top: a.bottom + scrollY + 12,
    right: Math.max(12, width - a.right - 4),
  };
}

function FloatingTip({ id, text }: { id: HintId; text: string }) {
  const box = useRef<HTMLDivElement>(null);
  const [spot, setSpot] = useState<Spot | null>(null);
  const place = useCallback(() => {
    const anchor = anchorFor(id);
    const pill = box.current;
    if (!anchor || !pill) return setSpot(null);
    setSpot(spotFor(anchor, pill));
  }, [id]);
  useLayoutEffect(() => {
    place();
    const domId = hintDomId(id);
    // H10 is read with every sticker (they already say Delete removes them); the others with
    // their button. A control that already has a description keeps it.
    const described =
      id === 'H10'
        ? Array.from(document.querySelectorAll<HTMLElement>('.dps .dp-sbx'))
        : [anchorFor(id)].filter((el): el is HTMLElement => el !== null);
    const fresh = described.filter(
      (el) => !el.hasAttribute('aria-describedby'),
    );
    fresh.forEach((el) => el.setAttribute('aria-describedby', domId));
    const observer = new ResizeObserver(place);
    observer.observe(document.body);
    window.addEventListener('resize', place);
    return () => {
      observer.disconnect();
      window.removeEventListener('resize', place);
      fresh.forEach((el) => {
        if (el.getAttribute('aria-describedby') === domId)
          el.removeAttribute('aria-describedby');
      });
    };
  }, [id, place]);
  const nudge = () => {
    const anchor = anchorFor(id);
    if (!anchor) return false;
    if (id === 'H9') playOnce(anchor, 'dphx-wob', 700);
    else if (id === 'H11') playOnce(anchor, 'dphx-ring', 1900);
    else return false;
  };
  return (
    <div
      ref={box}
      className="dphx-float"
      style={
        spot
          ? { top: spot.top, right: spot.right }
          : { top: 0, right: 0, visibility: 'hidden' }
      }
    >
      <HintTip id={id} text={text} nudge={nudge} watch={spot !== null} />
    </div>
  );
}

function Slip({
  id,
  text,
  onGone,
}: {
  id: HintId;
  text: string;
  onGone: () => void;
}) {
  const ref = useRef<HTMLDivElement>(null);
  useHintWatch(ref, id, true);
  // The latest onGone, so a re-render never restarts the 9 s.
  const gone = useRef(onGone);
  useEffect(() => {
    gone.current = onGone;
  });
  useEffect(() => {
    const timer = window.setTimeout(() => gone.current(), SLIP_MS);
    return () => window.clearTimeout(timer);
  }, []);
  return (
    <div className="dphx-slipbox">
      <div
        ref={ref}
        className="dphx-slip"
        data-hint={id}
        role="group"
        aria-label="Tip"
      >
        <span className="dphx-say">
          <Star />
          <span>{text}</span>
        </span>
        <Link className="dphx-go" href={SETTINGS} onClick={() => hintDone(id)}>
          Open Settings
        </Link>
      </div>
    </div>
  );
}

/**
 * The one "Everywhere" hint for this visit (board question 7: + Sticker, then sound, then the heart
 * cursor), and H12 after a money moment closes. The dashboard's frame only, never the admin's;
 * never while a sheet, dialog or money moment is open. Drawn on the page's own layer (a portal),
 * over the page, so nothing moves.
 */
export function EverywhereHints({ pathname }: { pathname: string }) {
  const v = useHintsVersion();
  const modal = useModalOpen();
  const [cursor] = usePosterCursor();
  const [soundOn] = useSoundOn();
  // On the page only (it draws on document.body), never in the server render.
  const client = useSyncExternalStore(
    noSubscribe,
    () => true,
    () => false,
  );
  const [moment, setMoment] = useState<string | null>(null);
  const [slipGone, setSlipGone] = useState<string | null>(null);
  const [kept, setKept] = useState<{
    id: HintId;
    path: string;
    epoch: number;
  } | null>(null);
  // Sound already on: the move was made before the hint could show.
  useEffect(() => {
    if (soundOn) hintDone('H11');
  }, [soundOn]);
  // H12: after a money moment closes, with money moments on.
  useEffect(() => {
    let timer = 0;
    const onClosed = () => {
      window.clearTimeout(timer);
      timer = window.setTimeout(() => {
        load();
        if (momentsOnNow() && hintActive(store, session, 'H12'))
          setMoment(location.pathname);
      }, AFTER_MOMENT_MS);
    };
    momentListeners.add(onClosed);
    return () => {
      momentListeners.delete(onClosed);
      window.clearTimeout(timer);
    };
  }, []);

  const ready = client && v >= 0;
  const heart =
    ready &&
    effectRuns('heart', {
      cursor,
      moments: true,
      fine: fineNow(),
      reduced: reduced(),
      lite: readDashboardLite(window),
    });
  const pick = ready
    ? pickEverywhere(store, session, {
        stickers: stickersShownAt(pathname),
        hasSticker: hasStickers(),
        heart,
      })
    : { id: null, session };
  // This session's choice is kept, so it stays the same one from screen to screen.
  useEffect(() => {
    if (pick.session !== session && pick.session.g && !session.g) {
      session = pick.session;
      save();
    }
  });
  // The hint stays on this screen after its move, as every hint does; a new pick takes its place.
  if (
    pick.id &&
    (!kept ||
      kept.id !== pick.id ||
      kept.path !== pathname ||
      kept.epoch !== epoch)
  )
    setKept({ id: pick.id, path: pathname, epoch });
  const id =
    pick.id ??
    (kept && kept.path === pathname && kept.epoch === epoch ? kept.id : null);

  if (!ready || modal) return null;
  const words = (h: HintId): string => {
    if (h === 'H10') return fineNow() ? HINT_WORDS.H10 : HINT_WORDS.H10touch;
    return HINT_WORDS[h as keyof typeof HINT_WORDS];
  };
  let shown: React.ReactNode = null;
  if (moment === pathname && slipGone !== `H12${pathname}`)
    shown = (
      <Slip
        id="H12"
        text={HINT_WORDS.H12}
        onGone={() => setSlipGone(`H12${pathname}`)}
      />
    );
  else if (id === 'H13') {
    if (slipGone !== `H13${pathname}`)
      shown = (
        <Slip
          id="H13"
          text={HINT_WORDS.H13}
          onGone={() => setSlipGone(`H13${pathname}`)}
        />
      );
  } else if (id) shown = <FloatingTip key={id} id={id} text={words(id)} />;
  if (!shown) return null;
  // Lite: the words, without the slip's entrance (as reduced motion).
  const still = readDashboardLite(window) ? ' dphx-still' : '';
  return createPortal(
    <div className={`dphx-layer${still}`}>{shown}</div>,
    document.body,
  );
}
