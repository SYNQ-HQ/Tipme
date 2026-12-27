export {
  COVER_FRAMED_MAX,
  COVER_SHRINK_MAX,
  fitWithin,
} from '@web/lib/shrink-photo';

/** The phone's picker already hands over a smaller JPEG, and the server draws its own sizes. */
export const shrinkPhoto = async (
  file: Blob,
  ..._sizes: unknown[]
): Promise<Blob> => file;
