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
/**
 * A photo the person chose on the preview's cover (spec 2026-12-07-studio-cover-upload §4.4): the
 * File itself (a structured clone). The frame holds a real file input over the cover box, since
 * iPhone Safari opens a chooser only inside the person's own tap, never for a message; the editor
 * opens its cover picker on the file.
 */
export const PREVIEW_COVER_FILE = 'tipme:studio-preview:cover-file';
/**
 * Typed in place on the preview (the poster Studio, behind the dashboard_poster switch): the
 * frame lays its own fields over the name, what you do, the bio and the amounts, and posts what
 * was typed when the person leaves one. The editor saves it with Settings' rules.
 */
export const PREVIEW_EDIT = 'tipme:studio-preview:edit';
/** A press on an amount a Free page can't choose: the editor says why. */
export const PREVIEW_EDIT_LOCKED = 'tipme:studio-preview:edit-locked';

export type EditField = 'displayName' | 'role' | 'bio' | 'amount';
const EDIT_FIELDS: readonly EditField[] = [
  'displayName',
  'role',
  'bio',
  'amount',
];
/** Longer than any field takes (the bio's 280): the editor trims; this only refuses junk. */
const EDIT_TEXT_MAX = 5000;

/**
 * Where each field is on the page, by the renderer's own classes: Classic draws today's identity,
 * the other styles parts.tsx's; every tip form draws its amounts as radio inputs.
 */
export const EDIT_TARGETS: Record<EditField, string> = {
  displayName: '#studio-name, #profile-name',
  role: '.studio-meta__role, .studio-kicker, .profile-role',
  bio: '.studio-bio, .profile-bio',
  amount: '.amount-options input[type="radio"]:not([value="other"])',
};

/** What an empty what-you-do or bio says on the page while the Studio edits it. */
export const EDIT_PLACEHOLDERS = {
  role: 'What you do',
  bio: 'Add a short bio',
} as const;
export type TextField = Exclude<EditField, 'amount'>;
/** The field being typed in on the preview, and what it holds so far. */
export type Typing = { field: TextField; text: string } | null;

/**
 * The profile the preview draws while the Studio edits it in place (reference #/studio: the text
 * itself is edited, nothing is laid over the page). What is being typed shows as you go, and an
 * empty what-you-do or bio is drawn as its placeholder, in its own line, so its field takes that
 * line's box and never sits on the handle or the Tip line. A hidden bio gets none. `placeholders`
 * names the lines that show a placeholder, not the person's text.
 */
export function editedProfile<
  P extends { displayName: string; role?: string; bio?: string },
>(
  profile: P,
  edit: { bioHidden: boolean },
  typing: Typing,
): { profile: P; placeholders: ('role' | 'bio')[] } {
  const now = (field: TextField) =>
    typing?.field === field ? typing.text : (profile[field] ?? '');
  const name = now('displayName');
  const drawn: P = {
    ...profile,
    displayName: name.trim() ? name : profile.displayName,
  };
  const placeholders: ('role' | 'bio')[] = [];
  for (const field of ['role', 'bio'] as const) {
    if (field === 'bio' && edit.bioHidden) continue;
    const text = now(field);
    if (text.trim()) drawn[field] = text as P[typeof field];
    else {
      drawn[field] = EDIT_PLACEHOLDERS[field] as P[typeof field];
      placeholders.push(field);
    }
  }
  return { profile: drawn, placeholders };
}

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
  /**
   * The editor can change the cover from the preview (an editable draft): the frame puts its file
   * input over the cover box. Absent, the preview is a picture only.
   */
  changeCover?: boolean;
  /**
   * The editor types in place on the preview: the frame lays its fields over the name, what you
   * do, the bio and the amounts (`amounts` false: a press on one says it's Pro). `bioHidden`: the
   * page hides the bio, so there is none to type on. Absent, the preview is a picture only.
   */
  edit?: { amounts: boolean; bioHidden: boolean };
}

export type PreviewMessage =
  | { type: typeof PREVIEW_READY }
  | { type: typeof PREVIEW_SHOW; payload: PreviewPayload }
  /** `scale` is the frame's: the markers keep their size on screen at any preview size. */
  | { type: typeof PREVIEW_MARKS; spots: PreviewSpot[]; scale: number }
  | { type: typeof PREVIEW_GO; spot: PreviewSpot }
  | { type: typeof PREVIEW_SHOWN; spot: PreviewSpot; found: SpotFound }
  | { type: typeof PREVIEW_COVER_FILE; file: File }
  | {
      type: typeof PREVIEW_EDIT;
      field: EditField;
      text: string;
      index?: number;
    }
  | { type: typeof PREVIEW_EDIT_LOCKED; field: 'amount' };

export const editMessage = (
  field: EditField,
  text: string,
  index?: number,
): PreviewMessage =>
  index === undefined
    ? { type: PREVIEW_EDIT, field, text }
    : { type: PREVIEW_EDIT, field, text, index };

export const lockedMessage = (): PreviewMessage => ({
  type: PREVIEW_EDIT_LOCKED,
  field: 'amount',
});

/** Whether the frame lays its edit fields: only when the editor asked for them. */
export const showsEdit = (payload: { edit?: unknown } | null): boolean =>
  typeof payload?.edit === 'object' && payload.edit !== null;

export type EditFromFrame =
  { field: EditField; text: string; index?: number } | { locked: true };

/** The editor's side: an edit from its own frame, on its own origin; null for anything else. */
export function editFrom(
  event: { source: unknown; origin: string; data: unknown },
  frame: unknown,
  origin: string,
): EditFromFrame | null {
  if (!frame || event.source !== frame || event.origin !== origin) return null;
  const data = event.data;
  if (!isPreviewMessage(data)) return null;
  if (data.type === PREVIEW_EDIT_LOCKED) return { locked: true };
  if (data.type !== PREVIEW_EDIT) return null;
  return data.index === undefined
    ? { field: data.field, text: data.text }
    : { field: data.field, text: data.text, index: data.index };
}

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

export const coverFileMessage = (file: File): PreviewMessage => ({
  type: PREVIEW_COVER_FILE,
  file,
});

/** Whether the frame shows its cover file input: only when the editor asked for it. */
export const showsCoverChange = (payload: PreviewPayload | null): boolean =>
  payload?.changeCover === true;

const isFile = (v: unknown): v is File =>
  typeof File !== 'undefined' && v instanceof File;

/**
 * The editor's side: a file from its own frame (`frame`, the frame's window), on its own origin,
 * that is a File; null for anything else.
 */
export function coverFileFrom(
  event: { source: unknown; origin: string; data: unknown },
  frame: unknown,
  origin: string,
): File | null {
  if (!frame || event.source !== frame || event.origin !== origin) return null;
  const data = event.data;
  return isPreviewMessage(data) && data.type === PREVIEW_COVER_FILE
    ? data.file
    : null;
}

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
    case PREVIEW_COVER_FILE:
      return isFile(data['file']);
    case PREVIEW_EDIT: {
      const { field, text, index } = data;
      if (!EDIT_FIELDS.includes(field as EditField)) return false;
      if (typeof text !== 'string' || text.length > EDIT_TEXT_MAX) return false;
      const isIndex =
        typeof index === 'number' && Number.isInteger(index) && index >= 0;
      return field === 'amount' ? isIndex : index === undefined;
    }
    case PREVIEW_EDIT_LOCKED:
      return data['field'] === 'amount';
    default:
      return false;
  }
};
