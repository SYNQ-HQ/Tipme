import assert from 'node:assert/strict';
import { readdirSync, readFileSync } from 'node:fs';
import { test } from 'node:test';
import {
  BANK_NAME_OUTCOME_WORDS,
  BANK_NAME_SOURCE_WORDS,
  COLLECT_TABS,
} from '../src/lib/collect-ops-words.ts';
import { auditActionWords, auditWords } from '../src/lib/ops-audit-words.ts';
import { refusalWords } from '../src/lib/ops-answers.ts';

// Bank-name check, Task 11 (spec 2026-12-09 §3.3): Ops → You collect → Bank names, where staff see
// the bank's account name beside the legal name and approve (a second person) or refuse.
const source = (path) =>
  readFileSync(new URL(`../src/${path}`, import.meta.url), 'utf8');

const A = '0b1e4d6a-1111-4c2d-8e3f-00000000a1b2';
const B = '0b1e4d6a-2222-4c2d-8e3f-00000000c3d4';

/** The layout's own rule: a tab shows to whoever holds what it needs. */
const tabsFor = (permissions) =>
  COLLECT_TABS.filter((tab) => permissions.includes(tab.needs)).map(
    (tab) => tab.label,
  );

test('the Bank names tab shows only with bank_names.review', () => {
  const tab = COLLECT_TABS.find((t) => t.label === 'Bank names');
  assert.deepEqual(tab, {
    href: '/ops/collect/bank-names',
    label: 'Bank names',
    needs: 'bank_names.review',
  });
  assert.ok(
    tabsFor(['collect.view', 'bank_names.review']).includes('Bank names'),
  );
  assert.ok(!tabsFor(['collect.view']).includes('Bank names'));
  assert.ok(
    !tabsFor(['collect.view', 'collect.manage', 'fees.manage']).includes(
      'Bank names',
    ),
  );
  assert.deepEqual(tabsFor(['bank_names.review']), ['Bank names']);
  // The layout filters with the same field.
  assert.match(
    source('app/ops/collect/layout.tsx'),
    /COLLECT_TABS\.filter\(\(tab\) => can\(access, tab\.needs\)\)/,
  );
});

test('outcome words', () => {
  assert.deepEqual(BANK_NAME_OUTCOME_WORDS, {
    partial: 'Partly matches',
    none: 'Doesn’t match',
    unavailable: 'Couldn’t read the bank’s name',
  });
});

test('source words', () => {
  assert.deepEqual(BANK_NAME_SOURCE_WORDS, {
    add: 'Found when adding',
    backfill: 'Found in the one-off check',
  });
});

test('the queue is read through opsFetch, which asks for the fresh code the route wants', () => {
  const page = source('app/ops/collect/bank-names/page.tsx');
  assert.match(
    page,
    /import \{[^}]*opsFetch[^}]*\} from '@\/lib\/ops-staff-api'/,
  );
  assert.match(page, /opsFetch<OpsCollectBankName\[\]>\(PATH\)/);
  assert.doesNotMatch(page, /\bapiFetch\b/);
});

test('the screen sets the two names side by side, with its words', () => {
  const page = source('app/ops/collect/bank-names/page.tsx');
  assert.match(page, /'\/v1\/ops\/collect\/bank-names'/);
  assert.match(page, /'Legal name'/);
  assert.match(page, /'Registered name'/);
  assert.match(page, /'Business name'/);
  assert.match(page, />\s*Name at the bank\s*</);
  assert.match(page, /BANK_NAME_OUTCOME_WORDS\[row\.outcome\]/);
  assert.match(page, /BANK_NAME_SOURCE_WORDS\[row\.source\]/);
  assert.match(page, /No bank names waiting\./);
  assert.match(page, /'\/v1\/ops\/giving\/bank-name-reviews'/);
  assert.match(page, /'\/v1\/ops\/businesses\/bank-name-reviews'/);
  assert.match(page, /`\$\{base\}\/\$\{row\.reviewId\}\/\$\{decision\}`/);
  assert.match(page, /send\(\s*'approve',/);
  assert.match(page, /send\(\s*'refuse',/);
  assert.match(page, /open="Approve"/);
  assert.match(page, /open="Refuse"/);
  assert.match(page, /••\$\{row\.last4\}/);
});

// Ruling R4: these rows keep their details as compact JSON in the reason. The log reads them as words.
const noJson = (text) =>
  assert.ok(!/[{}"]/.test(text ?? ''), `raw JSON in: ${text}`);
const noProvider = (text) =>
  assert.ok(
    !/bachs|paystack|flutterwave/i.test(text ?? ''),
    `provider named: ${text}`,
  );

const ROWS = [
  [
    {
      action: 'collect_bank_name.viewed',
      subjectId: null,
      reason: '{"count":3}',
    },
    'Viewed 3 bank names',
  ],
  [
    {
      action: 'collect_bank_name.viewed',
      subjectId: null,
      reason: '{"count":1}',
    },
    'Viewed 1 bank name',
  ],
  [
    {
      action: 'collect_bank_name.viewed',
      subjectId: null,
      reason: '{"count":0}',
    },
    'Viewed the list: no bank names waiting',
  ],
  [
    {
      action: 'collect_bank_name.review_opened',
      subjectId: A,
      reason: '{"source":"add","outcome":"partial"}',
    },
    'Review opened: partly matches; found when adding',
  ],
  [
    {
      action: 'collect_bank_name.review_opened',
      subjectId: A,
      reason: '{"source":"backfill","outcome":"unavailable"}',
    },
    'Review opened: couldn’t read the bank’s name; found in the one-off check',
  ],
  [
    {
      action: 'collect_bank_name.refused',
      subjectId: A,
      reason: JSON.stringify({ reviewId: B, profileId: A }),
    },
    'Refused the bank account on review …00c3d4 (page …00a1b2)',
  ],
  [
    {
      action: 'giving_bank_name.refused',
      subjectId: A,
      reason: JSON.stringify({ reviewId: B, organisationId: A }),
    },
    'Refused the organisation’s bank account on review …00c3d4 (organisation …00a1b2)',
  ],
  [
    {
      action: 'business_bank_name.refused',
      subjectId: A,
      reason: JSON.stringify({ reviewId: B, businessId: A }),
    },
    'Refused the business’s bank account on review …00c3d4 (business …00a1b2)',
  ],
];

for (const [row, expected] of ROWS)
  test(`${row.action} reads as words, never JSON (${row.reason})`, () => {
    const result = auditWords(row);
    assert.deepEqual(result, { reason: null, detail: expected });
    noJson(result.detail);
  });

test('a bank-name row that can’t be read says so instead of showing it', () => {
  assert.deepEqual(
    auditWords({
      action: 'collect_bank_name.viewed',
      subjectId: null,
      reason: '{"count":',
    }),
    { reason: null, detail: 'Details could not be read' },
  );
});

test('the serious action reads by its catalogue words when no summary was kept', () => {
  const result = auditWords({
    action: 'serious_action.requested',
    subjectId: A,
    reason: `Checked both names [change: ${JSON.stringify({
      action: 'collect_bank_name.approve',
      requestedBy: A,
    })}]`,
  });
  assert.equal(
    result.detail,
    'Asked for approval: Approve a bank name that didn’t match',
  );
});

test('audit words name no provider', () => {
  const actions = [
    'collect_bank_name.viewed',
    'collect_bank_name.review_opened',
    'collect_bank_name.refused',
    'giving_bank_name.refused',
    'business_bank_name.refused',
  ];
  for (const action of actions) {
    const words = auditActionWords({ action, subjectId: A });
    assert.ok(words, `${action} has no words in the Action column`);
    noProvider(words);
  }
  for (const [row] of ROWS) {
    const { reason, detail } = auditWords(row);
    noProvider(reason);
    noProvider(detail);
  }
  noProvider(Object.values(BANK_NAME_OUTCOME_WORDS).join(' '));
  noProvider(Object.values(BANK_NAME_SOURCE_WORDS).join(' '));
  noProvider(source('app/ops/collect/bank-names/page.tsx'));
});

test('every bank-name audit action the server records has words', () => {
  // Reads the server's callers, so a new bank-name action fails here until it has words.
  const found = new Set();
  for (const dir of [
    '../../../packages/database/src/operations/',
    '../../api/src/ops/',
  ]) {
    const base = new URL(dir, import.meta.url);
    for (const name of readdirSync(base).filter((n) => n.endsWith('.ts')))
      for (const m of readFileSync(new URL(name, base), 'utf8').matchAll(
        /action: '(collect_bank_name\.[a-z_]+)'/g,
      ))
        found.add(m[1]);
  }
  assert.ok(found.size >= 3, `found only ${found.size}`);
  assert.deepEqual(
    [...found].filter((action) => !auditActionWords({ action, subjectId: A })),
    [],
  );
});

test('a refused generic close of a bank-name issue says where to decide it', () => {
  assert.equal(
    refusalWords({ status: 409, code: 'ISSUE_BANK_NAME_DECIDE' }),
    'Approve or refuse this from You collect → Bank names. Approving needs a second person.',
  );
});

// Final review I2: both reason boxes end up in the audit log, on the screen that shows two personal
// names side by side, so both warn against typing names or numbers.
test('both reason boxes warn against names and numbers and say the audit log keeps them', () => {
  const page = source('app/ops/collect/bank-names/page.tsx');
  const hints = [...page.matchAll(/hint="([^"]*)"/g)].map((m) => m[1]);
  assert.equal(hints.length, 2);
  for (const hint of hints) {
    assert.match(hint, /audit log/);
    assert.match(hint, /Don’t write names or numbers here/);
  }
  assert.doesNotMatch(page, /Kept on the issue/);
  assert.match(
    page,
    /field="What you checked \(don’t type the names or the account number\)"/,
  );
  assert.doesNotMatch(page, /What you checked about the two names/);
});

// Final review M1: approving lifts the bank-name hold only.
test('the approve words say only the bank-name hold is lifted', () => {
  const page = source('app/ops/collect/bank-names/page.tsx');
  assert.match(
    page,
    /The bank-name hold on \$\{subjectOf\(row\)\} is lifted\. Other holds and our payment partner’s own check still apply\./,
  );
  assert.doesNotMatch(page, /withdrawals can start again/);
  const registered = readFileSync(
    new URL(
      '../../../packages/database/src/operations/serious-actions-registered.ts',
      import.meta.url,
    ),
    'utf8',
  );
  assert.match(
    registered,
    /for its bank-name check: its bank-name hold is lifted/,
  );
  assert.doesNotMatch(registered, /its withdrawals start again/);
});

// Final review M9: no legal name on record, so Approve could only fail.
test('Approve is hidden when there is no legal or registered name on record', () => {
  const page = source('app/ops/collect/bank-names/page.tsx');
  assert.match(page, /canApprove=\{nameOnRecord\(row\) !== null\}/);
  assert.match(
    page,
    /\{canApprove && \(\s*<Button[\s\S]*?>\s*Approve\s*<\/Button>/,
  );
  assert.match(page, /can only be refused/);
});
