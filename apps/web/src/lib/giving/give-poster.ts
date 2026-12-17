// The poster public giving page's decisions as pure functions (the Giving board's G2, approved 15
// Dec 2026, behind the dashboard_poster switch). Relative imports only: node --test reads this file.
// Presentation only: every read, amount rule, field check and gift start is today's give form's.

/**
 * The address to ask again when TipMe couldn't look the page up: the one the giver opened, each
 * part encoded on its own, with a QR visit kept (as today's page writes it for PageRetry).
 */
export const giveRetryHref = (
  org: string,
  path: readonly string[],
  qr: boolean,
): string =>
  `/give/${[org, ...path].map(encodeURIComponent).join('/')}${qr ? '?src=qr' : ''}`;

/**
 * Whether the step panel wears the organisation's Look (board Q6, approved with the default: other
 * Looks restyle the step panel and its type only; the steps and words stay). Classic is the poster's
 * own base scene, so it adds nothing.
 */
export const panelWearsLook = (style: string): boolean => style !== 'classic';

/**
 * Today's sentence split around its one coloured phrase (the 12 Dec type rule's highlight): before,
 * the phrase, after. A phrase the words no longer hold gives the words alone, never a made-up one.
 */
export function sayParts(
  text: string,
  phrase: string,
): [string, string, string] {
  const at = phrase ? text.indexOf(phrase) : -1;
  if (at < 0) return [text, '', ''];
  return [text.slice(0, at), phrase, text.slice(at + phrase.length)];
}

/** The dashboard_poster switch in a release answer (as dashboard-poster-switch.ts reads it). */
const switchOn = (release: unknown): boolean =>
  typeof release === 'object' &&
  release !== null &&
  (release as { dashboardPoster?: unknown }).dashboardPoster === true;

/**
 * The switch for the public giving page, kept per web instance: a full church on a Sunday must not
 * ask the API once per page view (spec §8, the page itself is cached). Read at most once per
 * `okMs` (the API keeps switches for 15 seconds too); reads at the same moment share one request; a
 * failure keeps the last answer for `failedMs`, and with none is off (today's page).
 */
export function createSwitchReader({
  read,
  now,
  okMs = 15_000,
  failedMs = 5_000,
}: {
  read: () => Promise<unknown>;
  now: () => number;
  okMs?: number;
  failedMs?: number;
}): () => Promise<boolean> {
  let kept: { on: boolean; until: number } | null = null;
  let pending: Promise<boolean> | null = null;
  return () => {
    if (kept && now() < kept.until) return Promise.resolve(kept.on);
    const last = kept?.on ?? false;
    pending ??= read()
      .then(
        (release) => {
          kept = { on: switchOn(release), until: now() + okMs };
          return kept.on;
        },
        () => {
          kept = { on: last, until: now() + failedMs };
          return last;
        },
      )
      .finally(() => {
        pending = null;
      });
    return pending;
  };
}
