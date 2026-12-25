import {
  blend,
  contrastRatio,
  isHex,
  type PublicProfile,
  type StudioTokenMap,
} from '@tipme/contracts';
import { styleFontPreload } from '../components/studio-styles/style-fonts.ts';
import { styleTokens } from '../components/studio-styles/style-tokens.ts';
import type { NotSetUp } from './public-profile-answer.ts';
import { studioFor } from './public-studio.ts';
import { ON_SCREEN, lookFaces, type ReceiptLook } from './receipt-look.ts';

// The redesigned payment page, receipt and hosted checkout (behind dashboard_redesign) wear the Page Studio style of
// the creator's page (owner, 25 Dec 2026). A creator on Classic has the redesign's own lilac, as
// their redesigned tip page does. The style is read as the page reads it (studioFor), and only the
// colours and faces of the sheets (components/pub/*.css) change: the layout stays.

/**
 * The three pages, and no other: Next keeps the page just left in the document, with its styles.
 * .pub twice, so a look wins over the sheets' own light and dark.
 */
const PAGES = ['pay', 'receipt', 'checkout'].map(
  (page) => `.pub.pub[data-pub='${page}']`,
);

/** What a style has no value for follows its mode, as pub.css and pub-lilac.css have it. */
const MODE_FIXED = {
  light: {
    bad: '#b3261e',
    'bad-ground': '#fdeceb',
    'warn-ground': '#fff3dc',
    ok: '#177245',
    accent: '#7a32f9',
  },
  dark: {
    bad: '#ff9b93',
    'bad-ground': '#3a1c1c',
    'warn-ground': '#3a2f16',
    ok: '#7be0a5',
    accent: '#a374ff',
  },
} as const;

/**
 * A style's quiet words, moved towards its ink until they read on its panels too: the styles set
 * them on the page and the cards only (Clear's grey on its grey is 4.3 to 1).
 */
function quietOn(panel = '', quiet = '', ink = ''): string {
  if (!isHex(panel) || !isHex(quiet) || !isHex(ink)) return quiet;
  for (let part = 0; part < 1; part += 0.05) {
    const mixed = blend(ink, part, quiet);
    if (contrastRatio(mixed, panel) >= 4.5) return mixed;
  }
  return ink;
}

/** One mode of a style as the sheets' own names. */
export function pubTokens(
  palette: { light: StudioTokenMap; dark: StudioTokenMap },
  mode: 'light' | 'dark',
): Record<string, string> {
  const t = palette[mode];
  const { accent, ...fixed } = MODE_FIXED[mode];
  const named: Record<string, string | undefined> = {
    'pub-ground': t.bg,
    'pub-ink': t.fg,
    'pub-dim': t.fg2,
    'pub-card': t.card,
    'pub-card-ink': t.fg,
    'pub-quiet': quietOn(t.el2, t.fg2, t.fg),
    'pub-soft': t.el2,
    'pub-line': t.line,
    'pub-ring': t.line,
    'pub-edge': t.fg2,
    'pub-go': t.acc,
    'pub-go-ink': t.accLabel,
    'pub-focus': t.accText ?? t.acc,
    // The heart's road is light in both modes: the heart would sink into a dark one.
    'pub-road': palette.light.el2,
    // The thank-you card: the style's panel, or the look its creator chose for it.
    'pub-paper': t.el2,
    'pub-paper-ink': t.fg,
    'pub-paper-dim': quietOn(t.el2, t.fg2, t.fg),
    'pub-night': mode === 'dark' ? t.el2 : '#0b0b0b',
    'logo-ink': t.fg,
    'logo-accent': accent,
    ...Object.fromEntries(
      Object.entries(fixed).map(([key, value]) => [`pub-${key}`, value]),
    ),
  };
  const safe: Record<string, string> = {};
  for (const [key, value] of Object.entries(named)) {
    // styleTokens drops any value that is not plain.
    const [plain] = Object.values(styleTokens(value ? { value } : {}));
    if (plain) safe[`--${key}`] = plain;
  }
  return safe;
}

/** The look of paying and of a receipt to `profile`'s page, or null for lilac. */
export function pubLook(
  /** getPublicProfile's answer. */
  profile: PublicProfile | { movedTo: string } | NotSetUp | null,
  apiOrigin: string,
): ReceiptLook | null {
  if (!profile || 'movedTo' in profile || 'notSetUp' in profile) return null;
  const studio = studioFor(profile, { apiOrigin, labImages: false });
  if (!studio || studio.document.style === 'classic') return null;
  const { style, mode } = studio.document;
  const { displayName } = profile;
  const paint = (m: 'light' | 'dark') => {
    const vars = Object.entries(pubTokens(studio.palette, m))
      .map(([key, value]) => `${key}:${value};`)
      .join('');
    const ground = studio.palette[m].bg ?? 'inherit';
    return (
      `${PAGES}{${vars}color-scheme:${m};}` +
      `html:has(${PAGES.map((page) => page + ON_SCREEN)}){background:${ground};color-scheme:${m};}`
    );
  };
  const colours =
    mode === 'auto'
      ? `${paint('light')}@media (prefers-color-scheme: dark){${paint('dark')}}`
      : paint(mode);
  const { fontFace, display, weight, ui } = lookFaces(style, displayName);
  return {
    style,
    css: `${colours}${fontFace}${PAGES}{--pub-display:${display};--pub-display-weight:${weight};--pub-font:${ui};--pub-display-track:-0.02em;}`,
    preload: styleFontPreload(style, displayName),
  };
}
