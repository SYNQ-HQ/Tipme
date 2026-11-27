import { studioTokens, type PublicGivingPage } from '@tipme/contracts';
import {
  modeTokens,
  styleTokens,
} from '../../components/studio-styles/style-tokens.ts';

// TipMe Giving, Task 9 (spec §6.1 "Look", §9a): a giving page wears the organisation's look as
// Page Studio tokens. The API already sends the look its plan allows (Free, or Pro lapsed, is
// Classic; Task 8), so this applies it as given. Classic's tokens are today's site tokens, so a
// Free page looks like every other TipMe page. Light only: the site has no dark theme, and the
// shared keys and fields draw light materials.

type Look = PublicGivingPage['organisation']['look'];

/** The guard every document-level rule carries (test/shown-page.test.mjs). */
const ON_SCREEN =
  ":not([style*='display: none'], [style*='display:none'], [style*='display: none'] *, [style*='display:none'] *)";

/**
 * The page neutrals the site's header takes, as on a styled tip page (frame.css, ruling P): each
 * site token from the first of its style keys the style has (giving.css maps the page the same way).
 */
const CHROME: [site: string, keys: string[]][] = [
  ['--canvas', ['bg']],
  ['--surface-raised', ['card']],
  ['--surface-recessed', ['el2']],
  ['--text-primary', ['fg']],
  ['--text-secondary', ['fg2']],
  ['--edge-hairline', ['hair', 'line']],
];

/**
 * The look's tokens as `--studio-*` on the page, and its neutrals on the site's header. Every key
 * and value comes from the style registry and passes `styleTokens`' filter: nothing an
 * organisation typed reaches the stylesheet.
 */
export function givingLookCss(look: Look): string {
  const tokens = modeTokens(
    look.style,
    studioTokens(look.style, look.accent),
    'light',
  );
  const safe = styleTokens(tokens);
  const page = Object.entries(safe)
    .map(([key, value]) => `${key}:${value};`)
    .join('');
  const chrome = CHROME.map(([site, keys]) => {
    const value = keys
      .map((key) => safe[`--studio-${key}`])
      .find((v) => v !== undefined);
    return value === undefined ? '' : `${site}:${value};`;
  }).join('');
  const marker = `.giving-public[data-look]${ON_SCREEN}`;
  return (
    `.giving-public[data-look]{${page}}` +
    `html:has(${marker}){background:${safe['--studio-bg'] ?? '#f3f2ee'};}` +
    `html:has(${marker}) .site-header{${chrome}}`
  );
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
