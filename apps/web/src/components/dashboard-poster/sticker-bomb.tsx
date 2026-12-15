'use client';
import {
  createContext,
  useCallback,
  useContext,
  useRef,
  useState,
  useSyncExternalStore,
} from 'react';
import { createPortal } from 'react-dom';
import { Sticker } from '@/components/landing/sticker';
import {
  addSticker,
  MODAL_OPEN_SELECTOR,
  moveSticker,
  overRemoveZone,
  parseStickers,
  peelSticker,
  STICKER_KEY,
  stickerBombRenders,
  stickerLabel,
  type BombSticker,
} from '@/lib/sticker-bomb';
import { shake } from './effects';
import { playSound } from './sound-toggle';
import { hintDone } from './hints';

// The sticker bomb (COMPONENTS §8): "+ Sticker" slaps a random sticker somewhere on the page; drag
// one to move it, drop it on "Drop here to remove" (shown only while dragging) or double-click it
// to peel it off. Kept in this browser, 24 at most, so they stay across screens. The poster frame
// draws it on every screen but Withdraw, and hides it while a sheet or dialog is open (owner,
// 13 Dec 2026).
//
// Keyboard (fix batch A, 14 Dec 2026): each sticker is focusable and Delete or Backspace peels it
// off. A focusable thing must not be hidden from screen readers, so each sticker is an image named
// for what it is and how to remove it, rather than the whole layer being aria-hidden. The remove
// zone stays aria-hidden: it is a pointer target, and the keyboard has Delete.
//
// "+ Sticker" never floats over the page's own controls: it sits in the frame's top row (the slot
// PosterFrame marks with data-sticker-slot) or, on narrow phones and where no frame offers a slot,
// in the page's flow where the bomb is rendered.

const listeners = new Set<() => void>();
let cachedRaw: string | null = null;
let cached: BombSticker[] = [];

function read(): BombSticker[] {
  let raw: string | null = null;
  try {
    raw = localStorage.getItem(STICKER_KEY);
  } catch {
    // Storage blocked: none kept.
  }
  if (raw !== cachedRaw) {
    cachedRaw = raw;
    cached = parseStickers(raw);
  }
  return cached;
}

function write(list: BombSticker[]) {
  try {
    localStorage.setItem(STICKER_KEY, JSON.stringify(list));
  } catch {
    // Storage blocked: nothing to keep them in.
  }
  listeners.forEach((listener) => listener());
}

function subscribe(onChange: () => void) {
  listeners.add(onChange);
  window.addEventListener('storage', onChange);
  return () => {
    listeners.delete(onChange);
    window.removeEventListener('storage', onChange);
  };
}

const NONE: BombSticker[] = [];

/** True inside the poster frame, which draws the one sticker bomb itself. */
export const StickerFrame = createContext(false);

// Whether a sheet or dialog is open anywhere on the page: an open <dialog> (the poster sheets use
// showModal) or a shown modal dialog role. Watched with a MutationObserver, as sheets open and close
// (and a kept-in-page one, as My QR's full screen, loses or gets `hidden`).
function modalOpen(): boolean {
  return document.querySelector(MODAL_OPEN_SELECTOR) !== null;
}

function subscribeModal(onChange: () => void) {
  const observer = new MutationObserver(onChange);
  observer.observe(document.body, {
    subtree: true,
    childList: true,
    attributes: true,
    attributeFilter: ['open', 'aria-modal', 'role', 'hidden'],
  });
  return () => observer.disconnect();
}

/** Whether a sheet or dialog is open now; none on the server. */
export function useModalOpen(): boolean {
  return useSyncExternalStore(subscribeModal, modalOpen, () => false);
}
const WORD_TONES = ['', ' dp-sbx-p', ' dp-sbx-k'];
/** The peel's length (.dp-peel in dashboard-poster.css). */
const PEEL_MS = 260;
/** A press that moves less than this is not a drag (a click or the first half of a double-click). */
const DRAG_PX = 4;

const reducedMotion = () =>
  matchMedia('(prefers-reduced-motion: reduce)').matches;

/** Peels a sticker off: a short peel and the tap sound, then it is gone from the list. */
function peel(id: string, node: HTMLElement | null) {
  hintDone('H10');
  playSound('tap');
  if (!node || reducedMotion()) {
    write(peelSticker(read(), id));
    return;
  }
  node.classList.add('dp-peel');
  window.setTimeout(() => write(peelSticker(read(), id)), PEEL_MS);
}

type DragHooks = {
  /** A drag started (true) or ended (false). */
  onDragging: (on: boolean) => void;
  /** The pointer moved while dragging: whether it is over the remove zone. */
  onOver: (point: { x: number; y: number }) => boolean;
  /** Keyboard removal: where focus goes next. */
  onRemoved: () => void;
};

function BombItem({
  sticker,
  index,
  fresh,
  hooks,
}: {
  sticker: BombSticker;
  index: number;
  fresh: boolean;
  hooks: DragHooks;
}) {
  const drag = useRef<{
    sx: number;
    sy: number;
    ox: number;
    oy: number;
    moved: boolean;
  } | null>(null);
  const el = useRef<HTMLDivElement>(null);
  const word = sticker.kind.startsWith('word:');
  const [kind, symbol] = sticker.kind.split(':') as [string, string?];
  const end = () => {
    if (drag.current?.moved) hooks.onDragging(false);
    drag.current = null;
  };
  return (
    <div
      ref={(node) => {
        el.current = node;
        if (node && fresh && !node.dataset.slapped) {
          node.dataset.slapped = '1';
          if (!reducedMotion()) shake(node);
        }
      }}
      role="img"
      tabIndex={0}
      aria-label={stickerLabel(sticker.kind)}
      aria-keyshortcuts="Delete Backspace"
      className={`dp-sbx${word ? ` dp-sbx-word${WORD_TONES[index % 3]}` : ''}${fresh ? ' dp-in' : ''}`}
      style={
        {
          left: `${sticker.x * 100}%`,
          top: `${sticker.y * 100}%`,
          '--sr2': `${sticker.r}deg`,
        } as React.CSSProperties
      }
      onPointerDown={(e) => {
        drag.current = {
          sx: e.clientX,
          sy: e.clientY,
          ox: sticker.x,
          oy: sticker.y,
          moved: false,
        };
        e.currentTarget.setPointerCapture(e.pointerId);
        e.preventDefault();
      }}
      onPointerMove={(e) => {
        const d = drag.current;
        if (!d || !el.current) return;
        if (
          !d.moved &&
          Math.hypot(e.clientX - d.sx, e.clientY - d.sy) < DRAG_PX
        )
          return;
        if (!d.moved) {
          d.moved = true;
          hooks.onDragging(true);
        }
        el.current.style.left = `${(d.ox + (e.clientX - d.sx) / innerWidth) * 100}%`;
        el.current.style.top = `${(d.oy + (e.clientY - d.sy) / innerHeight) * 100}%`;
        hooks.onOver({ x: e.clientX, y: e.clientY });
      }}
      onPointerUp={(e) => {
        const d = drag.current;
        if (!d || !d.moved) {
          end();
          return;
        }
        const remove = hooks.onOver({ x: e.clientX, y: e.clientY });
        end();
        if (remove) {
          peel(sticker.id, el.current);
          return;
        }
        write(
          moveSticker(
            read(),
            sticker.id,
            d.ox + (e.clientX - d.sx) / innerWidth,
            d.oy + (e.clientY - d.sy) / innerHeight,
          ),
        );
        hintDone('H10');
      }}
      onPointerCancel={end}
      onDoubleClick={() => {
        hintDone('H10');
        write(peelSticker(read(), sticker.id));
        playSound('whoosh');
      }}
      onKeyDown={(e) => {
        if (e.key !== 'Delete' && e.key !== 'Backspace') return;
        e.preventDefault();
        peel(sticker.id, el.current);
        hooks.onRemoved();
      }}
    >
      {word ? (
        symbol
      ) : (
        <Sticker
          kind={kind === 'coin' ? 'coin' : kind === 'bell' ? 'bell' : 'heart'}
          symbol={kind === 'coin' ? symbol : undefined}
        />
      )}
    </div>
  );
}

const noSubscribe = () => () => undefined;
const fabSlot = () => document.querySelector('[data-sticker-slot]') ?? 'inline';
const noSlotYet = () => null;

/** Where "+ Sticker" goes: the frame's slot, in the flow here when there is none, nowhere on the server. */
function useFabTarget(): Element | 'inline' | null {
  return useSyncExternalStore(noSubscribe, fabSlot, noSlotYet);
}

/**
 * The sticker layer and "+ Sticker". `fromFrame` marks the poster frame's own copy: inside the
 * frame any other copy (a page that still draws one) draws nothing, so it is never doubled.
 */
export function StickerBomb({ fromFrame = false }: { fromFrame?: boolean }) {
  const framed = useContext(StickerFrame);
  if (!stickerBombRenders({ framed, fromFrame })) return null;
  return <StickerLayer />;
}

function StickerLayer() {
  const stickers = useSyncExternalStore(subscribe, read, () => NONE);
  // The one just slapped down: it lands with the slap and a shake.
  const [freshId, setFreshId] = useState<string | null>(null);
  const [dragging, setDragging] = useState(false);
  const [over, setOver] = useState(false);
  const bin = useRef<HTMLDivElement>(null);
  const fabs = useRef<(HTMLButtonElement | null)[]>([]);
  const target = useFabTarget();
  const add = useCallback(() => {
    const id = `${Date.now().toString(36)}${Math.random().toString(36).slice(2, 6)}`;
    setFreshId(id);
    write(addSticker(read(), Math.random, id));
    // After the write: the hints see the first sticker and hand H9's place to H10.
    hintDone('H9');
    navigator.vibrate?.(12);
  }, []);
  const hooks: DragHooks = {
    onDragging: (on) => {
      setDragging(on);
      if (!on) setOver(false);
    },
    onOver: (point) => {
      const r = bin.current?.getBoundingClientRect() ?? null;
      const now = overRemoveZone(point, r);
      setOver(now);
      return now;
    },
    // Back to whichever "+ Sticker" is showing, not to the top of the page.
    onRemoved: () =>
      fabs.current.find((b) => b && b.getClientRects().length > 0)?.focus(),
  };
  const button = (at: 0 | 1, className: string) => (
    <button
      ref={(node) => {
        fabs.current[at] = node;
      }}
      type="button"
      className={className}
      onClick={add}
    >
      +<span className="dp-stkfab-word"> Sticker</span>
    </button>
  );
  return (
    <>
      <div className="dp-stklayer">
        {stickers.map((sticker, index) => (
          <BombItem
            key={sticker.id}
            sticker={sticker}
            index={index}
            fresh={sticker.id === freshId}
            hooks={hooks}
          />
        ))}
      </div>
      <div
        ref={bin}
        className="dp-stkbin"
        hidden={!dragging}
        data-over={over ? '' : undefined}
        aria-hidden="true"
      >
        Drop here to remove
      </div>
      {/* In the page's flow: always where there is no slot, and on narrow phones, whose top row
          has no room for one more button (CSS shows one of the two). */}
      {target && button(0, 'dp-stkfab dp-stkfab-inline')}
      {target &&
        target !== 'inline' &&
        createPortal(button(1, 'dp-stkfab'), target)}
    </>
  );
}
