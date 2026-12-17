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

// ---- Follow-up extras: which link, print sizes, file names ----

/**
 * The "Which link?" value for the page itself. A campaign's value is its link ending, and `page`
 * is a valid ending, so this is empty: no ending can be.
 */
export const PAGE_LINK = '';

/**
 * The "Which link?" options (reference select): the page link, each running campaign, then each
 * stopped one marked "(stopped)". A stopped campaign's link still opens the page (its tips are no
 * longer counted for it), so a code already printed for it keeps working and can be printed again.
 */
export function qrTargets(
  campaigns:
    | readonly {
        id: string;
        name: string;
        slug: string;
        stoppedAt: string | null;
      }[]
    | null,
): { id: string; name: string }[] {
  const list = campaigns ?? [];
  return [
    { id: PAGE_LINK, name: 'Your page link' },
    ...list
      .filter((c) => c.stoppedAt === null)
      .map((c) => ({ id: c.slug, name: c.name })),
    ...list
      .filter((c) => c.stoppedAt !== null)
      .map((c) => ({ id: c.slug, name: `${c.name} (stopped)` })),
  ];
}

/**
 * The address to share, the one its code holds (tagged so scans count) and the label printed under
 * it. A campaign's is /@handle/<ending>, as Campaign Studio builds it (lib/campaign-link.ts).
 */
export function qrTarget(origin: string, handle: string, which: string) {
  const link =
    which === PAGE_LINK
      ? `${origin}/@${handle}`
      : `${origin}/@${handle}/${which}`;
  return {
    link,
    url: `${link}?src=qr`,
    label: link.replace(/^https?:\/\//, ''),
  };
}

/** Print sizes (reference "Size" segment). A6 is today's and stays the default. */
export const PRINT_SIZES = [
  { id: 'a6', name: 'A6' },
  { id: 'tent', name: 'Table tent' },
  { id: 'sticker', name: 'Sticker' },
] as const;
export type PrintSize = (typeof PRINT_SIZES)[number]['id'];

/** The print page for a size and link; A6 on the page link is today's plain address. */
export function printHref(size: PrintSize, which: string): string {
  const query = [
    size === 'a6' ? '' : `size=${size}`,
    which === PAGE_LINK ? '' : `c=${which}`,
  ].filter(Boolean);
  return `/dashboard/qr/print${query.length ? `?${query.join('&')}` : ''}`;
}

/** A download's name (reference qrDownload): handle, campaign ending if any, then -qr. */
export const qrFileName = (handle: string, which: string, ext: string) =>
  `tipme-${handle}${which === PAGE_LINK ? '' : `-${which}`}-qr.${ext}`;

/**
 * Why a Pro design could not be drawn, in plain words. For one campaign, a 404 means the page has
 * no campaign with that ending (a stopped one is still drawn), so it says the campaign is not found.
 */
export function artFailure(
  status: number,
  campaign: string | undefined,
  apiMessage: string | undefined,
  apiCode?: string,
) {
  if (status === 404 && campaign)
    return {
      error:
        'We couldn’t find this campaign, so its code can’t be drawn. Choose another link.',
      code: 'QR_CAMPAIGN_NOT_FOUND',
    };
  return {
    error: apiMessage ?? 'We couldn’t draw this design. Please retry.',
    code: apiCode ?? (status === 404 ? 'NOT_FOUND' : 'INTERNAL_ERROR'),
  };
}
