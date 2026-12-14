import type { QrStyle } from './qr-render.ts';

// The saved look of a Free style's card (poster My QR, reference "Colours" and "Card"). The code
// is always dark on its light square, so every pairing scans; a colour only changes the modules,
// the corners and the card around them. Relative imports only: node --test reads this file.

export type CodeColour = 'classic' | 'purple' | 'black';
export type CardColour = 'white' | 'black' | 'purple';

export interface QrLook {
  /** null is the style's own colours (today's look). */
  codeColour: CodeColour | null;
  cardColour: CardColour | null;
}

const INK = '#0b0b0b';
const PURPLE = '#7a32f9';

/** The reference's three code colourings, in its order: [modules, corners]. */
export const CODE_COLOURS: readonly {
  id: CodeColour;
  label: string;
  swatch: string;
  body: string;
  eye: string;
}[] = [
  {
    id: 'classic',
    label: 'Black with purple corners',
    swatch: INK,
    body: INK,
    eye: PURPLE,
  },
  { id: 'purple', label: 'Purple', swatch: PURPLE, body: PURPLE, eye: INK },
  {
    id: 'black',
    label: 'All black',
    swatch: `linear-gradient(135deg, ${INK} 50%, #3a3a3a 50%)`,
    body: INK,
    eye: INK,
  },
];

/** The reference's three card colours, with the lettering that reads on each. */
export const CARD_COLOURS: readonly {
  id: CardColour;
  label: string;
  swatch: string;
  card: string;
  text: string;
}[] = [
  {
    id: 'white',
    label: 'White card',
    swatch: '#ffffff',
    card: '#ffffff',
    text: INK,
  },
  { id: 'black', label: 'Black card', swatch: INK, card: INK, text: '#ffffff' },
  {
    id: 'purple',
    label: 'Purple card',
    swatch: PURPLE,
    card: PURPLE,
    text: '#ffffff',
  },
];

export const looksLikeToday = (look: QrLook) =>
  look.codeColour === null && look.cardColour === null;

/** A style with the saved look over it; with nothing saved, the same style object back. */
export function applyLook(style: QrStyle, look: QrLook): QrStyle {
  const code = CODE_COLOURS.find((c) => c.id === look.codeColour);
  const card = CARD_COLOURS.find((c) => c.id === look.cardColour);
  if (!code && !card) return style;
  return {
    ...style,
    ...(code ? { dark: code.body, eye: code.eye } : {}),
    ...(card
      ? {
          frame: { kind: 'solid' as const, color: card.card },
          frameText: card.text,
        }
      : {}),
  };
}
