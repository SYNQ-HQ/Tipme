import { PHOTO_LIMIT_BYTES, photoErrors } from './photo-errors.ts';
import { shrinkPhoto } from './shrink-photo.ts';

/**
 * A chosen logo, ready to send. A PNG or WebP that already fits is sent as it is, so a see-through
 * logo stays see-through; anything else is shrunk first, like a page photo.
 */
export async function logoToSend(
  picture: Blob,
): Promise<{ ok: true; file: Blob } | { ok: false; message: string }> {
  const fits =
    (picture.type === 'image/png' || picture.type === 'image/webp') &&
    picture.size <= PHOTO_LIMIT_BYTES;
  const file = fits ? picture : await shrinkPhoto(picture);
  return file.size > PHOTO_LIMIT_BYTES
    ? { ok: false, message: photoErrors['PAYLOAD_TOO_LARGE']! }
    : { ok: true, file };
}
