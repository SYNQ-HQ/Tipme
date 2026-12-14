'use client';
import {
  createContext,
  useCallback,
  useContext,
  useRef,
  useState,
  useSyncExternalStore,
} from 'react';
import { Sticker } from '@/components/landing/sticker';
import {
  addSticker,
  MODAL_OPEN_SELECTOR,
  moveSticker,
  parseStickers,
  peelSticker,
  STICKER_KEY,
  stickerBombRenders,
  type BombSticker,
} from '@/lib/sticker-bomb';
import { shake } from './effects';
import { playSound } from './sound-toggle';

// The sticker bomb (COMPONENTS §8): "+ Sticker" slaps a random sticker somewhere on the page; drag
// one to move it, double-click to peel it off. Kept in this browser, 24 at most, so they stay
// across screens. The poster frame draws it on every screen but Withdraw, and hides it while a
// sheet or dialog is open (owner, 13 Dec 2026). Decoration only: the layer is hidden from screen
// readers.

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
// showModal) or a modal dialog role. Watched with a MutationObserver, as sheets open and close.
function modalOpen(): boolean {
  return document.querySelector(MODAL_OPEN_SELECTOR) !== null;
}

function subscribeModal(onChange: () => void) {
  const observer = new MutationObserver(onChange);
  observer.observe(document.body, {
    subtree: true,
    childList: true,
    attributes: true,
    attributeFilter: ['open', 'aria-modal', 'role'],
  });
  return () => observer.disconnect();
}

/** Whether a sheet or dialog is open now; none on the server. */
export function useModalOpen(): boolean {
  return useSyncExternalStore(subscribeModal, modalOpen, () => false);
}
const WORD_TONES = ['', ' dp-sbx-p', ' dp-sbx-k'];

function BombItem({
  sticker,
  index,
  fresh,
}: {
  sticker: BombSticker;
  index: number;
  fresh: boolean;
}) {
  const drag = useRef<{
    sx: number;
    sy: number;
    ox: number;
    oy: number;
  } | null>(null);
  const el = useRef<HTMLDivElement>(null);
  const word = sticker.kind.startsWith('word:');
  const [kind, symbol] = sticker.kind.split(':') as [string, string?];
  return (
    <div
      ref={(node) => {
        el.current = node;
        if (node && fresh && !node.dataset.slapped) {
          node.dataset.slapped = '1';
          if (!matchMedia('(prefers-reduced-motion: reduce)').matches)
            shake(node);
        }
      }}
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
        };
        e.currentTarget.setPointerCapture(e.pointerId);
        e.preventDefault();
      }}
      onPointerMove={(e) => {
        const d = drag.current;
        if (!d || !el.current) return;
        el.current.style.left = `${(d.ox + (e.clientX - d.sx) / innerWidth) * 100}%`;
        el.current.style.top = `${(d.oy + (e.clientY - d.sy) / innerHeight) * 100}%`;
      }}
      onPointerUp={(e) => {
        const d = drag.current;
        drag.current = null;
        if (!d || (e.clientX === d.sx && e.clientY === d.sy)) return;
        write(
          moveSticker(
            read(),
            sticker.id,
            d.ox + (e.clientX - d.sx) / innerWidth,
            d.oy + (e.clientY - d.sy) / innerHeight,
          ),
        );
      }}
      onDoubleClick={() => {
        write(peelSticker(read(), sticker.id));
        playSound('whoosh');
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
  const add = useCallback(() => {
    const id = `${Date.now().toString(36)}${Math.random().toString(36).slice(2, 6)}`;
    setFreshId(id);
    write(addSticker(read(), Math.random, id));
    navigator.vibrate?.(12);
  }, []);
  return (
    <>
      <div className="dp-stklayer" aria-hidden="true">
        {stickers.map((sticker, index) => (
          <BombItem
            key={sticker.id}
            sticker={sticker}
            index={index}
            fresh={sticker.id === freshId}
          />
        ))}
      </div>
      <button type="button" className="dp-stkfab" onClick={add}>
        + Sticker
      </button>
    </>
  );
}
