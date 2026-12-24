import {
  COVER_ANIMATIONS,
  COVER_DESIGNS,
  STUDIO_FREE_STYLES,
  STUDIO_STYLES,
  parseVideoLink,
  type StudioBlock,
  type StudioCoverType,
  type StudioDocument,
  type StudioDraftCover,
  type StudioStyleId,
} from '@tipme/contracts';
import {
  accentHeading,
  coverHasPhoto,
  COVER_LABEL,
  MODE_LABEL,
} from '../app/dashboard/studio/style-tab-model.ts';
import {
  publishFailureWords,
  type PublishFailure,
  type SaveState,
} from '../app/dashboard/studio/studio-editor-model.ts';
import type { FixField } from '../app/dashboard/studio/blocks-model.ts';
import type { CoverDraft } from './cover-choice.ts';

// Design my page's words and groups as pure functions (approved on the review board, 24 Dec 2026).
// Relative imports only: node --test reads this file. The draft, the check and what Pro includes
// are the editor's own (app/dashboard/studio); nothing here decides them.

export const PARTS = [
  { key: 'look', label: 'Look' },
  { key: 'cover', label: 'Cover' },
  { key: 'blocks', label: 'Blocks' },
  { key: 'check', label: 'Check' },
] as const;
export type Part = (typeof PARTS)[number]['key'];

/** The line under the preview: whether people see this yet. */
export function statusWords(now: {
  save: SaveState;
  /** False before the first publish, true when the draft differs, 'same' when it doesn't. */
  changed: boolean;
  previewing: boolean;
  live: boolean;
  /** Pro ended, and the published design needs it. */
  lapsed: boolean;
}): string {
  if (now.previewing) return 'Trying a Pro style. Not saved';
  if (now.save === 'failed') return 'Not saved';
  if (now.save !== 'saved') return 'Saving…';
  if (now.changed) return 'Saved. Not published yet';
  if (now.lapsed) return 'Your design, for when Pro is back';
  return now.live
    ? 'This is what people see now'
    : 'This is what people will see when your page is live';
}

/** Under "Style": how many are free, or what the chosen one is like. */
export const styleLine = (plan: 'free' | 'pro', style: StudioStyleId) =>
  plan === 'pro'
    ? STUDIO_STYLES[style].mood
    : `${STUDIO_FREE_STYLES.length} are free. Try any of them on your page.`;

type Design = (typeof COVER_DESIGNS)[number];
/** The covers drawn with hearts; the rest are pictures. */
const HEARTS = ['scattered', 'large', 'dark', 'outline', 'ripple', 'rising'];
export const HEART_COVERS: readonly Design[] = COVER_DESIGNS.filter((d) =>
  HEARTS.includes(d.id),
);
export const PICTURE_COVERS: readonly Design[] = COVER_DESIGNS.filter(
  (d) => !HEARTS.includes(d.id),
);
/** Pictures shown before "Show all". */
export const PICTURES_FIRST = 8;

/**
 * Which cover is chosen, as a tile's key: the draft's Gradient or Plain, the photo (it covers any
 * of TipMe's own), a moving cover, a picture, or TipMe's own pick.
 */
export function coverKey(
  cover: StudioCoverType,
  chosen: CoverDraft,
  photo: boolean,
): string {
  if (cover !== 'yours') return cover;
  if (photo) return 'photo';
  if (chosen.animation) return `moving:${chosen.animation}`;
  return chosen.design ? `design:${chosen.design}` : 'auto';
}

const coverName = (chosen: CoverDraft): string =>
  (chosen.animation
    ? COVER_ANIMATIONS.find((a) => a.id === chosen.animation)?.name
    : COVER_DESIGNS.find((d) => d.id === chosen.design)?.name) ??
  'TipMe’s pick';

/** What to say once one of TipMe's own covers is saved: only that it shows when it does. */
export function coverSaid(
  chosen: CoverDraft,
  now: { photo: boolean; publishedCover: StudioCoverType; live: boolean },
): string {
  const name = coverName(chosen);
  if (now.photo) return `${name} chosen. Publish to replace your photo.`;
  if (now.publishedCover !== 'yours')
    return `${name} chosen. Publish to show it.`;
  return now.live ? `${name} is on your page now.` : `${name} saved.`;
}

const free = COVER_ANIMATIONS.filter((a) => !a.pro).map((a) => a.name);
const FREE_MOVING = (last: string) =>
  `${free.slice(0, -1).join(', ')} ${last} ${free.at(-1)}`;

export const movingLocked = (name: string) =>
  `${name} comes with Pro. ${FREE_MOVING('and')} are free.`;

/** Under the moving covers, while one is chosen on Free. Pro chooses how it plays instead. */
export function movingHint(
  animation: string | null | undefined,
  plan: 'free' | 'pro',
): string | null {
  const one = COVER_ANIMATIONS.find((a) => a.id === animation);
  if (!one || plan === 'pro') return null;
  return one.pro
    ? `${one.name} shows as a still picture on Free. ${FREE_MOVING('or')} would play.`
    : 'On Free it plays once when your page opens.';
}

type Kind = Exclude<StudioBlock['kind'], 'supporters'>;
const KIND: Record<Kind, { hint: string; add: string }> = {
  text: { hint: 'A heading or a few lines', add: 'Add text' },
  quote: { hint: 'Something someone said', add: 'Add a quote' },
  photo: { hint: 'One photo with a caption', add: 'Add a photo' },
  gallery: { hint: 'A few photos together', add: 'Add a gallery' },
  video: { hint: 'YouTube, TikTok or Audiomack', add: 'Add a video' },
  services: { hint: 'What you do, with prices', add: 'Add services' },
  events: { hint: 'Dates people can come to', add: 'Add events' },
};
export const kindHint = (kind: StudioBlock['kind']) =>
  kind in KIND ? KIND[kind as Kind].hint : '';
export const addTitle = (kind: StudioBlock['kind']) =>
  kind in KIND ? KIND[kind as Kind].add : 'Add a block';

/** A block's name in the list: a heading is called a heading. */
export const blockName = (block: StudioBlock, label: string) =>
  block.kind === 'text' && block.variant === 'heading' ? 'Heading' : label;

/** What the list says of a block. Words are given whole: the row ends them with "…" itself. */
export const blockWords = (block: StudioBlock, summary: string) =>
  (block.kind === 'text' || block.kind === 'quote') && block.text
    ? block.text.split('\n')[0]!
    : summary;

/**
 * Why a block can't be kept as it is, and the field to go to; null when it can. The design check
 * asks the same before publishing: this asks while the form is still open.
 */
export function blockProblem(
  block: StudioBlock,
): { field: FixField | null; words: string } | null {
  switch (block.kind) {
    case 'text':
    case 'quote':
      return block.text
        ? null
        : { field: 'text', words: 'Write a few words first.' };
    case 'photo':
      if (!block.imageId)
        return { field: 'photo', words: 'Choose a photo first.' };
      return block.alt || block.decorative
        ? null
        : { field: 'alt', words: 'Say what the photo shows.' };
    case 'gallery':
      return block.images.length
        ? null
        : { field: null, words: 'Add a photo first.' };
    case 'video':
      return parseVideoLink(block.url)
        ? null
        : { field: 'link', words: 'Add a link to one video first.' };
    case 'services':
      return block.items.length
        ? null
        : { field: null, words: 'Add a service first.' };
    case 'events':
      return block.items.length
        ? null
        : { field: null, words: 'Add an event first.' };
    default:
      return null;
  }
}

/** The publish sheet's three lines: "Horizon, lagoon, auto", the cover and how many blocks. */
export function publishLines(
  doc: StudioDocument,
  chosen: CoverDraft,
  draftCover: StudioDraftCover,
  livePhoto: boolean,
): { look: string; cover: string; blocks: string } {
  const photo = coverHasPhoto(draftCover, livePhoto);
  return {
    look: `${STUDIO_STYLES[doc.style].name}, ${accentHeading(doc)}, ${MODE_LABEL[doc.mode]}`,
    cover:
      doc.cover !== 'yours'
        ? COVER_LABEL[doc.cover]
        : photo
          ? draftCover
            ? 'Your new photo'
            : 'Your photo'
          : coverName(chosen),
    blocks: String(doc.blocks.length),
  };
}

/** Why it wasn't published, without a name this screen doesn't use. */
export const failureWords = (
  reason: PublishFailure,
  canPublish: boolean,
  unsaved: boolean,
): string =>
  reason === 'unavailable'
    ? 'Publishing isn’t open right now. Your design is kept.'
    : publishFailureWords(reason, canPublish, unsaved).replace(
        'This draft',
        'This design',
      );

/** What passes, in plain words: the page's weight is said as what it means. */
export const passingLine = (words: string) =>
  words.startsWith('Page weight:') ? 'Loads fast on phones' : words;

/** The preview's screen for the room it has (CSS px, the border aside), in whole pixels. */
export function studioScreen(
  room: number,
  wide: boolean,
): { w: number; h: number } {
  return {
    w: Math.max(240, Math.min(342, Math.floor(room) - 18)),
    h: wide ? 622 : 322,
  };
}
