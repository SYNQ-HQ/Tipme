import type { StudioStyleId } from '@tipme/contracts';
// The public tip form ships the pill arithmetic only: no word table, no barrel (ruling T4-c;
// test/contracts-client-imports.test.mjs). The server passes the chosen wording as `TipWords`.
import { pillFits, type TipWords } from '@tipme/contracts/tip-pill';
// The extension lets `node --test` import this file directly (test/tip-skin-label.test.mjs).
import { formatNaira } from '../lib/demo-amount.ts';
import { formatDollars, type TipCurrency } from '../lib/dollars.ts';

type TipSkin = Exclude<StudioStyleId, 'classic'>;

/** The amount as the button shows it: dollars only on a tip from abroad (ADR-0018). */
const written = (minor: string | number | bigint, currency: TipCurrency) =>
  currency === 'USD' ? formatDollars(minor) : formatNaira(minor);

/** Creator's two decided lines (addendum 2026-11-27-studio-creator-professional §6.5). */
const CREATOR_LINES = ['Support my work', 'Give, tip or appreciate'] as const;

/**
 * Professional's pill (§6.5): the words before and after the amount, "Send a ₦2,000 tip". With no
 * valid amount the two halves meet: "Send a tip". The form draws the amount between them.
 */
export const PROFESSIONAL_WORDS = ['Send a', 'tip'] as const;

/**
 * The in-page Tip's fixed words for a skin; null keeps "Tip ₦…". Part of the style's look, keyed
 * by the skin, never stored or edited (§6.5). `name` is the button's accessible name: exactly the
 * words it shows, both lines (Creator) or the one line (Professional) and the chosen amount
 * (ruling S-R5, WCAG 2.5.3 label in name, which supersedes §6.5's "Support my work, tip ₦2,000").
 * The sticky bar keeps "Tip ₦…" in every style.
 *
 * A page template's wording (templates spec §8.1; `words`, resolved by the server with
 * `tipWords` only while the page shows the template's style) changes Creator's line 1, named as it
 * shows (ruling P-16, departing from §8.1's "{line}, tip ₦2,000"), and Professional's pill: `text`
 * is "label · amount" when it fits the 320 px pill (`pillFits`, arithmetic, so the server and the
 * client agree and nothing reads layout), else the label alone, named "{label}, {amount}" so the
 * amount is always spoken (plan ruling T8). Without one, the C/P words exactly.
 */
export function skinTipLabel(
  skin: TipSkin,
  amountMinor: string | number | bigint | null,
  words?: TipWords,
  currency: TipCurrency = 'NGN',
): { name: string; lines?: readonly [string, string]; text?: string } | null {
  const formatted =
    amountMinor === null ? null : written(amountMinor, currency);
  const amount = formatted === null ? [] : [formatted];
  if (skin === 'professional' && words) {
    const { line, before, after, frame } = words;
    if (formatted === null) return { name: line, text: line };
    if (pillFits(frame, formatted)) {
      const text = `${before}${formatted}${after}`;
      return { name: text, text };
    }
    return { name: `${line}, ${formatted}`, text: line };
  }
  if (skin === 'professional')
    return {
      name: [PROFESSIONAL_WORDS[0], ...amount, PROFESSIONAL_WORDS[1]].join(' '),
    };
  if (skin !== 'creator') return null;
  const lines = words
    ? ([words.line, CREATOR_LINES[1]] as const)
    : CREATOR_LINES;
  return { name: [...lines, ...amount].join(' '), lines };
}

/**
 * A template pill's `text` either side of its amount, so the form draws the amount as C/P does
 * (`<Money breakAtGroups>`, ruling P-13): "Send a ", " tip". Null when the pill shows the label
 * alone (no valid amount, or it doesn't fit).
 */
export function aroundAmount(
  text: string,
  amountMinor: string | number | bigint | null,
  currency: TipCurrency = 'NGN',
): readonly [string, string] | null {
  if (amountMinor === null) return null;
  const amount = written(amountMinor, currency);
  const at = text.indexOf(amount);
  return at < 0 ? null : [text.slice(0, at), text.slice(at + amount.length)];
}
