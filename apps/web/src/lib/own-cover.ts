/**
 * The owner's own cover files (spec 2026-12-07-studio-cover-upload §4.4, Preview): the live cover's
 * band from `/v1/me/cover`, whatever the page's state, and a Studio draft cover's files from
 * `/v1/me/studio-cover/<version>/<file>`. Both answer the signed-in owner alone and are never
 * cached. Only the editor's preview is handed these paths (`previewCover`); a public page's data
 * never holds one. Plain TypeScript, so the renderer and its tests share it.
 */
export const OWN_LIVE_COVER = '/v1/me/cover';

const DRAFT_BAND = /^\/v1\/me\/studio-cover\/(\d+)\/band$/;

/** A draft cover's band: the file every draft has. */
export const draftCoverBand = (version: number) =>
  `/v1/me/studio-cover/${version}/band`;

export const isOwnCoverPath = (path: string): boolean =>
  path === OWN_LIVE_COVER || DRAFT_BAND.test(path);

/**
 * An own cover's rendition (`wide`) or tall crop at `width`: a draft's `wide-<w>` / `tall-<w>`.
 * Null for the live band, which the owner's route serves alone, and for any other path.
 */
export function ownCoverFile(
  path: string,
  shape: 'wide' | 'tall',
  width: number,
): string | null {
  const draft = DRAFT_BAND.exec(path);
  return draft ? `/v1/me/studio-cover/${draft[1]}/${shape}-${width}` : null;
}
