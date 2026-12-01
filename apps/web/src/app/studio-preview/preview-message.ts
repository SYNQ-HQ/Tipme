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
}

export type PreviewMessage =
  | { type: typeof PREVIEW_READY }
  | { type: typeof PREVIEW_SHOW; payload: PreviewPayload }
  /** `scale` is the frame's: the markers keep their size on screen at any preview size. */
  | { type: typeof PREVIEW_MARKS; spots: PreviewSpot[]; scale: number }
  | { type: typeof PREVIEW_GO; spot: PreviewSpot };

export const marksMessage = (
  spots: PreviewSpot[],
  scale: number,
): PreviewMessage => ({ type: PREVIEW_MARKS, spots, scale });

export const goMessage = (spot: PreviewSpot): PreviewMessage => ({
  type: PREVIEW_GO,
  spot,
});

/**
 * Where a spot is in the preview document. Blocks and gallery photos carry `data-spot-*` only in
 * the preview (the renderer's `spots` prop; the public page has none); the cover and the name are
 * the renderer's own (a Stage or Horizon hero is their cover; Classic's name is today's). Ids are the schema's: [a-z0-9]{8}
 * and UUIDs, so they need no escaping.
 */
export function spotSelector(spot: PreviewSpot): string {
  if (spot.area === 'name') return '#studio-name, #profile-name';
  if (spot.area === 'cover') return '.studio-hero, .studio-cover';
  const block = `[data-spot-block="${spot.block ?? ''}"]`;
  return spot.image ? `${block} [data-spot-image="${spot.image}"]` : block;
}

const isObject = (v: unknown): v is Record<string, unknown> =>
  typeof v === 'object' && v !== null;

export const isPreviewMessage = (data: unknown): data is PreviewMessage => {
  if (!isObject(data)) return false;
  switch (data['type']) {
    case PREVIEW_READY:
      return true;
    case PREVIEW_SHOW:
      return isObject(data['payload']);
    case PREVIEW_MARKS:
      return Array.isArray(data['spots']) && typeof data['scale'] === 'number';
    case PREVIEW_GO:
      return isObject(data['spot']);
    default:
      return false;
  }
};
