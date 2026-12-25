import {
  pickerFailure,
  type PickerOutcome,
} from '@/components/image-picker/image-picker';
import { PHOTO_LIMIT_BYTES, photoErrors } from '@/lib/photo-errors';
import { shrinkPhoto } from '@/lib/shrink-photo';
import type { SavePhoto } from './block-forms';

/** Studio photos are kept whole, up to 2400 px (the API's master), so shrinking starts there. */
const STUDIO_SHRINK_MAX = 2400;

/** The API's photo refusals in plain words. */
const STUDIO_PHOTO_ERRORS: Record<string, string> = {
  IMAGE_TOO_SMALL:
    'This photo is too small. Choose one at least 600 pixels on its shortest side, so it looks sharp on every screen.',
  STUDIO_IMAGE_LIMIT:
    'Your page keeps up to 48 photos, draft and published together. Remove photos you no longer use, publish, then try again.',
};

/** A photo for a block, sent through the editor's `upload`; the picker shows what came of it. */
export const studioPhotoSaver =
  (
    upload: (file: Blob) => Promise<{ imageId: string } | { code: string }>,
  ): SavePhoto =>
  async (picture, place) => {
    // Sent whole when it can be: the server cuts every shape around a focal point.
    const file =
      picture.size > PHOTO_LIMIT_BYTES
        ? await shrinkPhoto(picture, STUDIO_SHRINK_MAX)
        : picture;
    if (file.size > PHOTO_LIMIT_BYTES)
      return { ok: false, message: photoErrors['PAYLOAD_TOO_LARGE']! };
    const result = await upload(file);
    if ('code' in result) {
      const known = STUDIO_PHOTO_ERRORS[result.code];
      return known
        ? ({ ok: false, message: known } satisfies PickerOutcome)
        : pickerFailure(result.code);
    }
    place(result.imageId);
    return { ok: true };
  };
