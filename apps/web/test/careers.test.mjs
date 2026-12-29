import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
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
import { careerRoles } from '../src/lib/careers/roles.ts';
import { parseRoleFile } from '../src/lib/careers/role-file.ts';
import { sitemapFor } from '../src/lib/seo.ts';
import {
  CareersList,
  RoleDetail,
  createElement,
  renderToStaticMarkup,
} from './careers-render.mjs';

const CAREER_ROLES = careerRoles();

// The BRM role as it was moved (a frozen copy): the live file is the owner's to change (ruling
// CM-2), so only generic checks read it.
const role = parseRoleFile(
  'business-relationship-manager.md',
  readFileSync(
    new URL(
      'fixtures/careers/business-relationship-manager.md',
      import.meta.url,
    ),
    'utf8',
  ),
).role;
const withClose = (closesOn) => ({ ...role, closesOn });

const page = (r, open = true) =>
  renderToStaticMarkup(createElement(RoleDetail, { role: r, open }));
const section = (html, id) =>
  html.match(
    new RegExp(`<section aria-labelledby="${id}">([\\s\\S]*?)</section>`),
  )[1];

test('no published role shows a bracketed placeholder', () => {
  for (const r of CAREER_ROLES) {
    assert.doesNotMatch(page(r), /[[\]]/, r.slug);
    assert.doesNotMatch(r.description, /[[\]]/, r.slug);
  }
});

test('each role is found by its web address, and an unknown one is not', () => {
  for (const r of CAREER_ROLES) assert.equal(roleBySlug(r.slug), r);
  assert.equal(roleBySlug('no-such-role'), undefined);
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

test('a filled role is closed whatever its closing date, and says the interviews are done', () => {
  const filled = { ...withClose('2031-01-01'), filled: true };
  const now = new Date('2026-12-27T12:00:00Z');
  assert.equal(isOpen(filled, now), false);
  assert.deepEqual(openRoles(now, [filled]), []);
  assert.match(roleDescription(filled, false), /This role is filled\./);
  const html = page(filled, false);
  assert.match(
    html,
    /<p class="role-closed">This role is filled\. The interviews are done and our new team members have joined\.<\/p>/,
  );
  assert.match(html, /<dt>Interviews<\/dt><dd>Done<\/dd>/);
  assert.doesNotMatch(
    html,
    /Interviews begin|7 December|mailto:|Applications for this role/,
  );
});

test('the list keeps a filled role, says so, and never counts it as open', () => {
  const html = renderToStaticMarkup(
    createElement(CareersList, {
      roles: [],
      filled: [{ ...role, filled: true }],
    }),
  );
  assert.match(html, /There are no open roles right now/);
  assert.match(html, /<ul[^>]*aria-label="Filled roles"/);
  assert.doesNotMatch(html, /aria-label="Open roles"|Interviews begin/);
  assert.match(html, /This role is filled\. The interviews are done/);
  assert.match(html, /href="\/careers\/business-relationship-manager"/);
});

test('the owner words with the briefed edits only', () => {
  assert.equal(role.employmentType, 'Contract, renewable every 3 months');
  assert.equal(role.applyEmail, 'hr@usetipme.xyz');
  const words = page(role);
  assert.match(words, /<li>One to two years/);
  assert.doesNotMatch(words, /HR@|Dec 1, 2026|@Someone/);
  assert.match(words, /<p>In your first 90 days/);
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
  // The description is the role's text, without its formatting.
  assert.equal(posting.description, role.description);
  assert.match(
    posting.description,
    /^TipMe is hiring a Business Relationship Manager/,
  );
  assert.match(posting.description, /\nFind and win\. Identify and approach/);
  assert.doesNotMatch(posting.description, /\*\*|\]\(|\|/);
  assert.match(posting.description, /\n\nTogether, we build bigger\.$/);
  assert.equal(posting.hiringOrganization.url, 'https://www.usetipme.xyz/');
  // The end of the closing day in Lagos (UTC+1), the same moment the page closes.
  const closing = jobPostingJsonLd(withClose('2026-12-20'), 'https://x.test');
  assert.equal(closing.validThrough, '2026-12-20T23:59:59+01:00');
  assert.equal(
    new Date(closing.validThrough).getTime(),
    Date.parse('2026-12-20T22:59:59Z'),
  );
});

test('the sitemap lists the careers page and each open role, and no closed one', () => {
  const now = new Date();
  const urls = sitemapFor({
    indexing: true,
    origin: 'https://www.usetipme.xyz',
    now,
  }).map((entry) => entry.url);
  assert.ok(urls.includes('https://www.usetipme.xyz/careers'));
  for (const r of CAREER_ROLES)
    assert.equal(
      urls.includes(`https://www.usetipme.xyz/careers/${r.slug}`),
      isOpen(r, now),
      r.slug,
    );
});

test('the careers list shows the role as a card that opens its page', () => {
  const html = renderToStaticMarkup(
    createElement(CareersList, { roles: [role] }),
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
  const html = page(role);
  for (const [heading, id] of [
    ['About TipMe and the role', 'role-about'],
    ['What you will do', 'role-what-you-will-do'],
    ['Who you are', 'role-who-you-are'],
    ['Nice to have', 'role-nice-to-have'],
    ['What success looks like', 'role-what-success-looks-like'],
    ['What we offer', 'role-what-we-offer'],
    ['How to apply', 'role-how-to-apply'],
  ]) {
    assert.match(html, new RegExp(`<h2 id="${id}">${heading}</h2>`), heading);
    assert.match(html, new RegExp(`<section aria-labelledby="${id}">`), id);
  }
  assert.match(html, /<th scope="col">When<\/th>/);
  assert.match(html, /<th scope="row">First 7 days<\/th>/);
  assert.match(html, /<table class="role-table">/);
  assert.match(
    html,
    /href="mailto:hr@usetipme\.xyz\?subject=BRM%20Application%20%E2%80%93%20"/,
  );
  assert.match(html, />Apply by email</);
  assert.match(html, /<span class="role-email">hr@usetipme\.xyz<\/span>/);
  assert.match(html, /<a href="\/">www\.usetipme\.xyz<\/a>/);
  assert.match(html, /<p class="role-sign">Together, we build bigger\.<\/p>/);
  assert.doesNotMatch(html, /\[|Applications close/);
  // The Apply button sits after the numbered steps, as before.
  assert.match(
    section(html, 'role-how-to-apply'),
    /<\/ol><div class="role-apply">.*Apply by email.*<\/div><p>Learn more about us at/,
  );
});

test('a closed role keeps its words but loses the way to apply', () => {
  const html = page(role, false);
  assert.match(
    html,
    /<p class="role-closed">Applications for this role have closed\.<\/p>/,
  );
  assert.doesNotMatch(html, /mailto:|Apply by email|hr@usetipme/);
  assert.doesNotMatch(html, /Email your resume|Send your resume/);
  assert.doesNotMatch(html, /<ol/);
  // The How to apply section keeps its heading, says it has closed, and keeps the sign-off.
  assert.match(
    section(html, 'role-how-to-apply'),
    /^<h2 id="role-how-to-apply">How to apply<\/h2><p>Applications for this role have closed\.<\/p><p class="role-sign">Together, we build bigger\.<\/p>$/,
  );
  // The rest of the role is still there.
  assert.match(html, /<strong>Find and win\.<\/strong>/);
  assert.match(html, /<table class="role-table">/);
});

// The owner's 1 Dec update: pay, benefits and the KPI line are settled; the apply intro asks for
// the resume only. Location requirement and closing date are still unset, so still left out.
test('the 1 Dec update: pay, benefits, the KPI line and the apply intro', () => {
  const html = page(role);
  const offer = section(html, 'role-what-we-offer');
  const items = [...offer.matchAll(/<li>([^<]*)<\/li>/g)].map((m) => m[1]);
  assert.equal(
    items[0],
    'A competitive package: ₦70,000 – ₦100,000 plus commission / performance bonus',
  );
  assert.equal(
    items.at(-1),
    'Benefits: Flexible work, data/transport allowance, equipment',
  );
  assert.equal(items.length, 5);
  assert.match(
    html,
    /<\/table><p>KPIs for your role will be agreed with you in your first week\.<\/p>/,
  );
  assert.match(
    section(html, 'role-how-to-apply'),
    /<p>Email your resume to hr@usetipme\.xyz\. /,
  );
});
