import type { StudioStyleId } from '@tipme/contracts';
// Client code takes a template's words from the import-free subpath, never the barrel (plan
// rulings T1, T2; test/contracts-client-imports.test.mjs).
import {
  TEMPLATE_COPY,
  tipPillFits,
  type TipLabelId,
} from '@tipme/contracts/template-copy';
// The extension lets `node --test` import this file directly (test/tip-skin-label.test.mjs).
import { formatNaira } from '../lib/demo-amount.ts';

type TipSkin = Exclude<StudioStyleId, 'classic'>;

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
 * A page template's wording (templates spec §8.1; `tipLabel`, only while the page shows the
 * template's style) changes Creator's line 1, named as it shows (ruling P-16, departing from
 * §8.1's "{line}, tip ₦2,000"), and Professional's pill: `text` is "label · amount" when it fits
 * the 320 px pill (`tipPillFits`, arithmetic, so the server and the client agree and nothing
 * reads layout), else the label alone, named "{label}, {amount}" so the amount is always spoken
 * (plan ruling T8). Without one, the C/P words exactly.
 */
export function skinTipLabel(
  skin: TipSkin,
  amountMinor: string | number | bigint | null,
  tipLabel?: TipLabelId,
): { name: string; lines?: readonly [string, string]; text?: string } | null {
  const formatted = amountMinor === null ? null : formatNaira(amountMinor);
  const amount = formatted === null ? [] : [formatted];
  if (skin === 'professional' && tipLabel) {
    const { line, withAmount } = TEMPLATE_COPY.tip[tipLabel];
    if (formatted === null) return { name: line, text: line };
    if (tipPillFits(tipLabel, formatted)) {
      const text = withAmount(formatted);
      return { name: text, text };
    }
    return { name: `${line}, ${formatted}`, text: line };
  }
  if (skin === 'professional')
    return {
      name: [PROFESSIONAL_WORDS[0], ...amount, PROFESSIONAL_WORDS[1]].join(' '),
    };
  if (skin !== 'creator') return null;
  const lines = tipLabel
    ? ([TEMPLATE_COPY.tip[tipLabel].line, CREATOR_LINES[1]] as const)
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
): readonly [string, string] | null {
  if (amountMinor === null) return null;
  const amount = formatNaira(amountMinor);
  const at = text.indexOf(amount);
  return at < 0 ? null : [text.slice(0, at), text.slice(at + amount.length)];
}
