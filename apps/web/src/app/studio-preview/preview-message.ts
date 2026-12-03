/**
 * What the editor sends its preview (styles plan Task 12): the draft, the person's page as
 * visitors get it, the draft's photos and the photo accent. Plain TypeScript, shared by the editor
 * (studio-preview.tsx) and the preview document (preview-frame.tsx). Messages go only between
 * this origin's editor and its own preview frame; each side checks the origin and the sender.
 */
import type {
  PhotoAccentFailed,
  PhotoAccentValues,
  PublicProfile,
  PublicStudio,
} from '@tipme/contracts';
import type { PaymentMode } from '@/lib/payment-mode';

export const PREVIEW_READY = 'tipme:studio-preview:ready';
export const PREVIEW_SHOW = 'tipme:studio-preview:show';
/** The design check's spots, marked on the page (design 2026-12-01-studio-check-spots). */
export const PREVIEW_MARKS = 'tipme:studio-preview:marks';
/** "Show me": scroll to one spot and draw attention to it. */
export const PREVIEW_GO = 'tipme:studio-preview:go';
/** The frame's answer to a "Show me": the spot, its block standing in, or not drawn. */
export const PREVIEW_SHOWN = 'tipme:studio-preview:shown';

export type SpotFound = 'spot' | 'block' | 'none';

/**
 * A spot on the page a design-check finding points at, numbered as the Check tab lists it: a
 * block, a gallery photo in it, the cover or the name.
 */
export interface PreviewSpot {
  n: number;
  block?: string;
  image?: string;
  area?: 'cover' | 'name';
}

export interface PreviewPayload {
  /** The draft, as the editor holds it; the frame resolves it again before drawing. */
  document: unknown;
  profile: PublicProfile;
  images: PublicStudio['images'];
  photoAccent: PhotoAccentValues | PhotoAccentFailed | null;
  paymentMode: PaymentMode;
  /**
   * Style sheets to load before the draft uses them (templates design §13: the Templates section
   * preloads Creator's and Professional's, so applying a template never waits on a sheet). The
   * frame loads only ids it knows.
   */
  preload?: string[];
}

export type PreviewMessage =
  | { type: typeof PREVIEW_READY }
  | { type: typeof PREVIEW_SHOW; payload: PreviewPayload }
  /** `scale` is the frame's: the markers keep their size on screen at any preview size. */
  | { type: typeof PREVIEW_MARKS; spots: PreviewSpot[]; scale: number }
  | { type: typeof PREVIEW_GO; spot: PreviewSpot }
  | { type: typeof PREVIEW_SHOWN; spot: PreviewSpot; found: SpotFound };

export const marksMessage = (
  spots: PreviewSpot[],
  scale: number,
): PreviewMessage => ({ type: PREVIEW_MARKS, spots, scale });

export const goMessage = (spot: PreviewSpot): PreviewMessage => ({
  type: PREVIEW_GO,
  spot,
});

export const shownMessage = (
  spot: PreviewSpot,
  found: SpotFound,
): PreviewMessage => ({ type: PREVIEW_SHOWN, spot, found });

/** The first match the page draws (Signboard draws its first section twice, one hidden). */
function drawn(els: Iterable<Element>): Element | null {
  for (const el of els) if (el.getClientRects().length > 0) return el;
  return null;
}

const dataOf = (el: Element) => (el as HTMLElement).dataset;

/**
 * Where a spot is in the preview document. Blocks and gallery photos carry `data-spot-*` only in
 * the preview (the renderer's `spots` prop; the public page has none), and are found by comparing
 * those values, never by putting an id into a selector. The cover and the name are the renderer's
 * own (a Stage or Horizon hero is their cover; Classic's name is today's). A gallery photo the
 * page doesn't draw falls back to its block (`found: 'block'`); null when neither is drawn.
 */
export function findSpot(
  root: ParentNode,
  spot: PreviewSpot,
): { el: Element; found: 'spot' | 'block' } | null {
  if (spot.area) {
    const el = drawn(
      root.querySelectorAll(
        spot.area === 'name'
          ? '#studio-name, #profile-name'
          : '.studio-hero, .studio-cover',
      ),
    );
    return el ? { el, found: 'spot' } : null;
  }
  const blocks = [...root.querySelectorAll('[data-spot-block]')].filter(
    (el) => dataOf(el).spotBlock === spot.block,
  );
  if (spot.image) {
    const photo = drawn(
      blocks.flatMap((b) =>
        [...b.querySelectorAll('[data-spot-image]')].filter(
          (el) => dataOf(el).spotImage === spot.image,
        ),
      ),
    );
    if (photo) return { el: photo, found: 'spot' };
    const block = drawn(blocks);
    return block ? { el: block, found: 'block' } : null;
  }
  const block = drawn(blocks);
  return block ? { el: block, found: 'spot' } : null;
}

const isObject = (v: unknown): v is Record<string, unknown> =>
  typeof v === 'object' && v !== null;
const optionalString = (v: unknown) => v === undefined || typeof v === 'string';

/** A spot as the editor sends it: a whole number ≥ 1, and a block (maybe a photo) or an area. */
export function isPreviewSpot(v: unknown): v is PreviewSpot {
  if (!isObject(v)) return false;
  const { n, block, image, area } = v;
  if (typeof n !== 'number' || !Number.isInteger(n) || n < 1) return false;
  if (!optionalString(block) || !optionalString(image)) return false;
  if (area !== undefined && area !== 'cover' && area !== 'name') return false;
  if (area === undefined && typeof block !== 'string') return false;
  return true;
}

export const isPreviewMessage = (data: unknown): data is PreviewMessage => {
  if (!isObject(data)) return false;
  switch (data['type']) {
    case PREVIEW_READY:
      return true;
    case PREVIEW_SHOW:
      return isObject(data['payload']);
    case PREVIEW_MARKS: {
      const { spots, scale } = data;
      return (
        Array.isArray(spots) &&
        spots.every(isPreviewSpot) &&
        typeof scale === 'number' &&
        Number.isFinite(scale) &&
        scale > 0
      );
    }
    case PREVIEW_GO:
      return isPreviewSpot(data['spot']);
    case PREVIEW_SHOWN:
      return (
        isPreviewSpot(data['spot']) &&
        (data['found'] === 'spot' ||
          data['found'] === 'block' ||
          data['found'] === 'none')
      );
    default:
      return false;
  }
};
