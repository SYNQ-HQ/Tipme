/**
 * Decision 4 (public API step 7): a tap opens the normal tip page in a popup on a computer (a fine
 * pointer) when the popup opens; otherwise the link's own new tab. Either way window.opener stays,
 * so the receipt can send tipme:paid back. Modified clicks (new tab, new window) are left alone.
 * The same rule as /embed/v1.js.
 */
export function openTip(
  event: {
    defaultPrevented: boolean;
    button: number;
    metaKey: boolean;
    ctrlKey: boolean;
    shiftKey: boolean;
    altKey: boolean;
    preventDefault(): void;
  },
  href: string,
  win: Pick<Window, 'open' | 'matchMedia'> = window,
): Window | null {
  if (
    event.defaultPrevented ||
    event.button !== 0 ||
    event.metaKey ||
    event.ctrlKey ||
    event.shiftKey ||
    event.altKey
  )
    return null;
  if (!win.matchMedia?.('(pointer: fine)').matches) return null;
  const popup = win.open(href, 'tipme-tip', 'popup,width=480,height=780');
  if (popup) event.preventDefault();
  return popup;
}
