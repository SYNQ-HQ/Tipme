/**
 * The tip button's frame (/embed/<handle>, public API step 7). On these pages nothing in the root
 * layout may send, store or check anything: no web vitals, no update check, no error reporting.
 */
export function isEmbedPath(pathname: string): boolean {
  return pathname.startsWith('/embed/');
}
