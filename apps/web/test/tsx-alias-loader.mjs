// A module loader for tests that render real TSX components: resolves the app's `@/` alias and
// extensionless imports to the .ts/.tsx files, and transpiles TSX with the project's TypeScript.
// Register it with `register('./tsx-alias-loader.mjs', import.meta.url)` before importing.
import { existsSync, readFileSync } from 'node:fs';
import { createRequire } from 'node:module';
import { fileURLToPath } from 'node:url';

const require = createRequire(import.meta.url);
const ts = require('typescript');
const src = new URL('../src/', import.meta.url);
const tries = ['', '.ts', '.tsx', '/index.ts', '/index.tsx'];

function probe(base) {
  for (const end of tries) {
    const url = new URL(base.href + end);
    if (existsSync(fileURLToPath(url)) && /\.tsx?$/.test(url.pathname))
      return url.href;
  }
  return null;
}

export async function resolve(specifier, context, next) {
  let base = null;
  if (specifier.startsWith('@/')) base = new URL(specifier.slice(2), src);
  else if (specifier.startsWith('.') && context.parentURL?.startsWith('file:'))
    base = new URL(specifier, context.parentURL);
  const found = base && probe(base);
  if (found) return { url: found, shortCircuit: true, format: 'module' };
  // A stylesheet a component imports for the page: nothing to load in a test.
  if (specifier.endsWith('.css'))
    return {
      url: new URL('./next-stub.mjs?css', import.meta.url).href,
      shortCircuit: true,
      format: 'module',
    };
  if (
    specifier === 'next/link' ||
    specifier === 'next/navigation' ||
    specifier === 'next/dynamic' ||
    specifier === 'next/image'
  )
    return {
      url: new URL(`./next-stub.mjs?${specifier}`, import.meta.url).href,
      shortCircuit: true,
      format: 'module',
    };
  return next(specifier, context);
}

export async function load(url, context, next) {
  if (url.includes('next-stub.mjs'))
    return {
      format: 'module',
      shortCircuit: true,
      source: url.endsWith('link')
        ? "import { createElement } from 'react'; export default function Link({ href, ...r }) { return createElement('a', { href, ...r }); }"
        : url.endsWith('image')
          ? "import { createElement } from 'react'; export default function Image({ src, alt, unoptimized, priority, ...r }) { return createElement('img', { src, alt, ...r }); }"
          : url.endsWith('css')
            ? 'export default {};'
            : url.endsWith('dynamic')
              ? 'export default function dynamic() { return () => null; }'
              : 'export const useRouter = () => ({ push() {}, replace() {}, back() {} }); export const usePathname = () => "/"; export const useParams = () => ({}); export const useSearchParams = () => new URLSearchParams();',
    };
  if (
    /\.tsx?$/.test(url) &&
    url.startsWith('file:') &&
    !url.includes('/node_modules/')
  ) {
    const source = ts.transpileModule(
      readFileSync(fileURLToPath(url), 'utf8'),
      {
        fileName: fileURLToPath(url),
        compilerOptions: {
          jsx: ts.JsxEmit.ReactJSX,
          module: ts.ModuleKind.ES2022,
          target: ts.ScriptTarget.ES2022,
        },
      },
    ).outputText;
    return { format: 'module', shortCircuit: true, source };
  }
  return next(url, context);
}
