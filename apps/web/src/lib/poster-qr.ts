// The poster My QR's words and small decisions as pure functions (plan
// 2026-12-13-dashboard-qr-fidelity). Relative imports only: node --test reads this file.

export type QrTapeItem = { id: string; text: string; bold: boolean };

/** The tape under the head (reference SCREENS.qr ltape): five short facts, the handle bold. */
export function qrTape(handle: string): QrTapeItem[] {
  return [
    { id: 'scan', text: 'Scan to tip', bold: false },
    { id: 'handle', text: `@${handle}`, bold: true },
    { id: 'noapp', text: 'No app', bold: false },
    { id: 'noacct', text: 'No account', bold: false },
    { id: 'taps', text: 'Two taps', bold: true },
  ];
}

/** The head's sentence in three parts, so the handle can be emphasised. */
export function qrSentence(handle: string) {
  return {
    lead: 'Anyone who scans it lands on ',
    em: `@${handle}`,
    tail: ', with no app.',
  };
}

/** A style button's accessible name: a locked design says it is Pro (reference aria-label). */
export const styleLabel = (name: string, locked: boolean) =>
  locked ? `${name} (Pro)` : name;

/** "More styles on Pro" (reference .lock): on a Free page, once the Pro designs are listed. */
export const showsProNote = (
  plan: string | undefined,
  designsListed: boolean,
) => plan !== 'pro' && designsListed;

/** The full-screen hint (reference .qfull small). */
export const FULL_SCREEN_HINT = 'Tap anywhere to close';

/**
 * Asks the browser for real full screen. False where it cannot (iPhone Safari has no element
 * Fullscreen API) or refuses: the caller then shows the same view as an on-page overlay.
 */
export async function enterFullscreen(el: {
  requestFullscreen?: () => Promise<void> | void;
}): Promise<boolean> {
  if (typeof el.requestFullscreen !== 'function') return false;
  try {
    await el.requestFullscreen();
    return true;
  } catch {
    return false;
  }
}
