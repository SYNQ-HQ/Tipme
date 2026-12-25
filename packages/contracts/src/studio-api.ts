/**
 * Page Studio over the API (plan Task 7): what the editor saves and reads, and how photo files are
 * named. The routes answer 404 while Page Studio is switched off.
 */
import { z } from 'zod';
import {
  COVER_RENDITION_WIDTHS,
  COVER_TALL_WIDTHS,
  type CoverRenditionWidth,
  type CoverTallWidth,
  type CoverMotion,
} from './covers.js';
import type { StudioCheckContext, StudioCheckResult } from './studio-check.js';
import {
  studioDocumentSchema,
  type StudioDocument,
} from './studio-document.js';
import type {
  PhotoAccentFailed,
  PhotoAccentValues,
} from './studio-photo-accent.js';

/**
 * What the editor may do. Every page edits since the editor moved to v2 (plan ruling R1, PR 4a):
 * Free saves and publishes the free styles, and the server's own rules (§11) refuse the rest.
 * `'preview'` and `'lapsed'` are retired (§5.4).
 */
export type StudioAccess = 'edit';

/** One of the page's Studio photos, as the editor shows it. `path` + `/<shape>-<width>` is a file. */
export interface StudioImage {
  imageId: string;
  path: string;
  width: number;
  height: number;
  focalX: number;
  focalY: number;
}

/**
 * `GET /v1/me/studio`, and the answer to every Studio write. The draft is always v2: a draft the
 * old editor stored as v1 reads through `resolveStudio` (the §7.1 migration), so the editor and
 * the check see what publishing would store.
 */
export interface MyStudio {
  draft: StudioDocument;
  published: StudioDocument | null;
  /** Bumped by every save: a save must name the revision it was based on. */
  rev: number;
  publishedAt: string | null;
  /** The v3 design check of the draft with the server's facts; the editor shows this one. */
  check: StudioCheckResult;
  /** Those facts, so the editor's own instant check agrees with the server's. */
  context: StudioCheckContext;
  images: StudioImage[];
  access: StudioAccess;
  /** The page's plan now. Free saves and publishes free styles (§11). */
  plan: 'free' | 'pro';
  /**
   * "From your photo" (§6), for the current profile photo: its values, or the curated accent it
   * fell back to (the editor says so with `photoAccentNotice`). Null with no photo, or before one
   * has been computed; the page then uses the style's default accent.
   */
  photoAccent: PhotoAccentValues | PhotoAccentFailed | null;
  /**
   * How the uploaded cover's phone crop was made (addendum 28 Nov 2026, A4): `framed` when the
   * person framed it at upload, `automatic` for the middle crop cut from the band. Null unless
   * the page has an uploaded cover. The Style tab's framing nudge reads it; owner-only.
   * Describes the cover Publish would show: the draft cover's when there is one (spec
   * 2026-12-07-studio-cover-upload §4.2), as `context.coverKind` does.
   */
  coverFraming: 'framed' | 'automatic' | null;
  /**
   * The cover chosen in Studio and not yet published (spec 2026-12-07-studio-cover-upload §4.1):
   * a new photo, whose files are at `/v1/me/studio-cover/<version>/<file>` (`STUDIO_COVER_FILES`),
   * the live photo's removal, or one of TipMe's own covers (owner, 24 Dec 2026: these wait for
   * Publish too, and a live photo goes with it). Null when Publish leaves the live cover as it is. Owner-only,
   * and a change to publish on its own.
   */
  draftCover: StudioDraftCover;
  /**
   * When the live cover photo was last set or removed (in Settings, by staff, or by a publish),
   * ISO; null if the page never had one. Later than `draftCover.createdAt`: the live cover changed
   * after the person chose the draft one, and the editor says so.
   */
  liveCoverChangedAt: string | null;
}

/**
 * `MyStudio.draftCover`. `createdAt` (ISO) is when the person chose it. A new photo lists the
 * renditions it has, narrowest first, as the live cover does (`ResolvedCover`): `wide-<w>` for each
 * of `widths` and `tall-<w>` for each of `tallWidths`. A cut that failed under load stores fewer,
 * or none (the band alone), and the editor asks only for what is listed.
 */
export type StudioDraftCover =
  | {
      action: 'replace';
      version: number;
      phoneFramed: boolean;
      createdAt: string;
      widths: CoverRenditionWidth[];
      tallWidths: CoverTallWidth[];
    }
  | { action: 'remove'; createdAt: string }
  | { action: 'design'; choice: DraftCoverChoice; createdAt: string }
  | null;

/** One of TipMe's own covers, or TipMe's pick (both null), as `MyProfile.coverChoice` names it. */
export interface DraftCoverChoice {
  design: string | null;
  colour: string | null;
  animation: string | null;
  motion: CoverMotion | null;
}

/**
 * The files of a draft cover the owner's preview may ask for: the band, and the renditions at
 * the live cover's sizes (`COVER_RENDITION_WIDTHS` wide, `COVER_TALL_WIDTHS` tall).
 */
export const STUDIO_COVER_FILES = [
  'band',
  ...COVER_RENDITION_WIDTHS.map((width) => `wide-${width}` as const),
  ...COVER_TALL_WIDTHS.map((width) => `tall-${width}` as const),
] as const;
export type StudioCoverFile = (typeof STUDIO_COVER_FILES)[number];

/** `tall-720` → its shape and width, `band` → the band; anything else → null. */
export function studioCoverFileName(
  file: string,
): { shape: 'band' } | { shape: 'wide' | 'tall'; width: number } | null {
  if (!(STUDIO_COVER_FILES as readonly string[]).includes(file)) return null;
  if (file === 'band') return { shape: 'band' };
  const [shape, width] = file.split('-');
  return { shape: shape as 'wide' | 'tall', width: Number(width) };
}

/**
 * `PUT /v1/me/studio/draft`. Saving never needs a passing check; publishing does. v2 only since
 * the editor moved to v2 (ruling R1): a v1 document is refused as invalid. The Free and Pro draft
 * rules (§11) are the server's.
 */
export const studioDraftSchema = z.strictObject({
  rev: z.number().int().min(0),
  draft: studioDocumentSchema,
});
export type StudioDraftRequest = {
  rev: number;
  draft: StudioDocument;
};

/** `POST /v1/me/studio/publish`. There is no "publish anyway" (owner ruling 12). */
export const studioPublishSchema = z.strictObject({
  rev: z.number().int().min(0),
});
export type StudioPublishRequest = z.infer<typeof studioPublishSchema>;

/** `PUT /v1/me/studio/images/:imageId/focus`: the point every crop keeps in view. */
export const studioFocusSchema = z.strictObject({
  focalX: z.number().int().min(0).max(100),
  focalY: z.number().int().min(0).max(100),
});
export type StudioFocusRequest = z.infer<typeof studioFocusSchema>;

/** The crops TipMe makes of each photo; `strip` is a row background. */
export const STUDIO_IMAGE_SHAPES = ['square', 'wide', 'tall', 'strip'] as const;
export type StudioImageShape = (typeof STUDIO_IMAGE_SHAPES)[number];
/** Each crop at these widths, never wider than the photo allows. */
export const STUDIO_IMAGE_WIDTHS = [480, 960, 1440] as const;

/** `square-960` → its shape and width; anything else (a master, a path) → null. */
export function studioImageFileName(file: string): {
  shape: StudioImageShape;
  width: (typeof STUDIO_IMAGE_WIDTHS)[number];
} | null {
  const m = /^(square|wide|tall|strip)-(480|960|1440)$/.exec(file);
  return m
    ? {
        shape: m[1] as StudioImageShape,
        width: Number(m[2]) as (typeof STUDIO_IMAGE_WIDTHS)[number],
      }
    : null;
}
