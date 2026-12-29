import assert from 'node:assert/strict';
import { test } from 'node:test';
import { givingCodes } from '../src/lib/giving/codes.ts';
import {
  codeGroups,
  codesTitle,
  invitedLine,
  purposeNote,
  purposesLine,
  refusedBy,
  roleDoes,
  whoLine,
  whyRefused,
} from '../src/lib/redesign-giving-lists.ts';

const base = { role: 'owner', plan: 'pro', status: 'verified' };

test('a purpose says only what is unusual about it', () => {
  const row = { hidden: false };
  assert.equal(purposeNote(row, null), '');
  assert.equal(purposeNote({ hidden: true }, null), 'Hidden');
  assert.equal(purposeNote(row, 'Yaba'), 'Only at Yaba');
  assert.equal(purposeNote({ hidden: true }, 'Yaba'), 'Hidden, Only at Yaba');
});

test('the line over the purposes: the order, and how many Giving Free shows', () => {
  assert.equal(
    purposesLine({ ...base, showing: 4 }),
    'People choose one of these when they give, in this order.',
  );
  assert.equal(
    purposesLine({ ...base, plan: 'free', showing: 4 }),
    'People choose one of these when they give, in this order. 4 of 6 showing on Giving Free.',
  );
  assert.equal(
    purposesLine({ ...base, role: 'branch_admin', at: 'Yaba', showing: 4 }),
    'People giving at Yaba choose one of these.',
  );
});

test('who someone is, and what each kind of person can do', () => {
  assert.equal(whoLine({ role: 'owner', mayWithdraw: false }, ''), 'Owner');
  assert.equal(
    whoLine({ role: 'hq_admin', mayWithdraw: true }, ''),
    'HQ admin, can withdraw',
  );
  assert.equal(
    whoLine({ role: 'branch_admin', mayWithdraw: false }, 'Yaba'),
    'Branch admin at Yaba',
  );
  for (const role of ['hq_admin', 'branch_admin', 'finance', 'viewer'])
    assert.match(roleDoes(role), /\.$/);
  assert.match(roleDoes('viewer'), /no money/);
});

test('an invitation names who it is for, what they will be and how long it works', () => {
  assert.deepEqual(
    invitedLine(
      {
        role: 'viewer',
        target: 'email',
        email: 'ngozi@example.com',
        expiresAt: '2026-12-30T10:00:00Z',
      },
      '',
    ),
    { who: 'ngozi@example.com', words: 'Viewer. Works until 30 December' },
  );
  assert.deepEqual(
    invitedLine(
      {
        role: 'branch_admin',
        target: 'link',
        expiresAt: '2026-12-29T23:30:00Z',
      },
      'Ikeja',
    ),
    // Half past midnight in Lagos: already the 30th.
    {
      who: 'A link you made',
      words: 'Branch admin at Ikeja. Works until 30 December',
    },
  );
});

test('codes in groups: the organisation, then each branch, each with its purposes', () => {
  const codes = givingCodes(
    'https://usetipme.xyz',
    { slug: 'bright-steps', name: 'Bright Steps' },
    [{ slug: 'yaba', name: 'Yaba' }],
    [
      { slug: 'books', name: 'Books', branchSlug: null, icon: 'book' },
      { slug: 'reading', name: 'Reading room', branchSlug: 'yaba' },
    ],
  );
  const groups = codeGroups(codes);
  assert.deepEqual(
    groups.map(({ name, main, purposes }) => [
      name,
      main.path,
      purposes.map((each) => each.name),
    ]),
    [
      ['The whole organisation', '/give/bright-steps', ['Books']],
      ['Yaba', '/give/bright-steps/yaba', ['Books', 'Reading room']],
    ],
  );
  assert.equal(
    groups[1].purposes[0].code.path,
    '/give/bright-steps/yaba/books',
  );
  assert.equal(groups[1].purposes[0].icon, 'book');
  assert.equal(codesTitle(groups[1].purposes[0].code), 'Yaba, Books');
  assert.equal(codesTitle(groups[1].main), 'Yaba');
  assert.equal(codesTitle(groups[0].purposes[0].code), 'Books');
});

test('with every shared purpose hidden, a branch is still a branch and not a purpose', () => {
  const codes = givingCodes(
    'https://usetipme.xyz',
    { slug: 'hope', name: 'Hope' },
    [
      { slug: 'yaba', name: 'Yaba' },
      { slug: 'ikeja', name: 'Ikeja' },
    ],
    [],
  );
  assert.deepEqual(
    codeGroups(codes).map(({ name, purposes }) => [name, purposes.length]),
    [
      ['The whole organisation', 0],
      ['Yaba', 0],
      ['Ikeja', 0],
    ],
  );
});

test('names with the mark between them stay whole, and a branch admin’s codes start at the branch', () => {
  const codes = givingCodes(
    'https://usetipme.xyz',
    { slug: 'hope', name: 'Hope' },
    [{ slug: 'yaba', name: 'Yaba · North' }],
    [{ slug: 'food', name: 'Food · drink', branchSlug: null }],
  );
  const all = codeGroups(codes);
  assert.equal(all[0].purposes[0].name, 'Food · drink');
  assert.equal(all[1].name, 'Yaba · North');
  assert.equal(all[1].purposes[0].name, 'Food · drink');
  const own = codeGroups(codes.slice(2));
  assert.equal(own.length, 1);
  assert.equal(own[0].name, 'Yaba · North');
  assert.deepEqual(codeGroups([]), []);
});

test('a refusal is told in this page’s own words', () => {
  const of = (code, message) =>
    whyRefused({ ok: false, status: 409, code, message });
  assert.match(
    of('GIVING_CATEGORY_LIMIT', 'Free keeps up to 6 categories'),
    /Giving Free shows 6/,
  );
  assert.match(of('GIVING_ORGANISATION_SUSPENDED', 'x'), /paused/);
  assert.match(of('GIVING_PRO_REQUIRED', 'x'), /Giving Pro/);
  assert.match(
    of('GIVING_ADMIN_LIMIT', 'x'),
    /Remove someone or cancel an invitation/,
  );
  assert.match(of('RATE_LIMITED'), /an hour/);
  assert.match(of('NETWORK'), /connection/);
  assert.equal(
    of('INTERNAL_ERROR'),
    'That didn’t go through. Please try again.',
  );
  for (const code of [
    'GIVING_CATEGORY_LIMIT',
    'GIVING_CATEGORY_NOT_FOUND',
    'GIVING_BRANCH_NOT_FOUND',
    'GIVING_BRANCH_UNAVAILABLE',
    'GIVING_ADMIN_LIMIT',
  ])
    assert.doesNotMatch(of(code, 'x'), /categor|admin|archive/i, code);
});

test('a form is told beside the field that is wrong, or under it all', () => {
  const words = { name: 'Enter a name.', slug: 'Letters only.' };
  const of = (code, fields) =>
    refusedBy({ ok: false, status: 400, code, fields }, words);
  assert.deepEqual(of('VALIDATION_FAILED', ['name', 'slug']), {
    fields: words,
    form: '',
  });
  assert.deepEqual(of('GIVING_SLUG_TAKEN'), {
    fields: { slug: 'You already use that address.' },
    form: '',
  });
  // A field this form doesn't show can't be said beside it.
  assert.deepEqual(of('VALIDATION_FAILED', ['branchId']), {
    fields: {},
    form: 'That didn’t go through. Please try again.',
  });
  assert.deepEqual(
    refusedBy({ ok: false, status: 409, code: 'GIVING_SLUG_TAKEN' }, {}),
    {
      fields: {},
      form: 'You already use that address.',
    },
  );
  assert.match(of('GIVING_CATEGORY_LIMIT').form, /Giving Free shows 6/);
});
