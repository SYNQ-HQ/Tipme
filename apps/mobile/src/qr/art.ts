import { artSrc } from '@web/lib/qr-art-client';

/** A picture's bytes as an address of their own, which a picture, an SVG and a printed page can all show. */
export const dataAddress = (blob: Blob): Promise<string> =>
  new Promise((resolve, reject) => {
    const reader = new FileReader();
    reader.onload = () => resolve(String(reader.result));
    reader.onerror = () => reject(new Error('unreadable picture'));
    reader.readAsDataURL(blob);
  });

const kept = new Map<string, Promise<string | null>>();
/**
 * A design's small picture. It needs the session, which the phone's picture views don't carry, so it is
 * read as every other call is. Null when it can't be had; that is asked again next time.
 */
export function thumbAt(path: string): Promise<string | null> {
  const before = kept.get(path);
  if (before) return before;
  const now = fetch(artSrc(path), { credentials: 'include' })
    .then((answer) => (answer.ok ? answer.blob().then(dataAddress) : null))
    .catch(() => null)
    .then((address) => {
      if (!address) kept.delete(path);
      return address;
    });
  kept.set(path, now);
  return now;
}
