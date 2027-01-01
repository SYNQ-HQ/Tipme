// Shared by the landing render tests: the landing components are TSX with the `@/` alias, so each
// is transpiled with the project's TypeScript into a per-process cache folder (see
// careers-render.mjs for why per-process), with its imports pointed at the real .ts modules and
// `next/link` as a plain <a>. Rendered to the HTML a visitor's first response holds.
import {
  mkdirSync,
  mkdtempSync,
  readFileSync,
  rmSync,
  writeFileSync,
} from 'node:fs';
import { fileURLToPath, pathToFileURL } from 'node:url';
import { createRequire } from 'node:module';

const require = createRequire(import.meta.url);
const ts = require('typescript');
const src = new URL('../src/', import.meta.url);
const cache = new URL('../node_modules/.cache/', import.meta.url);
mkdirSync(cache, { recursive: true });
const dir = mkdtempSync(fileURLToPath(new URL('landing-test-', cache)));
process.on('exit', () => rmSync(dir, { recursive: true, force: true }));
const out = pathToFileURL(`${dir}/`);
writeFileSync(
  new URL('next-link.mjs', out),
  "import { createElement } from 'react';\nexport default function Link({ href, ...rest }) { return createElement('a', { href, ...rest }); }\n",
);
writeFileSync(
  new URL('next-navigation.mjs', out),
  "export function useRouter() { return { push() {}, replace() {}, back() {} }; }\nexport function usePathname() { return '/'; }\n",
);

function build(name, from) {
  let js = ts.transpileModule(readFileSync(new URL(from, src), 'utf8'), {
    compilerOptions: {
      jsx: ts.JsxEmit.ReactJSX,
      module: ts.ModuleKind.ES2022,
      target: ts.ScriptTarget.ES2022,
    },
  }).outputText;
  js = js
    .replace(/'@\/lib\/landing\/([a-z-]+)'/g, (_, file) =>
      JSON.stringify(new URL(`lib/landing/${file}.ts`, src).href),
    )
    .replace(
      /'@\/lib\/fee-share'/g,
      JSON.stringify(new URL('lib/fee-share.ts', src).href),
    )
    .replace(/'@\/components\/brand'/g, "'./brand.mjs'")
    .replace(/'@\/components\/landing\/([a-z-]+)'/g, "'./$1.mjs'")
    .replace(/'\.\/([a-z-]+)'/g, "'./$1.mjs'")
    .replaceAll("'next/link'", "'./next-link.mjs'")
    .replaceAll("'next/navigation'", "'./next-navigation.mjs'");
  writeFileSync(new URL(name, out), js);
}

const FILES = [
  'with-fees',
  'sticker',
  'pill',
  'styled-qr',
  'handle-text',
  'hero-poster',
  'hero',
  'statement',
  'journey-mascot',
  'money-journey',
  'creator-strip',
  'business-band',
  'pricing',
  'faq-accordion',
  'faq',
  'footer',
  'apps-soon',
  'wordmark',
  'theme-toggle',
  'mobile-menu',
  'nav',
  'claim-form',
  'note-ticker',
  'how-tabs',
  'how-it-works',
  'play-state',
  'fee-calc',
  'hold-to-tip',
  'qr-flip',
  'note-stack',
  'play-bento',
  'phone-mock',
  'floating-cards',
  'live-tips',
  'who-carousel',
  'final-link',
  'final-fx',
  'final-cta',
];
build('brand.mjs', 'components/brand.tsx');
for (const f of FILES) build(`${f}.mjs`, `components/landing/${f}.tsx`);
const load = (f) => import(new URL(`${f}.mjs`, out));

export const { Sticker } = await load('sticker');
export const { Pill } = await load('pill');
export const { StyledQr } = await load('styled-qr');
export const { HandleText } = await load('handle-text');
export const { Hero } = await load('hero');
export const { Statement } = await load('statement');
export const { MoneyJourney } = await load('money-journey');
export const { CreatorStrip, CreatorCard } = await load('creator-strip');
export const { BusinessBand } = await load('business-band');
export const { Pricing } = await load('pricing');
export const { Faq } = await load('faq');
export const { Footer } = await load('footer');
export const { AppsSoon } = await load('apps-soon');
export const { Wordmark } = await load('wordmark');
export const { Nav } = await load('nav');
export const { ClaimForm } = await load('claim-form');
export const { NoteTicker } = await load('note-ticker');
export const { HowItWorks } = await load('how-it-works');
export const { PlayBento } = await load('play-bento');
export const { LiveTips } = await load('live-tips');
export const { PhoneMock } = await load('phone-mock');
export const { WhoCarousel } = await load('who-carousel');
export const { FinalCta } = await load('final-cta');
export const { renderToStaticMarkup } = require('react-dom/server');
export const { createElement } = require('react');
