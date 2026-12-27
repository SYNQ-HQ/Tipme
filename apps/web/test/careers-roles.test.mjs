import assert from 'node:assert/strict';
import { mkdtempSync, readFileSync, readdirSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { test } from 'node:test';
import { checkRoles, parseRoleFile } from '../src/lib/careers/role-file.ts';
import { careerRoles, loadRoles } from '../src/lib/careers/roles.ts';
import {
  RoleDetail,
  createElement,
  renderToStaticMarkup,
} from './careers-render.mjs';

// The roles are Markdown files the owner edits on GitHub (apps/web/content/careers). These checks
// run in CI, so a mistake in an edit fails the pull request with a message naming the file and line.
const CONTENT = new URL('../content/careers/', import.meta.url);
// Ruling CM-2: no test depends on the live files' wording, state or list. The owner edits those on
// GitHub; tests over the live folder are generic. The move from roles.ts is proved on a frozen
// copy of the file as it was moved (fixtures/careers), against dev's words (careers-brm-dev.json).
const BRM = 'business-relationship-manager.md';
const brmText = readFileSync(
  new URL(`fixtures/careers/${BRM}`, import.meta.url),
  'utf8',
);
const liveFiles = () =>
  readdirSync(CONTENT)
    .filter((name) => /\.md$/i.test(name) && name.toLowerCase() !== 'readme.md')
    .sort();

const GOOD = `---
title: Tester
team: QA
reportsTo: Head of QA
employmentType: Contract
location: Remote
interviewsBegin: 2027-01-04
closesOn:
datePosted: 2026-12-20
applyEmail: hr@usetipme.xyz
applySubject: "Tester Application – "
---

About the role.

## What you will do

- Test things

## How to apply

Write to us.

Thank you.
`;

const problems = (text, name = 'tester.md') =>
  parseRoleFile(name, text).problems;
/** GOOD with one line replaced (lines counted from 1). */
const swap = (line, to) => {
  const lines = GOOD.split('\n');
  lines[line - 1] = to;
  return lines.join('\n');
};

test('every role file in content/careers passes the checks', () => {
  const files = readdirSync(CONTENT)
    .filter((name) => name.endsWith('.md') && name !== 'README.md')
    .map((name) => ({
      name,
      text: readFileSync(new URL(name, CONTENT), 'utf8'),
    }));
  assert.ok(files.length >= 1);
  const { problems: found } = checkRoles(files);
  assert.deepEqual(found, [], `\n${found.join('\n')}`);
});

test('a good file reads into a role with its facts, sections and sign-off', () => {
  const { role, problems: found } = parseRoleFile('tester.md', GOOD);
  assert.deepEqual(found, []);
  assert.equal(role.slug, 'tester');
  assert.equal(role.title, 'Tester');
  assert.equal(role.closesOn, undefined);
  assert.equal(role.applySubject, 'Tester Application – ');
  assert.deepEqual(
    role.sections.map((s) => [s.heading, s.id, s.apply]),
    [
      ['What you will do', 'role-what-you-will-do', false],
      ['How to apply', 'role-how-to-apply', true],
    ],
  );
  assert.equal(role.summary.length, 1);
  assert.ok(role.signOff);
  assert.match(
    role.description,
    /^About the role\.\n\nWhat you will do\n\nTest things/,
  );
});

test('a required detail that is missing is named', () => {
  assert.deepEqual(problems(GOOD.replace('team: QA\n', '')), [
    'tester.md: team is missing from the details at the top. Add a line like "team: …" between the --- lines.',
  ]);
});

test('an empty required detail is refused', () => {
  assert.deepEqual(problems(swap(3, 'team:')), [
    'tester.md line 3: team must not be empty.',
  ]);
});

test('dates must be real dates like 2026-12-07', () => {
  assert.deepEqual(problems(swap(7, 'interviewsBegin: 7 Dec 2026')), [
    'tester.md line 7: interviewsBegin must be a date like 2026-12-07.',
  ]);
  assert.deepEqual(problems(swap(8, 'closesOn: 2026-02-30')), [
    'tester.md line 8: closesOn must be a date like 2026-12-07, or left empty for no closing date.',
  ]);
  assert.deepEqual(problems(swap(9, 'datePosted: 2026-13-01')), [
    'tester.md line 9: datePosted must be a date like 2026-12-07.',
  ]);
  assert.equal(
    parseRoleFile('tester.md', swap(8, 'closesOn: 2027-01-31')).role.closesOn,
    '2027-01-31',
  );
});

test('filled is yes, or left out: nothing else', () => {
  const filled = (value) =>
    swap(8, `closesOn:\nfilled:${value ? ` ${value}` : ''}`);
  assert.equal(parseRoleFile('tester.md', filled('yes')).role.filled, true);
  assert.equal(parseRoleFile('tester.md', filled('')).role.filled, undefined);
  assert.equal(parseRoleFile('tester.md', filled('no')).role.filled, undefined);
  assert.equal(parseRoleFile('tester.md', GOOD).role.filled, undefined);
  assert.deepEqual(problems(filled('soon')), [
    'tester.md line 9: filled must be yes or no.',
  ]);
});

test('the apply address must be an email address', () => {
  assert.deepEqual(problems(swap(10, 'applyEmail: hr at usetipme')), [
    'tester.md line 10: applyEmail must be an email address like hr@usetipme.xyz.',
  ]);
});

test('an unknown detail is refused, and a repeated one', () => {
  assert.deepEqual(problems(swap(4, 'salary: 100')), [
    'tester.md line 4: "salary" is not a detail this page knows. Use only: title, team, reportsTo, employmentType, location, interviewsBegin, closesOn, filled, datePosted, applyEmail, applySubject.',
    'tester.md: reportsTo is missing from the details at the top. Add a line like "reportsTo: …" between the --- lines.',
  ]);
  assert.deepEqual(problems(swap(4, 'team: Again')), [
    'tester.md line 4: team is written twice; keep one.',
    'tester.md: reportsTo is missing from the details at the top. Add a line like "reportsTo: …" between the --- lines.',
  ]);
});

test('a detail line must be "key: value"', () => {
  assert.deepEqual(problems(swap(4, 'Head of QA')), [
    'tester.md line 4: this line must look like "key: value".',
    'tester.md: reportsTo is missing from the details at the top. Add a line like "reportsTo: …" between the --- lines.',
  ]);
});

test('the details must sit between two --- lines', () => {
  assert.deepEqual(problems(GOOD.replace(/^---\n/, '')), [
    'tester.md line 1: the file must start with a line of three dashes (---), then the role’s details.',
  ]);
  assert.deepEqual(problems(GOOD.replace('\n---\n\nAbout', '\n\nAbout')), [
    'tester.md: the details at the top must end with a line of three dashes (---).',
  ]);
});

test('the file name is the web address: lowercase letters, numbers and dashes', () => {
  assert.deepEqual(problems(GOOD, 'Tester Role.md'), [
    'Tester Role.md: the file name is the role’s web address, so use only lowercase letters, numbers and dashes, like business-relationship-manager.md.',
  ]);
});

test('two files with one web address are refused', () => {
  const { problems: found } = checkRoles([
    { name: 'tester.md', text: GOOD },
    { name: 'tester.MD', text: GOOD },
  ]);
  assert.ok(
    found.includes(
      'tester.MD: another role already uses the web address /careers/tester.',
    ),
    found.join('\n'),
  );
});

test('bracketed placeholder text is refused, in the details or the text', () => {
  assert.deepEqual(
    problems(GOOD.replace('About the role.', 'Pay: [salary range].')),
    [
      'tester.md line 14: "[salary range]" looks like a placeholder. Write the real words; square brackets are only for links like [text](https://…).',
    ],
  );
  assert.deepEqual(problems(swap(6, 'location: [TBC]')), [
    'tester.md line 6: "[TBC]" looks like a placeholder. Write the real words; square brackets are only for links like [text](https://…).',
  ]);
  // A proper link is fine.
  assert.deepEqual(
    problems(
      GOOD.replace('Write to us.', 'Write to [us](mailto:hr@usetipme.xyz).'),
    ),
    [],
  );
});

test('a link that is not https, mailto or a site page is refused', () => {
  assert.deepEqual(
    problems(GOOD.replace('Write to us.', '[Go](javascript:alert(1))')),
    [
      'tester.md line 22: the link "javascript:alert(1)" is not allowed. Links must start with https://, mailto: or /.',
    ],
  );
});

test('every section needs text under its heading, and the role needs an introduction', () => {
  assert.deepEqual(problems(GOOD.replace('- Test things\n', '')), [
    'tester.md line 16: the section "What you will do" has no text under its heading.',
  ]);
  assert.deepEqual(problems(GOOD.replace('About the role.\n', '')), [
    'tester.md: write at least one paragraph about the role before the first ## heading.',
  ]);
});

test('a "How to apply" section is required (a closed role hides it)', () => {
  assert.deepEqual(problems(GOOD.replace('## How to apply', '## Applying')), [
    'tester.md: add a section headed "## How to apply". When the role closes, the page hides that section.',
  ]);
});

test('a table row must have as many cells as its header', () => {
  const text = GOOD.replace(
    '- Test things',
    '| When | What |\n| --- | --- |\n| Now | This | Extra |',
  );
  assert.deepEqual(problems(text), [
    'tester.md line 20: this table row has 3 cells but the header has 2.',
  ]);
});

// Common slips (review I-3): each would otherwise go live as literal text, so each fails the
// pull request with the line to fix.
const HEADING_SLIP =
  'a heading starts with ## (or ###) and a space, like "## What we offer". To begin ordinary text with #, write \\#.';
test('a heading slip is refused: no space, one #, four #, or nothing after', () => {
  for (const slip of [
    '##What we offer',
    '#',
    '# What we offer',
    '#### Small',
    '##',
  ])
    assert.deepEqual(
      problems(
        GOOD.replace('About the role.\n', `About the role.\n\n${slip}\n`),
      ),
      [`tester.md line 16: ${HEADING_SLIP}`],
      slip,
    );
  // A real heading, and an escaped # in text, are fine.
  assert.deepEqual(
    problems(
      GOOD.replace('About the role.\n', 'About the role.\n\n\\#1 in Uyo.\n'),
    ),
    [],
  );
});

test('a table without its row of dashes, or with the wrong number of dashes, is refused', () => {
  assert.deepEqual(
    problems(GOOD.replace('- Test things', '| When | What |\n| Now | This |')),
    [
      'tester.md line 18: this looks like a table, but a table needs its header row, then a row of dashes like | --- | --- |, with no blank line between its rows.',
    ],
  );
  assert.deepEqual(
    problems(
      GOOD.replace('- Test things', '| When | What |\n| --- |\n| Now | This |'),
    ),
    ['tester.md line 19: the row of dashes has 1 cell but the header has 2.'],
  );
  // A table row left after a blank line is not part of the table above it.
  assert.deepEqual(
    problems(
      GOOD.replace(
        '- Test things',
        '| When | What |\n| --- | --- |\n| Now | This |\n\n| Later | That |',
      ),
    ),
    [
      'tester.md line 22: this looks like a table, but a table needs its header row, then a row of dashes like | --- | --- |, with no blank line between its rows.',
    ],
  );
});

test('a list inside a list (an indented bullet or number) is refused', () => {
  for (const nested of ['  - Inner', '    * Inner', '   1. Inner'])
    assert.deepEqual(
      problems(GOOD.replace('- Test things', `- Test things\n${nested}`)),
      [
        'tester.md line 19: lists inside lists are not supported. Start this line at the left edge.',
      ],
      nested,
    );
  // A wrapped item line (indented text) is fine.
  assert.deepEqual(
    problems(GOOD.replace('- Test things', '- Test things\n  and more things')),
    [],
  );
});

test('the loader reads every .md in a folder but the README, and stops on a problem', () => {
  const dir = mkdtempSync(join(tmpdir(), 'careers-'));
  writeFileSync(join(dir, 'tester.md'), GOOD);
  writeFileSync(join(dir, 'README.md'), '# How to edit');
  assert.deepEqual(
    loadRoles(dir).map((r) => r.slug),
    ['tester'],
  );
  writeFileSync(join(dir, 'broken.md'), swap(7, 'interviewsBegin: soon'));
  assert.throws(
    () => loadRoles(dir),
    /broken\.md line 7: interviewsBegin must be a date like 2026-12-07\./,
  );
});

test('the site reads every role file in content/careers, and each renders open and closed', () => {
  assert.deepEqual(
    careerRoles()
      .map((r) => `${r.slug}.md`)
      .sort(),
    liveFiles(),
  );
  for (const role of careerRoles())
    for (const open of [true, false]) {
      const html = renderToStaticMarkup(
        createElement(RoleDetail, { role, open }),
      );
      assert.match(html, new RegExp(`<h1>`), role.slug);
      assert.match(html, /id="role-how-to-apply"/, role.slug);
      assert.equal(/Apply by email/.test(html), open, role.slug);
    }
});

// Every word on dev before the move (#365, saved in fixtures/careers-brm-dev.json), bold aside,
// checked on the file as it was moved (fixtures/careers), not on the live file the owner edits.
const dev = JSON.parse(
  readFileSync(
    new URL('fixtures/careers-brm-dev.json', import.meta.url),
    'utf8',
  ),
);
const brm = parseRoleFile(BRM, brmText).role;
const decode = (s) =>
  s
    .replaceAll('&#x27;', "'")
    .replaceAll('&quot;', '"')
    .replaceAll('&amp;', '&');
const text = (html) => decode(html.replace(/<[^>]+>/g, ''));

test('the BRM file as moved keeps every fact and word of the role as it was on dev', () => {
  for (const key of [
    'slug',
    'title',
    'team',
    'reportsTo',
    'employmentType',
    'location',
    'interviewsBegin',
    'datePosted',
    'applyEmail',
    'applySubject',
  ])
    assert.equal(brm[key], dev[key], key);
  assert.equal(brm.closesOn, undefined);
  const html = renderToStaticMarkup(
    createElement(RoleDetail, { role: brm, open: true }),
  );
  const words = text(html);
  const expected = [
    ...dev.summary,
    ...['doing', 'who', 'nice', 'offer'].flatMap((k) => [
      dev[k].heading,
      ...(dev[k].intro ? [dev[k].intro] : []),
      ...dev[k].items,
    ]),
    dev.success.heading,
    dev.success.intro,
    ...dev.success.rows.flatMap((r) => [r.when, r.expect]),
    dev.success.note,
    dev.apply.heading,
    dev.apply.intro,
    ...dev.apply.steps,
    `${dev.apply.learnMore} www.usetipme.xyz.`,
    dev.apply.closing,
  ];
  // Each item is its own element, so the words of one item are whole in the page's text.
  for (const piece of expected)
    assert.ok(words.includes(piece), `missing on the page: ${piece}`);
  // The sections in dev's order.
  const headings = [...html.matchAll(/<h2[^>]*>([^<]*)<\/h2>/g)].map((m) =>
    decode(m[1]),
  );
  assert.deepEqual(headings, [
    'About TipMe and the role',
    dev.doing.heading,
    dev.who.heading,
    dev.nice.heading,
    dev.success.heading,
    dev.offer.heading,
    dev.apply.heading,
  ]);
});

test('the BRM file as moved opens its "What you will do" items with a bold label', () => {
  const html = renderToStaticMarkup(
    createElement(RoleDetail, { role: brm, open: true }),
  );
  const doing = html.match(
    /<section aria-labelledby="role-what-you-will-do">([\s\S]*?)<\/section>/,
  )[1];
  const labels = [...doing.matchAll(/<li><strong>([^<]+)<\/strong> /g)].map(
    (m) => m[1],
  );
  assert.deepEqual(
    labels,
    dev.doing.items.map((item) => item.match(/^[^.]+\./)[0]),
  );
});

// That the standalone build carries the role files is checked on the build itself:
// careers-standalone.test.mjs.

test('prettier leaves the owner’s files as written (a GitHub edit never fails on spacing)', () => {
  const ignore = readFileSync(
    new URL('../../../.prettierignore', import.meta.url),
    'utf8',
  );
  assert.match(ignore, /^apps\/web\/content\/careers$/m);
});
