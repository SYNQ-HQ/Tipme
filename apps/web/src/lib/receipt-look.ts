import {
  type PublicProfile,
  type StudioFont,
  type StudioStyleId,
  type StudioTokenMap,
} from '@tipme/contracts';
import {
  displayFace,
  needsInter,
  styleFontFaces,
  styleFontPreload,
} from '../components/studio-styles/style-fonts.ts';
import { styleTokens } from '../components/studio-styles/style-tokens.ts';
import type { NotSetUp } from './public-profile-answer.ts';
import { studioFor } from './public-studio.ts';

// The poster tip receipt (the public board's R1, owner 16 Dec 2026): the receipt wears the Page
// Studio style of the creator's page, Classic when there is none. It reads the style as the page
// itself does (people/[handle]/page.tsx: getPublicProfile, then studioFor, so the switch, the plan
// and a trimmed design are honoured the same way), and swaps only the board's tokens and faces: the
// layout stays. Classic's own values are the receipt sheet's defaults (tip-receipt-poster.css), so
// Classic with every default needs nothing here. Every key and value goes through styleTokens'
// filter and every face comes from the font library: nothing a person typed reaches the sheet.

/** A receipt's look: the creator's style, its CSS, and the one font file to preload. */
export interface ReceiptLook {
  style: StudioStyleId;
  css: string;
  preload: string | null;
}

/** The guard every document-level rule carries (test/shown-page.test.mjs). */
export const ON_SCREEN =
  ":not([style*='display: none'], [style*='display:none'], [style*='display: none'] *, [style*='display:none'] *)";
/** The receipt's root, doubled so the look wins over the sheet's Classic defaults. */
const ROOT = '.tpr.tpr';

/**
 * The board's fixed colours per mode (pb.css .pbcl): the field edge, the chip, the purple wash and
 * the state colours. A style has no values for them, so they follow its mode.
 */
const MODE_FIXED: Record<'light' | 'dark', Record<string, string>> = {
  light: {
    fld: '#8a857d',
    chip: '#e6e4de',
    pl: '#efe6ff',
    bad: '#b3261e',
    badbg: '#fbe3e4',
    warn: '#9a4405',
    warnbg: '#fdf0dc',
    ok: '#137a3f',
  },
  dark: {
    fld: '#77736c',
    chip: '#2a2622',
    pl: '#2e2346',
    bad: '#ff8f87',
    badbg: 'rgba(255,143,135,.12)',
    warn: '#fbbf24',
    warnbg: 'rgba(251,191,36,.12)',
    ok: '#4ade80',
  },
};

/** The receipt paper in light, and always at a business: cream with ink, whatever the style. */
const CREAM: Record<string, string> = {
  rc: '#fbfaf6',
  rcfg: '#0b0b0b',
  rcsub: '#45423d',
  rcdash: '#b9b4ab',
  rcline: '#e4e0d8',
  rcring: 'rgba(0, 0, 0, 0)',
  rcshade: 'rgba(0, 0, 0, 0.45)',
  rcacc: '#7a32f9',
  rcaccfg: '#ffffff',
  rclink: '#5a22cc',
  rcwarn: '#9a4405',
  rcbad: '#b3261e',
  rcnote: '#f1eee7',
  rcedge: '#8a857d',
};

/**
 * The receipt paper in dark (owner, 24 Dec 2026, "Dark receipts approved"): the style's own raised
 * dark surface and ink, its accent on Done. Written out per mode, not with light-dark(): the build
 * rewrites that to follow the sheet's own mode, not one a creator fixed.
 */
const darkPaper = (named: Record<string, string>): Record<string, string> => ({
  rc: named.card2 ?? '',
  rcfg: named.fg ?? '',
  rcsub: named.sub ?? '',
  rcdash: '#7d766b',
  rcline: 'rgba(255, 255, 255, 0.14)',
  rcring: 'rgba(255, 255, 255, 0.09)',
  rcshade: 'rgba(0, 0, 0, 0.8)',
  rcacc: named.acc ?? '',
  rcaccfg: named.accfg ?? '',
  rclink: named.hl ?? '',
  rcwarn: named.warn ?? '',
  rcbad: named.bad ?? '',
  rcnote: named.card ?? '',
  rcedge: named.fld ?? '',
});

/** One mode's tokens as the board's names (pb.css .pbcl): the style's neutrals and accent. */
export function receiptTokens(
  tokens: StudioTokenMap,
  mode: 'light' | 'dark',
): Record<string, string> {
  const pick = (key: string, fallback: string) => tokens[key] ?? fallback;
  const fixed = MODE_FIXED[mode];
  const named: Record<string, string> = {
    bg: pick('bg', ''),
    card: pick('card', ''),
    card2: pick('el2', ''),
    fg: pick('fg', ''),
    sub: pick('fg2', ''),
    mute: pick('fg3', pick('fg2', '')),
    line: pick('line', ''),
    acc: pick('acc', ''),
    accfg: pick('accLabel', ''),
    hl: pick('accText', pick('acc', '')),
    // The paid tick's circle: the page's ink, its initial in the page colour.
    av: pick('fg', ''),
    avfg: pick('bg', ''),
    ...fixed,
  };
  Object.assign(named, mode === 'dark' ? darkPaper(named) : CREAM);
  // styleTokens drops any key or value that is not plain; its prefix becomes the board's.
  const safe: Record<string, string> = {};
  for (const [key, value] of Object.entries(
    styleTokens(
      Object.fromEntries(Object.entries(named).filter(([, v]) => v !== '')),
    ),
  ))
    safe[key.replace(/^--studio-/, '--')] = value;
  return safe;
}

const block = (selector: string, vars: Record<string, string>, extra = '') =>
  `${selector}{${Object.entries(vars)
    .map(([key, value]) => `${key}:${value};`)
    .join('')}${extra}}`;

/** Studio Inter, as frame.css's `--studio-ui`. */
const UI_STACK =
  "'Studio Inter', 'Studio Inter Fallback', system-ui, sans-serif";

/** A display face's stack, as the style sheets write it (giving-look-css.ts). */
const displayStack = (face: StudioFont) =>
  `'Studio ${face.name}', 'Studio ${face.name} Fallback', ${
    face.category === 'serif' ? 'Georgia, serif' : UI_STACK
  }`;

/** A style's faces (not Classic's, which are the site's own and already load). */
export function lookFaces(style: StudioStyleId, name: string) {
  const face = displayFace(style);
  // A name the display face can't draw is set in Inter, whole (style-fonts.ts needsInter).
  const display = face && !needsInter(style, name) ? face : null;
  return {
    fontFace: styleFontFaces(style),
    display: display ? displayStack(display) : UI_STACK,
    weight: display ? display.headingWeight : 700,
    ui: UI_STACK,
  };
}

function fontCss(style: StudioStyleId, name: string): string {
  const { fontFace, display, weight, ui } = lookFaces(style, name);
  return `${fontFace}${ROOT}{--rdisp:${display};--rdispw:${weight};--rui:${ui};}`;
}

/**
 * The look of a receipt to `profile`'s page, or null for Classic with every default (the sheet's
 * own values, light or dark as the device is). `name` is the recipient's display name, for the
 * face that sets it.
 */
export function receiptLook(
  /** getPublicProfile's answer. */
  profile: PublicProfile | { movedTo: string } | NotSetUp | null,
  apiOrigin: string,
): ReceiptLook | null {
  if (!profile || 'movedTo' in profile || 'notSetUp' in profile) return null;
  const studio = studioFor(profile, {
    apiOrigin,
    labImages: false,
  });
  if (!studio) return null;
  const { style, mode, accent } = studio.document;
  // Classic's purple, light or dark as the device is: the sheet's own values.
  if (style === 'classic' && accent === null && mode === 'auto') return null;
  const light = receiptTokens(studio.palette.light, 'light');
  const dark = receiptTokens(studio.palette.dark, 'dark');
  const html = `html:has(.tpr${ON_SCREEN})`;
  const paint = (m: 'light' | 'dark', vars: Record<string, string>) =>
    block(ROOT, vars, `color-scheme:${m};`) +
    `${html}{background:${vars['--bg'] ?? 'inherit'};}`;
  const colours =
    mode === 'auto'
      ? `${paint('light', light)}@media (prefers-color-scheme: dark){${paint('dark', dark)}}`
      : paint(mode, mode === 'dark' ? dark : light);
  const classic = style === 'classic';
  return {
    style,
    css: colours + (classic ? '' : fontCss(style, profile.displayName)),
    preload: classic ? null : styleFontPreload(style, profile.displayName),
  };
}

// Kept in its own small file so the receipt page can use it without the look's font tables.
export { receiptScene } from './receipt-scene.ts';
