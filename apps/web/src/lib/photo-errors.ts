/** What a failed photo or cover upload says, in plain words. Shared so both read the same. */
export const photoErrors: Record<string, string> = {
  INVALID_IMAGE: 'Please choose a JPEG, PNG or WebP photo.',
  PAYLOAD_TOO_LARGE: 'That photo is over 5 MB. Please choose a smaller one.',
};

export const PHOTO_LIMIT_BYTES = 5 * 1024 * 1024;

/** What the caller's save came to; `retry` offers "Try again" with the same image and frame. */
export type PickerOutcome =
  { ok: true } | { ok: false; message: string; retry?: boolean };

/** A failed API answer in plain words: the photo errors, or "try again" for anything else. */
export function pickerFailure(code: string): PickerOutcome {
  const known = photoErrors[code];
  return known
    ? { ok: false, message: known }
    : {
        ok: false,
        message: 'We couldn’t save that. Please try again.',
        retry: true,
      };
}
