// While there is no connection, a tapped link would replace the dashboard with the browser's own "no
// internet" page (28 Dec 2026). Pure: unit tests load it.

interface Tap {
  button: number;
  metaKey: boolean;
  ctrlKey: boolean;
  shiftKey: boolean;
  altKey: boolean;
}

interface Link {
  /** Whole, as the browser reads it. */
  href: string;
  target: string;
  download: boolean;
}

/** Whether this tap would leave the page on screen for one that has to be fetched. */
export function leavesPage(tap: Tap, link: Link, here: string): boolean {
  if (tap.button !== 0) return false;
  if (tap.metaKey || tap.ctrlKey || tap.shiftKey || tap.altKey) return false;
  if (link.download || (link.target !== '' && link.target !== '_self'))
    return false;
  if (!/^https?:/.test(link.href)) return false;
  const bare = (url: string) => url.replace(/#.*$/, '');
  return bare(link.href) !== bare(here);
}
