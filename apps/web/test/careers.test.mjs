import assert from 'node:assert/strict';
import { mkdirSync, readFileSync, writeFileSync } from 'node:fs';
import { createRequire } from 'node:module';
import { test } from 'node:test';
import {
  isOpen,
  jobPostingJsonLd,
  longDate,
  mailtoHref,
  openRoles,
  roleDescription,
  roleBySlug,
} from '../src/lib/careers/careers.ts';
import { CAREER_ROLES } from '../src/lib/careers/roles.ts';
import { sitemapFor } from '../src/lib/seo.ts';

const role = roleBySlug('business-relationship-manager');
const withClose = (closesOn) => ({ ...role, closesOn });

/** Every string in a value, however deep. */
function strings(value, found = []) {
  if (typeof value === 'string') found.push(value);
  else if (Array.isArray(value)) for (const v of value) strings(v, found);
  else if (value && typeof value === 'object')
    for (const v of Object.values(value)) strings(v, found);
  return found;
}

test('no published string holds a bracketed placeholder', () => {
  for (const text of strings(CAREER_ROLES))
    assert.doesNotMatch(text, /[[\]]/, `placeholder left in: ${text}`);
});

test('the guard catches a placeholder if one is added', () => {
  const bad = { ...role, offer: { ...role.offer, items: ['[salary range]'] } };
  assert.ok(strings(bad).some((t) => /[[\]]/.test(t)));
});

test('slugs are unique and URL-safe', () => {
  const slugs = CAREER_ROLES.map((r) => r.slug);
  assert.equal(new Set(slugs).size, slugs.length);
  for (const slug of slugs) assert.match(slug, /^[a-z0-9]+(-[a-z0-9]+)*$/);
});

test('the title is the owner’s, with (BRM)', () => {
  assert.equal(role.title, 'Business Relationship Manager (BRM)');
  assert.equal(role.slug, 'business-relationship-manager');
});

test('the open/closed answer is rebuilt within 15 minutes of the clock', () => {
  const text = readFileSync(
    new URL('../src/lib/careers/open-now.ts', import.meta.url),
    'utf8',
  );
  const life = text.match(/cacheLife\(\{([^}]*)\}\)/);
  assert.ok(life, 'cacheLife takes an explicit profile, not a named one');
  const secs = (key) =>
    Number(life[1].match(new RegExp(`${key}:\\s*(\\d+)`))?.[1]);
  assert.ok(secs('revalidate') <= 900, 'revalidate is at most 900 s');
  assert.ok(secs('expire') <= 900, 'a stale copy is never served after 900 s');
  assert.match(text, /openRoles\(new Date\(\)\)/);
});

test('a closed role is not described as open to applications', () => {
  assert.match(roleDescription(role, true), /Apply by email/);
  assert.doesNotMatch(roleDescription(role, false), /Apply by email/);
  assert.match(roleDescription(role, false), /closed/);
});

test('the owner words with the briefed edits only', () => {
  assert.equal(role.employmentType, 'Contract, renewable every 3 months');
  assert.match(role.who.items[0], /^One to two years/);
  assert.equal(role.applyEmail, 'hr@usetipme.xyz');
  for (const text of strings(role))
    assert.doesNotMatch(text, /HR@|Dec 1, 2026|@Someone/);
  assert.match(role.success.intro, /^In your first 90 days/);
});

test('a role with no closing date stays open; one closes after its last day, in Lagos', () => {
  assert.equal(role.closesOn, undefined);
  assert.equal(isOpen(role, new Date('2031-01-01T00:00:00Z')), true);
  const r = withClose('2026-12-20');
  assert.equal(isOpen(r, new Date('2026-12-20T22:59:00Z')), true); // 23:59 in Lagos
  assert.equal(isOpen(r, new Date('2026-12-20T23:00:00Z')), false); // 00:00 on the 21st
  assert.equal(isOpen(r, new Date('2026-12-01T10:00:00Z')), true);
  assert.deepEqual(openRoles(new Date('2027-01-01T00:00:00Z'), [r]), []);
  assert.deepEqual(openRoles(new Date('2026-12-02T00:00:00Z'), [r]), [r]);
});

test('the Apply link is a mailto with the encoded subject', () => {
  assert.equal(
    mailtoHref(role),
    'mailto:hr@usetipme.xyz?subject=BRM%20Application%20%E2%80%93%20',
  );
});

test('dates read as the owner wrote them', () => {
  assert.equal(longDate('2026-12-07'), 'Monday, 7 December 2026');
});

test('the job posting says only what the content says', () => {
  const posting = jobPostingJsonLd(role, 'https://www.usetipme.xyz');
  assert.equal(posting['@type'], 'JobPosting');
  assert.equal(posting.datePosted, '2026-12-01');
  assert.equal(posting.employmentType, 'CONTRACTOR');
  assert.equal(posting.jobLocationType, 'TELECOMMUTE');
  assert.equal(posting.applicantLocationRequirements.name, 'Nigeria');
  assert.equal(posting.jobLocation.address.addressLocality, 'Uyo');
  assert.equal(posting.jobLocation.address.addressCountry, 'NG');
  assert.equal(posting.hiringOrganization.name, 'TipMe');
  assert.ok(!('baseSalary' in posting));
  assert.ok(!('validThrough' in posting));
  assert.equal(posting.hiringOrganization.url, 'https://www.usetipme.xyz/');
  // The end of the closing day in Lagos (UTC+1), the same moment the page closes.
  const closing = jobPostingJsonLd(withClose('2026-12-20'), 'https://x.test');
  assert.equal(closing.validThrough, '2026-12-20T23:59:59+01:00');
  assert.equal(
    new Date(closing.validThrough).getTime(),
    Date.parse('2026-12-20T22:59:59Z'),
  );
});

test('the sitemap lists the careers page and each open role', () => {
  const urls = sitemapFor({
    indexing: true,
    origin: 'https://www.usetipme.xyz',
    now: new Date('2026-12-02T00:00:00Z'),
  }).map((entry) => entry.url);
  assert.ok(urls.includes('https://www.usetipme.xyz/careers'));
  assert.ok(
    urls.includes(
      'https://www.usetipme.xyz/careers/business-relationship-manager',
    ),
  );
});

// The components are TSX with the `@/` alias: transpiled into a cache folder (as cover-component
// does), then rendered to the HTML a visitor's first response holds. `next/link` is a plain <a>.
const require = createRequire(import.meta.url);
const ts = require('typescript');
const src = new URL('../src/', import.meta.url);
const out = new URL('../node_modules/.cache/careers-test/', import.meta.url);
mkdirSync(out, { recursive: true });
writeFileSync(
  new URL('next-link.mjs', out),
  "import { createElement } from 'react';\nexport default function Link({ href, ...rest }) { return createElement('a', { href, ...rest }); }\n",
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
    .replaceAll("'@/lib/careers/careers'", "'./careers.mjs'")
    .replaceAll("'next/link'", "'./next-link.mjs'");
  writeFileSync(new URL(name, out), js);
}
writeFileSync(
  new URL('careers.mjs', out),
  ts.transpileModule(
    readFileSync(new URL('lib/careers/careers.ts', src), 'utf8').replace(
      "'./roles.ts'",
      "'./roles.mjs'",
    ),
    {
      compilerOptions: {
        module: ts.ModuleKind.ES2022,
        target: ts.ScriptTarget.ES2022,
      },
    },
  ).outputText,
);
writeFileSync(
  new URL('roles.mjs', out),
  ts.transpileModule(
    readFileSync(new URL('lib/careers/roles.ts', src), 'utf8'),
    {
      compilerOptions: {
        module: ts.ModuleKind.ES2022,
        target: ts.ScriptTarget.ES2022,
      },
    },
  ).outputText,
);
build('careers-list.mjs', 'components/careers/careers-list.tsx');
build('role-detail.mjs', 'components/careers/role-detail.tsx');
const { CareersList } = await import(new URL('careers-list.mjs', out));
const { RoleDetail } = await import(new URL('role-detail.mjs', out));
const { renderToStaticMarkup } = require('react-dom/server');
const { createElement } = require('react');

test('the careers list shows the role as a card that opens its page', () => {
  const html = renderToStaticMarkup(
    createElement(CareersList, { roles: CAREER_ROLES }),
  );
  assert.match(html, /Business Relationship Manager/);
  assert.match(html, /Growth and Partnerships/);
  assert.match(html, /Uyo, Nigeria \/ Remote/);
  assert.match(html, /Interviews begin Monday, 7 December 2026/);
  assert.match(html, /href="\/careers\/business-relationship-manager"/);
});

test('with no open role the list says so', () => {
  const html = renderToStaticMarkup(createElement(CareersList, { roles: [] }));
  assert.match(html, /There are no open roles right now/);
  assert.doesNotMatch(html, /<ul/);
});

test('the role page renders every section, the mailto and the visible address', () => {
  const html = renderToStaticMarkup(
    createElement(RoleDetail, { role, open: true }),
  );
  for (const heading of [
    'About TipMe and the role',
    'What you will do',
    'Who you are',
    'Nice to have',
    'What success looks like',
    'What we offer',
    'How to apply',
  ])
    assert.match(html, new RegExp(`<h2[^>]*>${heading}</h2>`), heading);
  for (const row of role.success.rows) assert.ok(html.includes(row.when));
  assert.match(html, /<th scope="col">When<\/th>/);
  assert.match(
    html,
    /href="mailto:hr@usetipme\.xyz\?subject=BRM%20Application%20%E2%80%93%20"/,
  );
  assert.match(html, />Apply by email</);
  assert.match(html, /<span class="role-email">hr@usetipme\.xyz<\/span>/);
  assert.match(html, /<a href="\/">www\.usetipme\.xyz<\/a>/);
  assert.match(html, /Together, we build bigger\./);
  assert.doesNotMatch(html, /\[|Applications close/);
});

test('a closed role keeps its words but loses the way to apply', () => {
  const html = renderToStaticMarkup(
    createElement(RoleDetail, { role, open: false }),
  );
  assert.match(html, /Applications for this role have closed/);
  assert.doesNotMatch(html, /mailto:|Apply by email|hr@usetipme/);
  assert.doesNotMatch(html, /Email your resume|Send your resume/);
  assert.doesNotMatch(html, /<ol/);
  assert.match(html, /Together, we build bigger\./);
});

// The owner's 1 Dec update: pay, benefits and the KPI line are settled; the apply intro asks for
// the resume only. Location requirement and closing date are still unset, so still left out.
test('the 1 Dec update: pay, benefits, the KPI line and the apply intro', () => {
  assert.equal(
    role.offer.items[0],
    'A competitive package: ₦70,000 – ₦100,000 plus commission / performance bonus',
  );
  assert.equal(
    role.offer.items.at(-1),
    'Benefits: Flexible work, data/transport allowance, equipment',
  );
  assert.equal(role.offer.items.length, 5);
  assert.equal(
    role.success.note,
    'KPIs for your role will be agreed with you in your first week.',
  );
  assert.match(role.apply.intro, /^Email your resume to hr@usetipme\.xyz\. /);
  const html = renderToStaticMarkup(
    createElement(RoleDetail, { role, open: true }),
  );
  assert.match(html, /<\/table><p>KPIs for your role will be agreed/);
  assert.match(html, /₦70,000 – ₦100,000/);
});
