// What every What's new page must be, whatever the feed held (public API step 13, review round 1):
// the rules a page built from the live feed is held to at deploy time, when its notes, day headings
// and the not-open line are whatever production says. The committed copy is checked word for word
// in content.test.mjs on top of these.
import assert from 'node:assert/strict';
import { createRequire } from 'node:module';

const DAY =
  /^## ([1-9]|[12]\d|3[01]) (January|February|March|April|May|June|July|August|September|October|November|December) 20\d\d$/;
const HEAD = [
  '---',
  "title: What's new",
  'description: Changes for developers, newest first. From TipMe’s own changelog.',
  '---',
  '',
  '{/* Made by scripts/whats-new.mjs from the changelog feed. Do not edit by hand: change the entry in Ops → Changelog. */}',
  '',
];
const COMPONENTS = new Set(['NotOpenYet', 'NothingYet']);

/** Asserts the page's shape: front matter, the comment, then the empty state or Lagos-day groups. */
export function assertWhatsNewShape(text) {
  const lines = text.split('\n');
  assert.deepEqual(lines.slice(0, HEAD.length), HEAD, 'front matter');
  const body = lines.slice(HEAD.length).filter((l) => l !== '');
  if (body[0] === '<NothingYet />') {
    assert.deepEqual(body, ['<NothingYet />'], 'the empty state stands alone');
    return;
  }
  const rest = body[0] === '<NotOpenYet />' ? body.slice(1) : body;
  assert.ok(rest.length > 0 && DAY.test(rest[0]), 'starts with a day');
  const days = [];
  let bullets = 0;
  for (const l of rest) {
    if (DAY.test(l)) days.push(Date.parse(l.slice(3)));
    else if (l.startsWith('- ')) bullets += 1;
    else assert.fail(`not a day heading or a note: ${l}`);
  }
  for (let i = 1; i < days.length; i += 1)
    assert.ok(days[i] < days[i - 1], 'days newest first, each once');
  assert.ok(bullets >= days.length && bullets <= 100, 'one to 100 notes');
}

/**
 * Compiles the page as the docs build does (MDX with GFM) and asserts nothing in it can run: no
 * import or export, no expression but the "Made by" comment, no tag but the two page components,
 * no raw HTML, no image, and every link on the docs.
 */
export async function assertWhatsNewSafe(text) {
  const require = createRequire(import.meta.url);
  const from = (pkg) => createRequire(require.resolve(`${pkg}/package.json`));
  const { compile } = await import(from('fumadocs-mdx').resolve('@mdx-js/mdx'));
  const gfm = (await import(from('fumadocs-core').resolve('remark-gfm')))
    .default;
  const page = text.replace(/^---\n[\s\S]*?\n---\n/, '');
  const nodes = [];
  const collect = () => (tree) => {
    const walk = (n) => {
      nodes.push(n);
      for (const c of n.children ?? []) walk(c);
    };
    walk(tree);
  };
  await compile(page, { remarkPlugins: [gfm, collect] });
  const expressions = nodes.filter((n) =>
    ['mdxFlowExpression', 'mdxTextExpression'].includes(n.type),
  );
  assert.equal(expressions.length, 1, 'only the comment is an expression');
  assert.match(expressions[0].value, /^\/\* Made by /);
  for (const n of nodes) {
    assert.ok(
      !['mdxjsEsm', 'html', 'image', 'imageReference'].includes(n.type),
      n.type,
    );
    if (n.type === 'mdxJsxFlowElement' || n.type === 'mdxJsxTextElement')
      assert.ok(COMPONENTS.has(n.name), `tag <${n.name}>`);
    if (n.type === 'link')
      assert.match(
        n.url,
        /^(https:\/\/docs\.usetipme\.xyz(\/|$)|\/(?![/\\]))/,
        n.url,
      );
  }
}
