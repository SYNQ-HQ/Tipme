// The sticker bomb (plan 2026-12-12-dashboard-home-fidelity, Task 6; tipme-dashboard COMPONENTS §8):
// stickers the person slaps on any poster screen but Withdraw, kept in this browser, 24 at most.
// Relative imports only: node --test reads this file.

export const STICKER_KEY = 'tm-dp-stickers';
export const MAX_STICKERS = 24;
export const STICKER_KINDS = [
  'heart',
  'coin:₦',
  'coin:$',
  'bell',
  'word:PAID',
  'word:WOW',
  'word:10/10',
  'word:₦₦₦',
  'word:THANK YOU',
] as const;

/** x and y are fractions of the viewport (0–1); r is the tilt in degrees. */
export type BombSticker = {
  id: string;
  kind: string;
  x: number;
  y: number;
  r: number;
};

const MIN = 0.05;
const MAX = 0.95;
const clamp = (n: number) => Math.min(MAX, Math.max(MIN, n));
const isKind = (kind: unknown) =>
  (STICKER_KINDS as readonly unknown[]).includes(kind);
const isNumber = (n: unknown): n is number =>
  typeof n === 'number' && Number.isFinite(n);

/** The saved list, with anything that is not a sticker dropped. */
export function parseStickers(raw: string | null): BombSticker[] {
  if (!raw) return [];
  let data: unknown;
  try {
    data = JSON.parse(raw);
  } catch {
    return [];
  }
  if (!Array.isArray(data)) return [];
  return data
    .filter(
      (s): s is BombSticker =>
        typeof s === 'object' &&
        s !== null &&
        typeof s.id === 'string' &&
        isKind(s.kind) &&
        isNumber(s.x) &&
        isNumber(s.y) &&
        isNumber(s.r),
    )
    .slice(-MAX_STICKERS)
    .map((s) => ({
      id: s.id,
      kind: s.kind,
      x: clamp(s.x),
      y: clamp(s.y),
      r: Math.max(-14, Math.min(14, s.r)),
    }));
}

/** A new sticker of a random kind somewhere random; past 24 the oldest is dropped. */
export function addSticker(
  list: readonly BombSticker[],
  rnd: () => number,
  id: string,
): BombSticker[] {
  const kind =
    STICKER_KINDS[
      Math.min(
        STICKER_KINDS.length - 1,
        Math.floor(rnd() * STICKER_KINDS.length),
      )
    ] ?? 'heart';
  const sticker: BombSticker = {
    id,
    kind,
    // The reference's spread (12–82% across, 14–74% down), kept on screen.
    x: clamp(0.12 + rnd() * 0.7),
    y: clamp(0.14 + rnd() * 0.6),
    r: Math.round(rnd() * 28 - 14),
  };
  return [...list, sticker].slice(-MAX_STICKERS);
}

export function moveSticker(
  list: readonly BombSticker[],
  id: string,
  x: number,
  y: number,
): BombSticker[] {
  return list.map((s) =>
    s.id === id ? { ...s, x: clamp(x), y: clamp(y) } : s,
  );
}

export function peelSticker(
  list: readonly BombSticker[],
  id: string,
): BombSticker[] {
  return list.filter((s) => s.id !== id);
}

// Owner, 13 Dec 2026 (DESIGN §13 item 2, option A): "+ Sticker" and the stickers show on every
// poster screen, drawn once by the frame, except Withdraw (stickers could cover its controls) and
// while a sheet or dialog is open.

const WITHDRAW = '/dashboard/withdraw';

/** Whether the sticker bomb shows at this address: everywhere but Withdraw and its sub-paths. */
export function stickersShownAt(pathname: string): boolean {
  return pathname !== WITHDRAW && !pathname.startsWith(`${WITHDRAW}/`);
}

/**
 * An open sheet or dialog: an open <dialog> (the poster sheets), or a shown modal dialog role. A
 * hidden one is closed: My QR keeps its full-screen view in the page, hidden, as a role="dialog"
 * aria-modal element, and it hid "+ Sticker" there while closed (PR #486 review).
 */
export const MODAL_OPEN_SELECTOR =
  'dialog[open], [role="dialog"][aria-modal="true"]:not([hidden]), [role="alertdialog"][aria-modal="true"]:not([hidden])';

/** Whether the sticker bomb shows now: at its address, and with no sheet or dialog open. */
export function stickersShown({
  pathname,
  modalOpen,
}: {
  pathname: string;
  modalOpen: boolean;
}): boolean {
  return !modalOpen && stickersShownAt(pathname);
}

/**
 * Whether one StickerBomb draws. Inside the poster frame only the frame's copy does, so a page
 * that still draws its own (a branch made before the frame drew it) is harmless, not doubled.
 */
export function stickerBombRenders({
  framed,
  fromFrame,
}: {
  framed: boolean;
  fromFrame: boolean;
}): boolean {
  return !framed || fromFrame;
}

/** A box on screen in px (a DOMRect's edges). */
export type ZoneRect = {
  left: number;
  top: number;
  right: number;
  bottom: number;
};

/**
 * Whether a dragged sticker's pointer is over the remove zone ("Drop here to remove", shown only
 * while dragging). Edges count; a zone that is not on screen (none, or 0 by 0 while hidden) never.
 */
export function overRemoveZone(
  point: { x: number; y: number },
  zone: ZoneRect | null,
): boolean {
  if (!zone || zone.right <= zone.left || zone.bottom <= zone.top) return false;
  return (
    point.x >= zone.left &&
    point.x <= zone.right &&
    point.y >= zone.top &&
    point.y <= zone.bottom
  );
}

const COIN_NAMES: Record<string, string> = { '₦': 'Naira', $: 'Dollar' };

/** A sticker's accessible name: what it is, and that Delete removes it (it is focusable). */
export function stickerLabel(kind: string): string {
  const [base, symbol = ''] = kind.split(':');
  const what =
    base === 'word'
      ? `“${symbol}”`
      : base === 'coin'
        ? `${COIN_NAMES[symbol] ?? symbol} coin`
        : base === 'bell'
          ? 'Bell'
          : 'Heart';
  return `${what} sticker. Press Delete to remove.`;
}
