/**
 * The owner's own cover files (spec 2026-12-07-studio-cover-upload §4.4, Preview): the live
 * cover's from `/v1/me/cover/<version>/<file>` and a Studio draft cover's from
 * `/v1/me/studio-cover/<version>/<file>`, where a file is `band`, `wide-<w>` or `tall-<w>`. Both
 * answer the signed-in owner alone, at the current version only, whatever the page's state, and
 * are never cached. Only the editor's preview is handed these paths (`previewCover`); a public
 * page's data never holds one. Plain TypeScript, so the renderer and its tests share it.
 */
const OWN_BAND = /^\/v1\/me\/(cover|studio-cover)\/(\d+)\/band$/;

/** The live cover's band at `version`. */
export const liveCoverBand = (version: number) =>
  `/v1/me/cover/${version}/band`;

/** A draft cover's band: the file every draft has. */
export const draftCoverBand = (version: number) =>
  `/v1/me/studio-cover/${version}/band`;

export const isOwnCoverPath = (path: string): boolean => OWN_BAND.test(path);

/** An own cover's rendition (`wide`) or tall crop at `width`; null for any other path. */
export function ownCoverFile(
  path: string,
  shape: 'wide' | 'tall',
  width: number,
): string | null {
  const own = OWN_BAND.exec(path);
  return own ? `/v1/me/${own[1]}/${own[2]}/${shape}-${width}` : null;
}
