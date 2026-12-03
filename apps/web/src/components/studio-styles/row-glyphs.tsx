import type { ReactNode } from 'react';
import type { RowGlyphId } from '@tipme/contracts';

/**
 * The eleven row glyphs (templates spec §8.3): generic icons for a labelled row's badge disc, on
 * the 24-unit grid, drawn at 16 px with a 2-unit round stroke in `currentColor`. Server-rendered,
 * so they add no client script. The size and stroke are set by the Creator and Professional sheets
 * (`[data-glyph] svg`), which keeps all eleven inside the 2 KB markup budget; the disc that holds
 * one is decorative (`aria-hidden`), and the row's words name the link.
 *
 * GLYPH_SHAPES is the one place the drawings live: each glyph's shapes copied exactly from the
 * approved glyph sheet (canvas v38, 3 Dec). A later redraw is swapped in here, and only here. A
 * glyph's `<path>` elements are one `<path>` whose `d` joins the sheet's `d` strings unchanged
 * (each starts with an absolute M, so the drawing is the same); that saves 18 bytes a join, which
 * the 2 KB budget needs.
 */
const paths = (...d: string[]) => d.join('');

const GLYPH_SHAPES: Record<RowGlyphId, ReactNode> = {
  calendar: (
    <>
      <rect x="4" y="5.5" width="16" height="14.5" rx="2.5" />
      <path d="M4 10.5h16M8.5 3.5v4M15.5 3.5v4" />
    </>
  ),
  bag: (
    <path
      d={paths(
        'M5.5 8.5h13l-.9 10.2a1.5 1.5 0 0 1-1.5 1.3H7.9a1.5 1.5 0 0 1-1.5-1.3z',
        'M9 8.5V7a3 3 0 0 1 6 0v1.5',
      )}
    />
  ),
  chat: (
    <path d="M6.5 5h11A2.5 2.5 0 0 1 20 7.5v6a2.5 2.5 0 0 1-2.5 2.5H11l-4.5 3.5V16A2.5 2.5 0 0 1 4 13.5v-6A2.5 2.5 0 0 1 6.5 5z" />
  ),
  pen: (
    <path
      d={paths(
        'M4.5 19.5l1-4.3L15.6 5.1a2 2 0 0 1 2.8 0l.5.5a2 2 0 0 1 0 2.8L8.8 18.5z',
        'M13.6 7.1l3.3 3.3',
      )}
    />
  ),
  grid: (
    <>
      <rect x="4" y="4" width="7" height="7" rx="2" />
      <rect x="13" y="4" width="7" height="7" rx="2" />
      <rect x="4" y="13" width="7" height="7" rx="2" />
      <rect x="13" y="13" width="7" height="7" rx="2" />
    </>
  ),
  image: (
    <>
      <rect x="4" y="5" width="16" height="14" rx="2.5" />
      <circle cx="9" cy="9.8" r="1.6" />
      <path d="M4.5 17.5l4.6-4.6 3.4 3.4 2.6-2.6 4.4 4.4" />
    </>
  ),
  plane: (
    <path
      transform="rotate(45 12 12)"
      d="M12 3.5c.9 0 1.6.9 1.6 2v4.3l6.4 3.7v2l-6.4-1.8v3.8l2 1.5v1.5L12 19.6l-3.6.9V19l2-1.5v-3.8L4 15.5v-2l6.4-3.7V5.5c0-1.1.7-2 1.6-2z"
    />
  ),
  people: (
    <>
      <circle cx="9" cy="8.5" r="3" />
      <path
        d={paths(
          'M3.5 19.5c.4-3.3 2.6-5.5 5.5-5.5s5.1 2.2 5.5 5.5',
          'M15.5 5.7a3 3 0 0 1 0 5.6',
          'M17 14.3c1.9.7 3.2 2.5 3.5 5.2',
        )}
      />
    </>
  ),
  truck: (
    <>
      <path
        d={paths(
          'M5.5 16.5h-1a1 1 0 0 1-1-1V7a1 1 0 0 1 1-1h8a1 1 0 0 1 1 1v9.5',
          'M9.5 16.5h5',
          'M13.5 9.5h3.6l3.4 3.6v2.4a1 1 0 0 1-1 1h-1',
        )}
      />
      <circle cx="7.5" cy="17" r="2" />
      <circle cx="16.5" cy="17" r="2" />
    </>
  ),
  headset: (
    <>
      {/* The sheet's two paths, drawn together (one colour, so the order doesn't show). */}
      <path
        d={paths(
          'M4.5 15v-3a7.5 7.5 0 0 1 15 0v3',
          'M18.5 19.5c0 1-1 1.5-2.5 1.5h-2.5',
        )}
      />
      <rect x="3.5" y="13.5" width="4" height="6" rx="1.5" />
      <rect x="16.5" y="13.5" width="4" height="6" rx="1.5" />
    </>
  ),
  menu: (
    <>
      <rect x="5.5" y="3.5" width="13" height="17" rx="2.5" />
      <path d="M9 8.5h6M9 12h6M9 15.5h4" />
    </>
  ),
};

/** The glyph ids, in the spec's order (§8.3). */
export const ROW_GLYPH_IDS = Object.keys(GLYPH_SHAPES) as RowGlyphId[];

/**
 * One glyph as inline SVG, with only its viewBox. It relies on its context: it must sit inside a
 * labelled row's badge disc (parts.tsx `LabelBadge`), which is `aria-hidden`, on a Creator or
 * Professional page, whose sheets give it its 16 px size and its currentColor round stroke
 * (`.studio-link [data-glyph] svg`). Anywhere else it draws at the SVG default size, filled black,
 * and is exposed to assistive tech. Kept bare for the 2 KB budget (2,031 B of 2,048 for all
 * eleven on 3 Dec).
 */
export function RowGlyph({ glyph }: { glyph: RowGlyphId }) {
  return <svg viewBox="0 0 24 24">{GLYPH_SHAPES[glyph]}</svg>;
}
