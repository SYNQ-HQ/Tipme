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
