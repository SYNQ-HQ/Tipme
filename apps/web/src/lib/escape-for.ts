/**
 * Whether an Escape pressed anywhere in the document belongs to a popover rooted at `root`, for a
 * popover that listens on the document because Safari on a Mac doesn't focus a button that is
 * clicked (after a click, focus is still on the page, so a key handler around the popover never
 * hears the key).
 *
 * It belongs to the popover only when focus is on it or on nothing (the page). Escape in a field,
 * a picker or another control elsewhere is that control's, and Escape inside another layer (an open
 * dialog) is the dialog's: the popover stays as it is and focus stays where it is. A key that ends
 * an input method's composition is never the popover's.
 */
export function escapeFor(root: Element | null, event: KeyboardEvent) {
  if (event.key !== 'Escape' || event.defaultPrevented || event.isComposing)
    return false;
  const target = event.target instanceof Element ? event.target : null;
  const layer = target?.closest(
    'dialog[open], [role="dialog"], [role="alertdialog"]',
  );
  if (layer && !root?.contains(layer)) return false;
  const active = document.activeElement;
  return (
    !active ||
    active === document.body ||
    active === document.documentElement ||
    Boolean(root?.contains(active))
  );
}
