// Sending a positioned cover (Settings' cover card and Page Studio's cover picker, spec
// 2026-12-07-studio-cover-upload §4.4): the same shrink, size check, framed query and overlap
// guard for both, to their own routes. The server re-encodes whatever arrives.
import { coverFramesQuery } from '@tipme/contracts';
import type { PickerFraming } from '@/components/image-picker/image-picker';
import {
  PHOTO_LIMIT_BYTES,
  photoErrors,
  pickerFailure,
  type PickerOutcome,
} from './photo-errors.ts';
import { apiFetch } from './session-client.ts';
import {
  COVER_FRAMED_MAX,
  COVER_SHRINK_MAX,
  shrinkPhoto,
} from './shrink-photo.ts';

/** The cover picker's one line: the formats, the 5 MB limit and what TipMe does to the picture. */
export const COVER_LIMITS =
  'JPEG, PNG or WebP, up to 5 MB. Wide photos work best. TipMe removes hidden details such as where it was taken.';

/**
 * The whole picture for a framed upload (addendum 28 Nov 2026, A3): upright, at most 3200 px
 * (JPEG 0.88), or 2560 if that is over the limit. Null when even that is too large: the band
 * alone is then sent, as before.
 */
async function wholePicture(original: Blob): Promise<Blob | null> {
  for (const max of [COVER_FRAMED_MAX, COVER_SHRINK_MAX]) {
    const whole = await shrinkPhoto(original, max, 0.88);
    if (whole.size <= PHOTO_LIMIT_BYTES) return whole;
  }
  return null;
}

/**
 * Sends the positioned cover from the picker to `path` (`/v1/me/cover`, `/v1/me/studio/cover`).
 * With both frames, the whole picture goes with them, and the server cuts the band and the phone
 * crop from it. `shrunk` hears the band about to be sent (Settings shows it at once).
 */
export async function sendCover<T>(
  path: string,
  picture: Blob,
  framing?: PickerFraming,
  shrunk?: (band: Blob) => void,
): Promise<{ ok: true; data: T } | { ok: false; outcome: PickerOutcome }> {
  // Shrunk here first, as photos are: a phone photo uploads in seconds. Covers keep more pixels.
  const photo = await shrinkPhoto(picture, COVER_SHRINK_MAX);
  if (photo.size > PHOTO_LIMIT_BYTES)
    return {
      ok: false,
      outcome: { ok: false, message: photoErrors['PAYLOAD_TOO_LARGE']! },
    };
  shrunk?.(photo);
  const band = () => apiFetch<T>(path, { method: 'PUT', file: photo });
  const whole = framing ? await wholePicture(framing.original) : null;
  let result = whole
    ? await apiFetch<T>(`${path}?${coverFramesQuery(framing!.frames)}`, {
        method: 'PUT',
        file: whole,
      })
    : await band();
  // The overlap guard: an API from before framing stores the whole picture centre-cropped and
  // answers without `meta.framed`. The band the person framed goes at once in its place.
  if (whole && result.ok && result.meta?.['framed'] !== true)
    result = await band();
  return result.ok
    ? { ok: true, data: result.data }
    : { ok: false, outcome: pickerFailure(result.code) };
}
