import assert from 'node:assert/strict';
import { test } from 'node:test';
import {
  CHANGELOG_VIEW_CHOICES,
  changelogNotes,
  changelogStamp,
  changelogView,
  codePointCount,
  developerPreview,
  previewLinkAllowed,
  developerProblemWords,
  firstLine,
  problemWords,
} from '../src/lib/changelog-words.ts';

const row = (over = {}) => ({
  number: 7,
  title: 'feat: x',
  staffText: 'feat: x — Why.',
  state: 'draft',
  unapprovedEdit: false,
  audience: 'everyone',
  publishedAudience: null,
  mergedAt: '2026-11-05T10:00:00.000Z',
  stagingAt: null,
  liveAt: null,
  waitingRequestId: null,
  ...over,
});

test('the five filters, in the board’s order, with All the default', () => {
  assert.deepEqual(
    CHANGELOG_VIEW_CHOICES.map((choice) => [choice.view, choice.label]),
    [
      ['all', 'All'],
      ['drafts', 'Drafts'],
      ['users', 'For users'],
      ['staff', 'Staff only'],
      ['developers', 'Developers'],
    ],
  );
  assert.equal(changelogView('developers'), 'developers');
  assert.equal(changelogView(null), 'all');
  assert.equal(changelogView('drafts'), 'drafts');
  assert.equal(changelogView('nonsense'), 'all');
});

test('the state stamp says where an entry is', () => {
  assert.equal(changelogStamp(row()), 'Draft');
  assert.equal(changelogStamp(row({ state: 'recorded' })), 'Recorded');
  assert.equal(changelogStamp(row({ state: 'withdrawn' })), 'Withdrawn');
  assert.equal(
    changelogStamp(row({ state: 'approved' })),
    'Approved · not on staging yet',
  );
  assert.equal(
    changelogStamp(
      row({ state: 'approved', stagingAt: '2026-11-05T12:00:00.000Z' }),
    ),
    'Approved · on staging',
  );
  // Lagos time: 23:30 UTC on 5 Nov is already 6 Nov there.
  assert.equal(
    changelogStamp(row({ state: 'live', liveAt: '2026-11-05T23:30:00.000Z' })),
    'Live 6 Nov',
  );
});

test('the notes: an unapproved edit, a waiting request, and an edit since asking', () => {
  assert.deepEqual(changelogNotes(row()), []);
  assert.deepEqual(
    changelogNotes(row({ state: 'live', unapprovedEdit: true })),
    ['Edited, waiting for approval'],
  );
  assert.deepEqual(changelogNotes(row({ waitingRequestId: 'r1' })), [
    'Waiting in Approvals',
  ]);
  assert.deepEqual(
    changelogNotes(row({ waitingRequestId: 'r1', editedSinceAsking: true })),
    ['Waiting in Approvals', 'Edited since asking'],
  );
  // An older API leaves editedSinceAsking out: no claim either way.
  assert.deepEqual(
    changelogNotes(
      row({ waitingRequestId: 'r1', editedSinceAsking: undefined }),
    ),
    ['Waiting in Approvals'],
  );
});

test('problems in words, never naming the provider', () => {
  const words = problemWords(['provider_name', 'regulatory_claim', 'too_long']);
  assert.equal(words.length, 3);
  assert.match(words[0], /our payment partner/);
  assert.match(words[1], /licensed|approved/);
  assert.match(words[2], /280/);
  for (const line of words) assert.doesNotMatch(line, /bachs/i);
  // From the 422's reason: a comma list, unknown names ignored.
  assert.deepEqual(
    problemWords('provider_name,whatever'.split(',')),
    problemWords(['provider_name']),
  );
});

test('counts code points, as the server does, and takes the first line', () => {
  assert.equal(codePointCount('😀'.repeat(3)), 3);
  assert.equal(codePointCount(''), 0);
  assert.equal(firstLine('One.\nTwo.'), 'One.');
  assert.equal(firstLine('  Lone  '), 'Lone');
});

// Public API step 13 (board W1): the developer note's words and preview.
test('developer problems in the board’s words, and user problems never take them', () => {
  const partner =
    'Don’t name payment partners or promise payout times. Say what changed in the API.';
  assert.deepEqual(developerProblemWords(['provider_name']), [partner]);
  assert.deepEqual(developerProblemWords(['regulatory_claim']), [partner]);
  assert.deepEqual(
    developerProblemWords(['provider_name', 'regulatory_claim']),
    [partner],
  );
  assert.match(developerProblemWords(['too_long'])[0], /1,000/);
  assert.match(developerProblemWords(['link_host'])[0], /docs\.usetipme\.xyz/);
  // From a refusal's reason: only the developer_ names, without the prefix.
  assert.deepEqual(
    developerProblemWords('provider_name,developer_provider_name'.split(',')),
    [partner],
  );
  assert.deepEqual(problemWords(['developer_provider_name']), []);
  for (const line of developerProblemWords([
    'provider_name',
    'too_long',
    'link_host',
  ]))
    assert.doesNotMatch(line, /bachs/i);
});

test('the developer preview: the area before the first colon in bold, backticks as code', () => {
  assert.deepEqual(developerPreview('Webhooks: carries `data.object` now.'), [
    { kind: 'area', text: 'Webhooks:' },
    { kind: 'text', text: ' carries ' },
    { kind: 'code', text: 'data.object' },
    { kind: 'text', text: ' now.' },
  ]);
  assert.deepEqual(developerPreview('No area here `x`'), [
    { kind: 'text', text: 'No area here ' },
    { kind: 'code', text: 'x' },
  ]);
  // A lone backtick stays text; an area longer than 30 characters isn't one.
  assert.deepEqual(developerPreview('a ` b'), [
    { kind: 'text', text: 'a ` b' },
  ]);
  assert.equal(developerPreview(`${'x'.repeat(31)}: y`)[0].kind, 'text');
});

// Review round 1 (m4): links as the docs page draws them. A docs link (or a path on the docs) is a
// link to its full docs address; any other link keeps only its words; a bare address off the docs
// is code, never a link.
test('the preview draws links the way the docs page does', () => {
  assert.deepEqual(
    developerPreview(
      'Read [the guide](/guides/webhooks) or [errors](https://docs.usetipme.xyz/errors).',
    ),
    [
      { kind: 'text', text: 'Read ' },
      {
        kind: 'link',
        text: 'the guide',
        href: 'https://docs.usetipme.xyz/guides/webhooks',
      },
      { kind: 'text', text: ' or ' },
      {
        kind: 'link',
        text: 'errors',
        href: 'https://docs.usetipme.xyz/errors',
      },
      { kind: 'text', text: '.' },
    ],
  );
  for (const target of [
    'https://evil.example/x',
    '/(/evil.example/login',
    '/\\evil.example',
  ])
    assert.deepEqual(
      developerPreview(`see [the guide](${target}) now`),
      [
        { kind: 'text', text: 'see ' },
        { kind: 'text', text: 'the guide' },
        { kind: 'text', text: ' now' },
      ],
      target,
    );
  assert.deepEqual(
    developerPreview(
      'see https://evil.example/x or https://docs.usetipme.xyz/errors',
    ),
    [
      { kind: 'text', text: 'see ' },
      { kind: 'code', text: 'https://evil.example/x' },
      { kind: 'text', text: ' or ' },
      {
        kind: 'link',
        text: 'https://docs.usetipme.xyz/errors',
        href: 'https://docs.usetipme.xyz/errors',
      },
    ],
  );
  assert.deepEqual(developerPreview('mail a@evil.example'), [
    { kind: 'text', text: 'mail ' },
    { kind: 'code', text: 'a@evil.example' },
  ]);
});

// The approval check, the docs renderer and this preview share one link rule.
test('the preview, the docs renderer and the approval check agree on every link', async () => {
  const { developerLinkAllowed } = await import('@tipme/contracts');
  const { linkAllowed } = await import('../../docs/lib/whats-new-render.mjs');
  for (const target of [
    '/',
    '/errors',
    '/guides/webhooks#retries',
    '/errors?code=x',
    'https://docs.usetipme.xyz',
    'https://docs.usetipme.xyz/errors',
    '//evil.example',
    '/\\evil.example',
    '/(/evil.example',
    '/</x',
    '/>/x',
    '/a b',
    '/a&b',
    '/&#47;x',
    'https://evil.example',
    'javascript:alert(1)',
    'https://docs.usetipme.xyz.evil.example',
    'https://docs.usetipme.xyz/\\/x',
    '',
  ]) {
    const want = developerLinkAllowed(target);
    assert.equal(previewLinkAllowed(target), want, target);
    assert.equal(linkAllowed(target), want, target);
  }
});

// Review round 2: words in parentheses stay in the bold area; a docs address keeps trailing
// punctuation outside its link, as the docs page does.
test('the preview keeps "Webhooks (beta):" bold and trims punctuation off a docs address', () => {
  assert.deepEqual(developerPreview('Webhooks (beta): x'), [
    { kind: 'area', text: 'Webhooks (beta):' },
    { kind: 'text', text: ' x' },
  ]);
  assert.deepEqual(developerPreview('Read https://docs.usetipme.xyz/errors.'), [
    { kind: 'text', text: 'Read ' },
    {
      kind: 'link',
      text: 'https://docs.usetipme.xyz/errors',
      href: 'https://docs.usetipme.xyz/errors',
    },
    { kind: 'text', text: '.' },
  ]);
});
