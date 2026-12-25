// The redesigned My QR's words and small decisions as pure functions (approved on the review board,
// 24 Dec 2026). Relative imports only: node --test reads this file.

import type { CardColour } from './qr-look.ts';
import type { Look } from './dashboard-redesign.ts';

/**
 * The card's colour on screen and in the saved picture. Nothing picked: white, or black in the dark
 * look. Only the card turns black; the code itself stays dark on white, because some phones can't
 * read one with its colours swapped.
 */
export const cardColourNow = (
  picked: CardColour | null,
  look: Look,
): CardColour => picked ?? (look === 'dark' ? 'black' : 'white');

/** What the heart says when a design can't be shown, and the way on. */
export function artTrouble(code: string, message: string, design: string) {
  if (code === 'QR_ART_PHOTO_REQUIRED')
    return {
      mood: 'wonder' as const,
      title: 'Which photo?',
      words:
        'The photo mosaic is made from the photo on your page, and there isn’t one yet.',
      photo: 'Add a page photo',
      again: false,
    };
  if (code === 'QR_ART_PHOTO_TOO_LARGE')
    return {
      mood: 'wonder' as const,
      title: 'That photo is too big',
      words: message,
      photo: 'Change your page photo',
      again: false,
    };
  if (code === 'QR_CAMPAIGN_NOT_FOUND')
    return {
      mood: 'wonder' as const,
      title: 'We couldn’t find that campaign',
      words: 'Its code can’t be drawn. Choose another link.',
      photo: null,
      again: false,
    };
  return {
    mood: 'oops' as const,
    title: 'That didn’t draw',
    words:
      code === 'NETWORK'
        ? `We couldn’t draw ${design}. Check your connection and try again.`
        : `We couldn’t draw ${design}. Your page and your other designs are fine.`,
    photo: null,
    again: true,
  };
}

/** This card shows the username and never the link, so the lettering's words say so. */
export const saidWords = (said: string) =>
  said.replace(/^Name and link (shown|hidden) on/, 'Username $1 on');

/** Where things sit on the square picture, as shares of its side (the screen's own card). */
export function squareCardLines(side: number, lettered: boolean) {
  if (!lettered)
    return {
      scan: null,
      code: { x: side * 0.08, y: side * 0.08, side: side * 0.84 },
      name: null,
    };
  const code = side * 0.66;
  const top = side * 0.176;
  return {
    /** The middle of "Scan to tip". */
    scan: side * 0.1,
    code: { x: (side - code) / 2, y: top, side: code },
    /** The middle of the username. */
    name: top + code + side * 0.074,
  };
}

/** The shapes a free style prints in; a Pro design has formats.tsx's. Ids are ?size='s. */
export const FREE_SHAPES = [
  { id: 'a6', name: 'Card' },
  { id: 'tent', name: 'Table tent' },
  { id: 'sticker', name: 'Sticker' },
] as const;

export const paperSize = (shape: string) =>
  shape === 'sticker'
    ? '80 mm across'
    : shape === 'business'
      ? '90 × 55 mm'
      : 'A6, postcard size';

export const cutWords = (shape: string) =>
  shape === 'tent'
    ? 'Cut along the dashed line and stand it on the counter.'
    : shape === 'a6'
      ? 'Cut along the edge and stand it on the counter.'
      : 'Cut along the edge.';
