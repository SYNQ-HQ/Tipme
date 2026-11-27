import {
  STUDIO_STYLES,
  studioTokens,
  type PublicGivingPage,
  type StudioFont,
} from '@tipme/contracts';
import {
  displayFace,
  needsInter,
  styleFontFaces,
  styleFontPreload,
} from '../../components/studio-styles/style-fonts.ts';
import {
  chromeCss,
  modeTokens,
  styleTokens,
} from '../../components/studio-styles/style-tokens.ts';

// TipMe Giving, Task 9 (spec §6.1 "Look", §9a): a giving page wears the organisation's Page Studio
// style the way a styled tip page does (components/studio-styles/style-page.tsx): the style's
// tokens for its mode as `--studio-*` on the page root, the page's neutrals on the site's header
// (chromeCss), and `@font-face` plus one preload for Studio Inter and the style's display face
// (style-fonts.ts). The API already sends the look its plan allows (Free, or Pro lapsed, is
// Classic; Task 8). A giving page has no mode setting, so it takes the style's natural mode (Stage
// is dark). Classic is today's site: its tokens are the site's own and its fonts already load.
// giving.css maps the tokens and fonts onto the site's, so the shared keys and fields take them.

type Look = PublicGivingPage['organisation']['look'];

/** The guard every document-level rule carries (test/shown-page.test.mjs). */
const ON_SCREEN =
  ":not([style*='display: none'], [style*='display:none'], [style*='display: none'] *, [style*='display:none'] *)";
const MARKER = `.giving-public[data-look]${ON_SCREEN}`;

/** Studio Inter, as frame.css's `--studio-ui`. */
const UI_STACK =
  "'Studio Inter', 'Studio Inter Fallback', system-ui, sans-serif";

/** A display face's stack, as the style sheets write it (journal.css, signboard.css). */
const displayStack = (face: StudioFont) =>
  `'Studio ${face.name}', 'Studio ${face.name} Fallback', ${
    face.category === 'serif' ? 'Georgia, serif' : UI_STACK
  }`;

/** The style's faces in the site's font tokens; a name the display face can't draw is Inter. */
function fontCss(look: Look, name: string): string {
  const face = displayFace(look.style);
  const scope = `.giving-public[data-look='${look.style}']`;
  const vars =
    `--font-editorial:${face ? displayStack(face) : UI_STACK};` +
    `--font-interface:${UI_STACK};--font-body:${UI_STACK};--font-money:${UI_STACK};` +
    // Inter sets headings at 700 (frame.css's fallback weight); a display face at its own.
    `--giving-display-weight:${face ? face.headingWeight : 700};`;
  const fallback = needsInter(look.style, name)
    ? `${scope} .giving-header__name{font-family:${UI_STACK};font-weight:700;}`
    : '';
  return `${styleFontFaces(look.style)}${scope}{${vars}font-family:${UI_STACK};}${fallback}`;
}

/**
 * The page's look: its mode, its `--studio-*` tokens (for the root's `style`), the CSS for the
 * `<style>` beside it, and the one font file to preload (null for Classic). Every token key and
 * value comes from the registry through `styleTokens`' filter, and every font from the font
 * library: nothing an organisation typed reaches the stylesheet.
 */
export function givingLook(
  look: Look,
  name: string,
): {
  mode: 'light' | 'dark';
  tokens: Record<`--studio-${string}`, string>;
  css: string;
  fontPreload: string | null;
} {
  const mode = STUDIO_STYLES[look.style].naturalMode;
  const palette = studioTokens(look.style, look.accent);
  const classic = look.style === 'classic';
  return {
    mode,
    tokens: styleTokens(modeTokens(look.style, palette, mode)),
    css:
      chromeCss(look.style, palette, mode, MARKER) +
      (classic ? '' : fontCss(look, name)),
    fontPreload: classic ? null : styleFontPreload(look.style, name),
  };
}

/** An organisation's logo or cover as the API serves it (Task 3); anything else is dropped. */
export function givingImageSource(
  path: string | null | undefined,
  apiOrigin: string,
): string | null {
  return path &&
    /^\/v1\/giving-images\/[0-9a-f-]{36}\/(?:logo|cover)\/\d+\.webp$/.test(path)
    ? `${apiOrigin}${path}`
    : null;
}
