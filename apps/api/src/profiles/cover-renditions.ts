import {
  COVER_RENDITION_WIDTHS,
  COVER_SIZE,
  COVER_TALL_WIDTHS,
  type CoverFrames,
  type CoverRenditionWidth,
  type CoverTallWidth,
  type FrameRect,
} from '@tipme/contracts';
import sharp, { type Sharp, type SharpOptions } from 'sharp';
import { CodedHttpException } from '../http/coded.exception.js';
import { decodeUpload, reencodeTo } from './image-upload.js';

// Page covers: 2240×600, twice the widest the standard page shows. The safeguards every upload
// gets are in image-upload.ts.
export const toCover = reencodeTo(COVER_SIZE.width, COVER_SIZE.height);

/**
 * Quality for the smaller copies. Lower than the full cover's 80: at these sizes the difference
 * is not visible, and the 640 copy is the largest paint on a phone in the Studio styles Stage and
 * Horizon (spec 2026-11-17 §9.9: under 2 s at 4× CPU on Fast 3G). Measured on a generated photo:
 * apps/api/test/cover-renditions.test.mjs prints the sizes.
 */
const RENDITION_QUALITY = 75;

/**
 * WebP effort for the framed tall crops: one step above sharp's default. Measured on the generated
 * 3200×2400 photo (cover-renditions.test.mjs prints it), the 960 copy is 51 KB at 4 and 45 KB at
 * 5, for about 40 ms more; it is what a 3× phone fetches as its largest paint.
 */
const TALL_EFFORT = 5;

/** The rendition step, injectable so a test can make it fail (cover.controller.ts). */
export const COVER_RENDITIONS = Symbol('COVER_RENDITIONS');
/** The framed cut (`framedCoverOf`), injectable for the same reason. */
export const COVER_FRAMING = Symbol('COVER_FRAMING');

export type CoverRendition =
  | { shape: 'wide'; width: CoverRenditionWidth; webp: Buffer }
  | { shape: 'tall'; width: CoverTallWidth; webp: Buffer };

/**
 * The tall crop's region of a source: what the phone hero of Stage and Horizon already shows with
 * `object-fit: cover; object-position: 50% 33%` in a 4:5 box (about 390×488 CSS px). As large as
 * fits at 4:5, so a band wider than that keeps its full height (a 2240×600 cover: 480×600 at x=880),
 * and an image taller than that keeps its full width. The offsets follow object-position: the spare
 * width × 50%, the spare height × 33%.
 */
export function tallCropRegion(
  width: number,
  height: number,
): { left: number; top: number; width: number; height: number } {
  const w = Math.min(width, Math.round(height * 0.8));
  const h = Math.min(height, Math.round(w * 1.25));
  return {
    left: Math.round((width - w) * 0.5),
    top: Math.round((height - h) * 0.33),
    width: w,
    height: h,
  };
}

/** The tall widths a crop this wide can give without upscaling (a width wider is skipped). */
export const tallCropWidths = (cropWidth: number): CoverTallWidth[] =>
  COVER_TALL_WIDTHS.filter((w) => w <= cropWidth);

/**
 * The cover at each of `COVER_RENDITION_WIDTHS` narrower than itself, same shape, and its tall crop
 * (`tallCropRegion`) at each of `tallCropWidths`, from the stored WebP (already re-encoded and
 * metadata-free, so these carry none either). Never upscaled: a width at or above the cover's own,
 * or wider than the crop, is skipped. `tall: false` makes the wide copies only, for a framed upload
 * whose tall crops `framedCoverOf` cut from the original. The caller holds a re-encoding slot
 * (`withSlot`).
 */
export async function coverRenditionsOf(
  cover: Buffer,
  options: { tall?: boolean } = {},
): Promise<CoverRendition[]> {
  const image = sharp(cover, { failOn: 'error' }).timeout({ seconds: 5 });
  const { width = 0, height = 0, format } = await image.metadata();
  if (format !== 'webp' || !width || !height)
    throw new Error('not a stored cover');
  const out: CoverRendition[] = [];
  for (const target of COVER_RENDITION_WIDTHS) {
    if (target >= width) continue;
    out.push({
      shape: 'wide',
      width: target,
      webp: await sharp(cover)
        .timeout({ seconds: 5 })
        .resize(target, Math.round((target * height) / width), { fit: 'fill' })
        .webp({ quality: RENDITION_QUALITY })
        .toBuffer(),
    });
  }
  if (options.tall === false) return out;
  const region = tallCropRegion(width, height);
  for (const target of tallCropWidths(region.width)) {
    // At the crop's own width this is a cut alone, no resampling: the very pixels shown today.
    const crop = sharp(cover).timeout({ seconds: 5 }).extract(region);
    out.push({
      shape: 'tall',
      width: target,
      webp: await (
        target === region.width
          ? crop
          : crop.resize(target, Math.round(target * 1.25), { fit: 'fill' })
      )
        .webp({ quality: RENDITION_QUALITY })
        .toBuffer(),
    });
  }
  return out;
}

/** How far a region's shape may be from its target, in pixels of the upright picture (A3). */
const SHAPE_TOLERANCE = 0.01;
const TALL_ASPECT = 4 / 5;
const WIDE_ASPECT = COVER_SIZE.width / COVER_SIZE.height;

/** A region in pixels of a `width` × `height` picture, kept inside it; null if it has no area. */
function pixelRegion(
  rect: FrameRect,
  width: number,
  height: number,
): { left: number; top: number; width: number; height: number } | null {
  const left = Math.min(width - 1, Math.max(0, Math.round(rect.x * width)));
  const top = Math.min(height - 1, Math.max(0, Math.round(rect.y * height)));
  const w = Math.min(width - left, Math.round(rect.w * width));
  const h = Math.min(height - top, Math.round(rect.h * height));
  return w > 0 && h > 0 ? { left, top, width: w, height: h } : null;
}

const shaped = (
  region: { width: number; height: number } | null,
  aspect: number,
): region is { left: number; top: number; width: number; height: number } =>
  region !== null &&
  Math.abs(region.width / region.height / aspect - 1) <= SHAPE_TOLERANCE;

/**
 * A framed upload (addendum 28 Nov 2026, A3): the whole picture, with the wide and "On phones"
 * regions the person chose. One decode (the upload safeguards of `decodeUpload`), then both crops
 * from the upright original: the wide cover at 2240×600 (q80, as `toCover`), and the tall crop at
 * 480 always and at 720 and 960 only when the region is at least that wide (q75, as renditions).
 * Each region's shape is checked in pixels before anything is cut: 400 VALIDATION_FAILED when the
 * wide one is not 2240:600 or the tall one not 4:5, within 1%. An undecodable file is 400
 * INVALID_IMAGE (`decodeUpload`); a failure while cutting is a plain error. Nothing is kept of the
 * original.
 * The caller holds a re-encoding slot (`withSlot`).
 */
export async function framedCoverOf(
  upload: Buffer,
  frames: CoverFrames,
  /** The cutting pipeline; a test passes one that fails, as a timeout under load would. */
  cut: (
    pixels: Buffer,
    options: SharpOptions,
  ) => Pick<Sharp, 'timeout'> = sharp,
): Promise<{ webp: Buffer; tall: CoverRendition[] }> {
  const { pixels, width, height, channels } = await decodeUpload(upload);
  const wide = pixelRegion(frames.wide, width, height);
  const tallRegion = pixelRegion(frames.tall, width, height);
  if (!shaped(wide, WIDE_ASPECT) || !shaped(tallRegion, TALL_ASPECT))
    throw new CodedHttpException(400, 'VALIDATION_FAILED');
  // A failure from here on (a timeout under load, say) is the photo's cut failing, not a bad
  // photo: it is thrown as it is, never as a coded 400, so the controller saves the cover with
  // the automatic crop instead (A3). Only `decodeUpload` says INVALID_IMAGE.
  const from = () =>
    cut(pixels, { raw: { width, height, channels } }).timeout({
      seconds: 5,
    });
  const webp = await from()
    .extract(wide)
    .resize(COVER_SIZE.width, COVER_SIZE.height, { fit: 'fill' })
    .webp({ quality: 80 })
    .toBuffer();
  const tall: CoverRendition[] = [];
  for (const target of COVER_TALL_WIDTHS) {
    // 480 always (a small original is stretched to it, as `toCover` stretches a small band);
    // wider only where the region has the pixels.
    if (target !== COVER_TALL_WIDTHS[0] && target > tallRegion.width) continue;
    tall.push({
      shape: 'tall',
      width: target,
      webp: await from()
        .extract(tallRegion)
        .resize(target, Math.round(target * 1.25), { fit: 'fill' })
        .webp({ quality: RENDITION_QUALITY, effort: TALL_EFFORT })
        .toBuffer(),
    });
  }
  return { webp, tall };
}

/** The cover an upload is stored as: the band, its renditions, and how its phone crop was made. */
export interface CoverCut {
  webp: Buffer;
  renditions: CoverRendition[];
  /** The tall crops were cut at the person's region (`phone_framed`). */
  framed: boolean;
  /** The wide copies failed (a timeout under load): the cover is stored without them. */
  sizedFailed: boolean;
}

/** The steps `cutCover` takes, injectable so a test can make one fail (`COVER_RENDITIONS`, `COVER_FRAMING`). */
export interface CoverCutSteps {
  renditionsOf?: (
    cover: Buffer,
    options?: { tall?: boolean },
  ) => Promise<CoverRendition[]>;
  framingOf?: typeof framedCoverOf;
}

/**
 * An uploaded cover, cut as Settings' `PUT me/cover` and Studio's `PUT me/studio/cover` both store
 * it. Without frames: the band, re-encoded, and its copies with the automatic tall crop. With
 * frames: both crops from the whole picture at the person's regions. A bad shape or an undecodable
 * picture is refused as any upload is; any other failure (a timeout under load) is never a reason
 * to refuse a good photo: a framed cut falls back to the unframed one, and missing copies are left
 * for the backfill or the next upload. The caller holds a re-encoding slot (`withSlot`).
 */
export async function cutCover(
  upload: Buffer,
  frames: CoverFrames | null,
  steps: CoverCutSteps = {},
): Promise<CoverCut> {
  const renditionsOf = steps.renditionsOf ?? coverRenditionsOf;
  const bandCut = async (): Promise<CoverCut> => {
    const full = await toCover(upload);
    const sized = await renditionsOf(full).catch(() => null);
    return {
      webp: full,
      renditions: sized ?? [],
      framed: false,
      sizedFailed: !sized,
    };
  };
  if (!frames) return bandCut();
  let cut: Awaited<ReturnType<typeof framedCoverOf>>;
  try {
    cut = await (steps.framingOf ?? framedCoverOf)(upload, frames);
  } catch (error) {
    if (error instanceof CodedHttpException) throw error;
    return bandCut();
  }
  const wide = await renditionsOf(cut.webp, { tall: false }).catch(() => null);
  return {
    webp: cut.webp,
    // Without the wide copies the tall crops still go in: the backfill adds only what is missing.
    renditions: [...(wide ?? []), ...cut.tall],
    framed: true,
    sizedFailed: !wide,
  };
}

const UUID = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/;

/**
 * A rendition's address (`<uuid>/<n>-<width>.webp`, or `<uuid>/<n>-tall-<width>.webp` for a tall
 * crop): its version, shape and width, or null if the width isn't one of that shape's
 * (`COVER_RENDITION_WIDTHS`, `COVER_TALL_WIDTHS`), so any other width is simply not found.
 */
export function renditionFile(
  profileId: string,
  file: string,
):
  | { version: number; shape: 'wide'; width: CoverRenditionWidth }
  | { version: number; shape: 'tall'; width: CoverTallWidth }
  | null {
  const m = /^(\d{1,9})-(tall-)?(\d{3,4})\.webp$/.exec(file);
  if (!m || !UUID.test(profileId)) return null;
  const version = Number(m[1]);
  if (m[2]) {
    const width = COVER_TALL_WIDTHS.find((w) => String(w) === m[3]);
    return width ? { version, shape: 'tall', width } : null;
  }
  const width = COVER_RENDITION_WIDTHS.find((w) => String(w) === m[3]);
  return width ? { version, shape: 'wide', width } : null;
}
