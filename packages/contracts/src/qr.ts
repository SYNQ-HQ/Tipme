import { z } from 'zod';
import type { PagePlan } from './profiles.js';

// QR styles a page can save as its `qrStyle`. The three Free styles are drawn in the browser; the
// Pro designs are drawn only by the server (design spec section 7), so the web app holds their
// ids, names and kinds, and nothing about how they look. `sunset`, `glow` and `stripe` are retired: they are not
// accepted any more, and a page still holding one shows `purple`.
export const FREE_QR_STYLES = ['purple', 'night', 'clean'] as const;
export const PRO_QR_STYLES = [
  'heart',
  'jewel',
  'stitch',
  'keys',
  'petals',
  'chips',
  'coin',
  'heartshape',
  'liquid',
  'pillars',
  'diamond',
  'sparkle',
  'circles',
  'leaf',
  'dusk',
  'lagoon',
  'naira',
  'mosaic',
  'indigo',
  'woven',
  'danfo',
  'harmattan',
  'lagooncard',
  'citylights',
  'vinyl',
  'sunburst',
  'engraved',
  'contour',
  'geometry',
  'paper',
] as const;
export type FreeQrStyle = (typeof FREE_QR_STYLES)[number];
export type ProQrStyle = (typeof PRO_QR_STYLES)[number];

export type QrArtKind = 'style' | 'card' | 'photo';

/**
 * The Pro designs in the order they are listed. Ids are what a page stores as its `qrStyle`. The
 * Lagoon card is `lagooncard` because `lagoon` is the gradient style.
 */
export const QR_ART = [
  { id: 'heart', name: 'Heart modules', kind: 'style' },
  { id: 'jewel', name: 'Jewel', kind: 'style' },
  { id: 'stitch', name: 'Cross-stitch', kind: 'style' },
  { id: 'keys', name: 'Raised keys', kind: 'style' },
  { id: 'petals', name: 'Petals', kind: 'style' },
  { id: 'chips', name: 'Stone chips', kind: 'style' },
  { id: 'coin', name: 'Coin', kind: 'style' },
  { id: 'heartshape', name: 'Heart shape', kind: 'style' },
  { id: 'liquid', name: 'Liquid', kind: 'style' },
  { id: 'pillars', name: 'Pillars', kind: 'style' },
  { id: 'diamond', name: 'Diamond', kind: 'style' },
  { id: 'sparkle', name: 'Sparkle', kind: 'style' },
  { id: 'circles', name: 'Circles', kind: 'style' },
  { id: 'leaf', name: 'Leaf', kind: 'style' },
  { id: 'dusk', name: 'Dusk gradient', kind: 'style' },
  { id: 'lagoon', name: 'Lagoon gradient', kind: 'style' },
  { id: 'naira', name: 'Naira centre', kind: 'style' },
  { id: 'mosaic', name: 'Photo mosaic', kind: 'photo' },
  { id: 'indigo', name: 'Indigo Grid', kind: 'card' },
  { id: 'woven', name: 'Woven Strips', kind: 'card' },
  { id: 'danfo', name: 'Danfo', kind: 'card' },
  { id: 'harmattan', name: 'Harmattan', kind: 'card' },
  { id: 'lagooncard', name: 'Lagoon', kind: 'card' },
  { id: 'citylights', name: 'City Lights', kind: 'card' },
  { id: 'vinyl', name: 'Vinyl', kind: 'card' },
  { id: 'sunburst', name: 'Sunburst', kind: 'card' },
  { id: 'engraved', name: 'Engraved', kind: 'card' },
  { id: 'contour', name: 'Contour', kind: 'card' },
  { id: 'geometry', name: 'Geometry', kind: 'card' },
  { id: 'paper', name: 'Paper Hearts', kind: 'card' },
] as const satisfies readonly {
  id: ProQrStyle;
  name: string;
  kind: QrArtKind;
}[];

export const qrStyleSchema = z.enum([...FREE_QR_STYLES, ...PRO_QR_STYLES]);

// The look of a Free style's card (poster My QR, 13 Dec 2026): the colour of the code, the colour of
// the card, and whether the card is lettered. `null` is the style's own colours, which is what every
// page has until it picks one (the poster's paper card then shows the reference's defaults: a white
// card, black code with purple corners; a Pro design keeps its own colours). None of these is a Pro
// choice (the reference locks only styles). Since 13 Dec 2026 the code colour applies to the Pro
// designs too (not the photo mosaic, whose code is the photo's own light and dark).
export const QR_CODE_COLOURS = ['classic', 'purple', 'black'] as const;
export const QR_CARD_COLOURS = ['white', 'black', 'purple'] as const;
export type QrCodeColour = (typeof QR_CODE_COLOURS)[number];
export type QrCardColour = (typeof QR_CARD_COLOURS)[number];
export const qrCodeColourSchema = z.enum(QR_CODE_COLOURS).nullable();
/**
 * Each code colour as [modules, corners] (reference QCOLORS k, p, m). The API recolours the Pro
 * designs with these, and refuses any pairing that would not read on the white behind the code.
 */
export const QR_CODE_COLOUR_INKS: Readonly<
  Record<QrCodeColour, { readonly body: string; readonly eye: string }>
> = {
  classic: { body: '#0b0b0b', eye: '#7a32f9' },
  purple: { body: '#7a32f9', eye: '#0b0b0b' },
  black: { body: '#0b0b0b', eye: '#0b0b0b' },
};
export const qrCardColourSchema = z.enum(QR_CARD_COLOURS).nullable();

export const isProQrStyle = (id: string): id is ProQrStyle =>
  (PRO_QR_STYLES as readonly string[]).includes(id);

/**
 * The style a page shows. A retired style, or a Pro design on a page that is no longer Pro, shows
 * `purple`; nothing is deleted, so a page that returns to Pro gets its design back.
 */
export function shownQrStyle(stored: string, plan: PagePlan | undefined) {
  if ((FREE_QR_STYLES as readonly string[]).includes(stored))
    return stored as FreeQrStyle;
  return plan === 'pro' && isProQrStyle(stored) ? stored : 'purple';
}

/** Image sizes the art route draws, in pixels: a fixed list, so a request cannot ask for a huge one. */
export const QR_ART_SIZES = [512, 1024, 1400] as const;
/** The small picture in the design list, which has its own routes and limits. */
export const QR_ART_THUMB_SIZE = 256;
export type QrArtSize = (typeof QR_ART_SIZES)[number];

export interface QrArtItem {
  id: ProQrStyle;
  name: string;
  kind: QrArtKind;
  /** True on a Free page: the image is a marked preview that leads to the TipMe home page. */
  locked: boolean;
  /** Where the list picture is: shared and public for a Free page, the page's own for a Pro one. */
  thumb: string;
  /** Plain words about this design for this page's link, or null. Never set on a preview. */
  note: string | null;
}
export interface QrArtCatalogue {
  items: QrArtItem[];
}
