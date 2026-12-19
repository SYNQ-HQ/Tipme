/**
 * The tip button's frame (/embed/<handle>, public API step 7). On these pages nothing in the root
 * layout may send, store or check anything: no web vitals, no update check, no error reporting.
 */
export function isEmbedPath(pathname: string): boolean {
  return pathname.startsWith('/embed/');
}

/**
 * Another casing of `/embed/` (`/Embed/ada`, `/EMBED/v1.js`): the lower-case path with the same
 * query, for a 308, else null (review round 3). Header sources match without case, so without this
 * `/Embed/…` would get the embed's frame-anyone headers on the root 404. Only the path changes: the
 * target always starts with `/embed/`, a path on this site, never `//` or another origin.
 */
export function embedCaseTarget(
  pathname: string,
  search: string,
): string | null {
  const lower = pathname.toLowerCase();
  if (!lower.startsWith('/embed/') || pathname.startsWith('/embed/'))
    return null;
  return `${lower}${search}`;
}
