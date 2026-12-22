import {
  EMBED_LABEL_MAX,
  EMBED_SCRIPT_PATH,
  embedDefaultLabel,
  embedLabelOk,
  tipLinkTag,
  type EmbedColour,
  type EmbedStyle,
} from '@tipme/contracts/tip-link';
import { EMBED_V1_SRI } from '../embed/embed-version.ts';

// What the Button & links builder hands out (public API step 7, board B1): the script snippet, the
// iframe snippet and the tip link, from the person's choices. Nothing is saved: the snippet carries
// every choice. Pure, so node --test checks each snippet word for word.

export type SnippetChoices = {
  /** This copy's site origin (https://www.usetipme.xyz in production). */
  origin: string;
  handle: string;
  displayName: string;
  style: EmbedStyle;
  colour: EmbedColour;
  /** The button's words; the default ("Tip Ada") when empty. */
  label: string;
  /** The card's amounts, in the page's order (kobo). */
  amountsMinor: number[];
};

/** Escapes text for a double-quoted HTML attribute or element text. */
export const escapeHtml = (text: string) =>
  text
    .replaceAll('&', '&amp;')
    .replaceAll('"', '&quot;')
    .replaceAll('<', '&lt;')
    .replaceAll('>', '&gt;');

const firstName = (displayName: string) =>
  embedDefaultLabel(displayName).slice('Tip '.length);

/** The button's words as the snippet carries them: the default when empty. */
const labelOf = (c: SnippetChoices) =>
  c.label.trim() === '' ? embedDefaultLabel(c.displayName) : c.label.trim();

const amountsText = (c: SnippetChoices) =>
  c.amountsMinor.map((minor) => String(minor / 100)).join(',');

/** B1 script: the plain link (works without scripts) and the frozen script with its hash. */
export function scriptSnippet(c: SnippetChoices): string {
  const data = [`data-style="${c.style}"`];
  if (c.style === 'button') data.push(`data-label="${escapeHtml(labelOf(c))}"`);
  if (c.style === 'card') data.push(`data-amounts="${amountsText(c)}"`);
  if (c.style !== 'card' && c.colour !== 'purple')
    data.push(`data-colour="${c.colour}"`);
  return (
    `<a href="${c.origin}/@${c.handle}" data-tipme="${c.handle}" ${data[0]}` +
    data
      .slice(1)
      .map((d) => `\n   ${d}`)
      .join('') +
    `>\n  Tip ${escapeHtml(firstName(c.displayName))} on TipMe</a>\n` +
    `<script src="${c.origin}${EMBED_SCRIPT_PATH}"\n  integrity="${EMBED_V1_SRI}"\n  crossorigin="anonymous" async></script>`
  );
}

const IFRAME_SIZE: Record<EmbedStyle, [number, number]> = {
  button: [260, 80],
  badge: [200, 80],
  card: [380, 330],
};
const CARD_TWO_ROWS = 390;

/**
 * B1 iframe, for sites that block scripts. allow-same-origin keeps the frame on TipMe's own
 * origin, so it can check where a message came from; it never reaches the host page.
 */
export function iframeSnippet(c: SnippetChoices): string {
  const query = new URLSearchParams({ style: c.style });
  if (c.style === 'card') query.set('amounts', amountsText(c));
  if (c.style !== 'card' && c.colour !== 'purple')
    query.set('colour', c.colour);
  if (c.style === 'button' && labelOf(c) !== embedDefaultLabel(c.displayName))
    query.set('label', labelOf(c));
  const src = `${c.origin}/embed/${c.handle}?${query.toString().replaceAll('%2C', ',')}`;
  const [width, oneRow] = IFRAME_SIZE[c.style];
  // The card's amounts sit 3 to a row; past 3 it takes a second row (as v1.js sizes its frame).
  const height =
    c.style === 'card' && c.amountsMinor.length > 3 ? CARD_TWO_ROWS : oneRow;
  return (
    `<iframe src="${escapeHtml(src)}"\n` +
    `  title="Tip ${escapeHtml(firstName(c.displayName))} on TipMe" width="${width}" height="${height}"\n` +
    `  style="border:0" loading="lazy"\n` +
    `  sandbox="allow-scripts allow-popups allow-popups-to-escape-sandbox allow-same-origin"></iframe>`
  );
}

/** B1 tip link: the tip page, starting on an amount (whole naira) and carrying a tag. */
export function tipLink(c: {
  origin: string;
  handle: string;
  amountNaira: number | null;
  tag: string | null;
}): string {
  const query: string[] = [];
  if (c.amountNaira !== null) query.push(`amount=${c.amountNaira}`);
  if (c.tag) query.push(`src=${c.tag}`);
  return `${c.origin}/@${c.handle}${query.length ? `?${query.join('&')}` : ''}`;
}

export type BuilderFields = {
  style: EmbedStyle;
  label: string;
  /** The typed starting amount, as typed ("5,000", "₦5000", ""). */
  amountText: string;
  tag: string;
  amountsMinor: number[];
};
export type BuilderErrors = {
  label?: string;
  amount?: string;
  tag?: string;
  amounts?: string;
};

const naira = (minor: number) => `₦${(minor / 100).toLocaleString('en')}`;

/** A typed amount in whole naira, or null when it is not one ("5,000", "₦5000" and "5000" are). */
export function typedNaira(text: string): number | null {
  const plain = text.replace(/[₦,\s]/g, '');
  return /^[1-9][0-9]{0,8}$/.test(plain) ? Number(plain) : null;
}

/** The typed tag as a link carries it (lowercased: "Menu" is "menu"), or null when it can't be one. */
export const builderTag = (text: string): string | null =>
  tipLinkTag(text.trim().toLowerCase());

/** The board's B1.8 words for each field that can't go into a snippet as it is. */
export function builderErrors(
  fields: BuilderFields,
  page: { minMinor: number },
): BuilderErrors {
  const errors: BuilderErrors = {};
  if (
    fields.style === 'button' &&
    fields.label.trim() !== '' &&
    !embedLabelOk(fields.label)
  )
    errors.label =
      Array.from(fields.label.trim()).length > EMBED_LABEL_MAX
        ? `Use ${EMBED_LABEL_MAX} characters or fewer.`
        : 'Use plain words only: no < > { } or ` characters.';
  if (fields.amountText.trim() !== '') {
    const whole = typedNaira(fields.amountText);
    if (whole === null || whole * 100 < page.minMinor)
      errors.amount = `Tips on your page start at ${naira(page.minMinor)}. Enter ${naira(page.minMinor)} or more.`;
  }
  if (fields.tag.trim() !== '' && builderTag(fields.tag) === null)
    errors.tag = 'Use letters, numbers and dashes only, like menu-page.';
  if (fields.style === 'card' && fields.amountsMinor.length === 0)
    errors.amounts = 'Pick at least one amount.';
  return errors;
}
