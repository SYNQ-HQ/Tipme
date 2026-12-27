import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { register } from 'node:module';
import { test } from 'node:test';

// The website's other pages in the home page's look (owner, 27 Dec 2026), behind public_redesign.
register('./tsx-alias-loader.mjs', import.meta.url);
const { createElement: h } = await import('react');
const { renderToStaticMarkup } = await import('react-dom/server');
const load = (name) => import(`../src/components/site/${name}.tsx`);
const { SiteFrame } = await load('site-frame');
const { SiteLegal } = await load('site-legal');
const { SiteCareers } = await load('site-careers');
const { SiteRole } = await load('site-role');
const { MobileMenu } =
  await import('../src/components/landing/mobile-menu.tsx');
const { careerRoles } = await import('../src/lib/careers/roles.ts');

const html = (element) => renderToStaticMarkup(element);
const source = (path) =>
  readFileSync(new URL(`../src/${path}`, import.meta.url), 'utf8');
const hrefs = (text) => [...text.matchAll(/href="([^"]*)"/g)].map((m) => m[1]);

test('the frame is the home page’s, and its links lead back to the home page’s sections', () => {
  const out = html(h(SiteFrame, null, h('h1', null, 'Hello')));
  const nav = out.slice(out.indexOf('<header'), out.indexOf('<main'));
  for (const href of ['/', '/#how', '/#pricing', '/#faq', '/#business'])
    assert.ok(hrefs(nav).includes(href), href);
  assert.ok(hrefs(nav).includes('/sign-in'));
  assert.ok(hrefs(nav).includes('/sign-up'));
  // A bare "#how" would lead nowhere on these pages.
  assert.deepEqual(
    hrefs(nav).filter((href) =>
      /^#(how|pricing|faq|business|claim)$/.test(href),
    ),
    [],
  );
  assert.match(out, /<main id="main" tabindex="-1"[^>]*><h1>Hello<\/h1>/);
  assert.match(out, /aria-label="Footer"/);
});

test('every page leads to the others, which Home’s menu and footer don’t', () => {
  const out = html(h(SiteFrame, null, h('h1', null, 'Hello')));
  const more = out.slice(out.indexOf('aria-label="More about TipMe"'));
  assert.deepEqual(hrefs(more.slice(0, more.indexOf('</nav>'))), [
    '/for-creators',
    '/for-businesses',
    '/pro',
  ]);
});

// The page driver looks for its reveals once, when the page starts. A card that streams in after that
// (it waits for the release flags) would stay invisible for good (review, 27 Dec 2026).
test('nothing that waits for the release flags is hidden until it is revealed', () => {
  for (const file of ['site-businesses', 'site-interest'])
    assert.doesNotMatch(
      source(`components/site/${file}.tsx`),
      /className="[^"]*\br[sl]\b/,
      file,
    );
});

// Home stays in the document, hidden, after a link is followed: with its group's name, one closes the other.
test('Pro’s questions are a group of their own', () => {
  assert.doesNotMatch(source('components/site/site-pro.tsx'), /name="faq"/);
});

test('the home page’s own menu keeps its own links', () => {
  const out = html(h(MobileMenu));
  for (const href of ['#how', '#pricing', '#faq', '#business', '#claim'])
    assert.ok(hrefs(out).includes(href), href);
});

const sections = [
  h(
    'section',
    { key: 'a', 'aria-labelledby': 'fees' },
    h('h2', { id: 'fees' }, 'Fees'),
    h('p', null, 'Words.'),
  ),
  h(
    'section',
    { key: 'b', 'aria-labelledby': 'refunds' },
    h('h2', { id: 'refunds' }, 'Refunds and chargebacks'),
    h('p', null, 'More words.'),
  ),
];

test('a legal page lists every section it holds, in order, each a link to it', () => {
  const out = html(h(SiteLegal, { title: 'Terms of use' }, sections));
  const list = out.slice(
    out.indexOf('aria-label="On this page"'),
    out.indexOf('</nav>'),
  );
  assert.deepEqual(hrefs(list), ['#fees', '#refunds']);
  assert.match(list, />Fees<.*>Refunds and chargebacks</);
  assert.match(out, /<h1[^>]*>Terms of use<\/h1>/);
  assert.match(out, /We are finalising our full terms of use/);
  assert.match(out, /<p>More words\.<\/p>/);
});

test('careers: each open role opens its page, and none says so', () => {
  const [role] = careerRoles();
  const out = html(h(SiteCareers, { roles: [role] }));
  assert.ok(hrefs(out).includes(`/careers/${role.slug}`));
  // The row's own words are its link's name, so what is seen is what is said.
  assert.ok(out.includes(role.title));
  assert.doesNotMatch(out, /aria-label="View role/);
  assert.match(out, /<ul[^>]*aria-label="Open roles"/);
  const none = html(h(SiteCareers, { roles: [] }));
  assert.match(none, /role="status"[^>]*>There are no open roles right now/);
  assert.doesNotMatch(none, /<ul/);
});

test('careers: a filled role stays listed and says the interviews are done', () => {
  const role = { ...careerRoles()[0], filled: true };
  const list = html(h(SiteCareers, { roles: [], filled: [role] }));
  assert.match(list, /There are no open roles right now/);
  assert.match(list, /<ul[^>]*aria-label="Filled roles"/);
  assert.ok(hrefs(list).includes(`/careers/${role.slug}`));
  const one = html(h(SiteRole, { role, open: false }));
  for (const out of [list, one]) {
    assert.match(
      out,
      /This role is filled\. The interviews are done and our new team members have joined\./,
    );
    assert.doesNotMatch(out, /Interviews begin|mailto:/);
  }
  assert.match(one, /<dt>Interviews<\/dt><dd>Done<\/dd>/);
});

test('a role: every section once and listed; closed, no way to apply is left', () => {
  const role = { ...careerRoles()[0], filled: undefined };
  const open = html(h(SiteRole, { role, open: true }));
  for (const section of role.sections) {
    assert.ok(open.includes(`id="${section.id}"`), section.id);
    assert.ok(hrefs(open).includes(`#${section.id}`), section.id);
  }
  assert.match(open, /href="mailto:/);
  assert.ok(open.includes(role.applyEmail));
  // The Apply button comes straight after the numbered steps.
  assert.match(open, /<\/ol><div class="st-apply/);

  const closed = html(h(SiteRole, { role, open: false }));
  assert.doesNotMatch(closed, /mailto:|Apply by email/);
  assert.ok(!closed.includes(role.applyEmail));
  assert.match(closed, /Applications for this role have closed\./);
});

test('each page picks its look from the public_redesign switch', () => {
  for (const page of [
    'app/pro/page.tsx',
    'app/for-creators/page.tsx',
    'app/for-businesses/page.tsx',
    'app/careers/page.tsx',
    'app/careers/[slug]/page.tsx',
    'components/legal-placeholder.tsx',
  ])
    assert.match(source(page), /await getPublicRedesignOn\(\)/, page);
});

test('every rule of the pages’ sheet sits under their own frame, so Home can’t change', () => {
  const css = source('components/site/site.css')
    .replace(/\/\*[\s\S]*?\*\//g, '')
    .replace(/@(media|keyframes)[^{]*\{/g, '{');
  const selectors = [...css.matchAll(/(?<=^|[{}])\s*([^@{}\s][^{}]*)\{/g)]
    .map((m) => m[1].trim())
    .filter((s) => !/^(from|to|\d+%)/.test(s));
  assert.ok(selectors.length > 40);
  for (const selector of selectors)
    for (const part of selector.split(/,(?![^(]*\))/))
      assert.match(part.trim(), /^(html[^ ]* )?\.lp\.st\b/, part.trim());
});
