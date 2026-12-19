/*
 * Tip links, the tip button and its frame (public API step 7, spec 2026-12-16-public-api-design,
 * "Button, widget, links and QR"; board #/button-links, owner approved 19 Dec 2026). The rules the
 * tip page, the /embed page, the builder and the API share. No zod and no import here: client pages
 * load it alone through `@tipme/contracts/tip-link`.
 */

/**
 * A link's source tag (`?src=`): 1 to 32 letters, digits and inner dashes, stored in lower case
 * (a hand-typed `?src=Menu` is kept as `menu`). `qr` is the QR code's own tag: it keeps counting
 * as a QR scan and is kept on the tip like any other.
 */
export const TIP_LINK_TAG = /^[a-z0-9](?:[a-z0-9-]{0,30}[a-z0-9])?$/;

/** `?amount=`: whole naira, digits only, no leading zero, at most nine digits. */
const LINK_AMOUNT = /^[1-9][0-9]{0,8}$/;

/** The one value a query word carries, or null when it is missing or repeated. */
function single(
  query: URLSearchParams | Record<string, string | string[] | undefined>,
  name: string,
): string | null {
  if (query instanceof URLSearchParams) {
    const all = query.getAll(name);
    return all.length === 1 ? all[0]! : null;
  }
  const value = query[name];
  return typeof value === 'string' ? value : null;
}

/** A tag in lower case when it follows the rule, else null (never an error). */
export function tipLinkTag(value: unknown): string | null {
  if (typeof value !== 'string') return null;
  const tag = value.toLowerCase();
  return TIP_LINK_TAG.test(tag) ? tag : null;
}

/**
 * What a tip link asks for. `startMinor`: where the amount starts, only when `?amount=` is whole
 * naira at or above the page's minimum (`minMinor`); anything else is ignored quietly and the form
 * starts as it does today. The supporter can change it, and the quote runs as always.
 */
export function parseTipLink(
  search: string,
  minMinor: number,
): { startMinor: number | null; tag: string | null } {
  const query = new URLSearchParams(search);
  const amount = single(query, 'amount');
  const naira =
    amount !== null && LINK_AMOUNT.test(amount) ? Number(amount) : null;
  const startMinor =
    naira !== null && naira * 100 >= minMinor ? naira * 100 : null;
  return { startMinor, tag: tipLinkTag(single(query, 'src')) };
}

/** The embed's looks (decision 6 and 9): no custom colours or sizes. */
export const EMBED_STYLES = ['button', 'badge', 'card'] as const;
export type EmbedStyle = (typeof EMBED_STYLES)[number];
export const EMBED_COLOURS = ['purple', 'black', 'white'] as const;
export type EmbedColour = (typeof EMBED_COLOURS)[number];
export const EMBED_THEMES = ['light', 'dark'] as const;
export type EmbedTheme = (typeof EMBED_THEMES)[number];

/** The button's own label: up to 30 characters of plain words. */
export const EMBED_LABEL_MAX = 30;

/** The frozen script a website loads. A change ships as v2.js; v1.js is served forever. */
export const EMBED_SCRIPT_PATH = '/embed/v1.js';

/** A label a person may put on their button: trimmed, 1–30 characters, no markup or controls. */
export function embedLabelOk(label: string): boolean {
  const trimmed = label.trim();
  return (
    trimmed.length > 0 &&
    Array.from(trimmed).length <= EMBED_LABEL_MAX &&
    // Plain words only: no markup characters and no control characters.
    !/[<>{}\\`]/.test(trimmed) &&
    !/[\u0000-\u001f\u007f]/.test(trimmed)
  );
}

/** "Tip {first name}": the button's words when the snippet names none. */
export function embedDefaultLabel(displayName: string): string {
  // The first word of the name, as firstNameOf (thanks.ts, which needs zod) and the tip page.
  return `Tip ${displayName.trim().split(/\s+/)[0] ?? displayName}`;
}

export interface EmbedOptions {
  style: EmbedStyle;
  colour: EmbedColour;
  label: string;
  /** The card's amounts: the page's own presets, in the snippet's order when it names some. */
  amountsMinor: number[];
  tag: string | null;
  theme: EmbedTheme;
}

function oneOf<T extends string>(
  list: readonly T[],
  value: string | null,
  fallback: T,
): T {
  return value !== null && (list as readonly string[]).includes(value)
    ? (value as T)
    : fallback;
}

/**
 * The /embed/<handle> page's query (decision 9). Every unknown or bad value falls back to its
 * default; nothing is an error page. `amounts` keeps only the page's own presets (choosing new
 * amounts is Page Studio's, on Pro); none left means all the presets.
 */
export function embedOptions(
  query: URLSearchParams | Record<string, string | string[] | undefined>,
  page: { displayName: string; presetsMinor: number[] },
): EmbedOptions {
  const label = single(query, 'label');
  const amounts = single(query, 'amounts');
  const picked: number[] = [];
  for (const part of amounts === null ? [] : amounts.split(',')) {
    if (!LINK_AMOUNT.test(part)) continue;
    const minor = Number(part) * 100;
    if (page.presetsMinor.includes(minor) && !picked.includes(minor))
      picked.push(minor);
  }
  return {
    style: oneOf(EMBED_STYLES, single(query, 'style'), 'button'),
    colour: oneOf(EMBED_COLOURS, single(query, 'colour'), 'purple'),
    label:
      label !== null && embedLabelOk(label)
        ? label.trim()
        : embedDefaultLabel(page.displayName),
    amountsMinor: picked.length > 0 ? picked : [...page.presetsMinor],
    tag: tipLinkTag(single(query, 'src')),
    theme: oneOf(EMBED_THEMES, single(query, 'theme'), 'light'),
  };
}

/**
 * The one message a host page may get (decision 5): the public tip id, the amount (minor units, a
 * string) and the currency. Never a name, message, email or phone. Best effort, never proof of
 * payment: a site that needs proof reads the tip with `GET /v1/tips/{id}` or a webhook.
 */
export interface TipmePaidMessage {
  type: 'tipme:paid';
  tip: string;
  amount: string;
  currency: 'NGN';
}

const PUBLIC_TIP_ID = /^tip_[0-9A-Za-z]{24}$/;

/** The message for a paid tip, or null when the view can't make a valid one. */
export function tipmePaidMessage(view: {
  publicId: string;
  amountMinor: string;
  currency: string;
}): TipmePaidMessage | null {
  if (
    !PUBLIC_TIP_ID.test(view.publicId) ||
    !/^\d{1,15}$/.test(view.amountMinor) ||
    view.currency !== 'NGN'
  )
    return null;
  return {
    type: 'tipme:paid',
    tip: view.publicId,
    amount: view.amountMinor,
    currency: 'NGN',
  };
}
