import assert from 'node:assert/strict';
import { test } from 'node:test';
import { useDatabase } from './helpers.mjs';

// Changelog plan (5 Nov 2026), Task 1.2: the tables' checks.
const ADA_USER = '00000000-0000-7000-8000-00000000a0a1';
const SHA = 'a'.repeat(40);

const failure = async (promise) => {
  try {
    await promise;
    return null;
  } catch (error) {
    return error.constraint ?? error.code;
  }
};

async function insertEntry(database, values = {}) {
  const row = {
    pr_number: 140,
    merge_sha: SHA,
    merged_at: '2026-11-06T10:00:00Z',
    pr_title: 'feat: pins',
    staff_text: 'feat: pins — Adds pins.',
    user_text: null,
    audience: 'staff',
    ...values,
  };
  const columns = Object.keys(row);
  return database.pool.query(
    `INSERT INTO changelog_entries (${columns.join(', ')})
     VALUES (${columns.map((_, i) => `$${i + 1}`).join(', ')})`,
    Object.values(row),
  );
}

test('a plain staff-only draft and a user-facing draft are stored with their defaults', async (t) => {
  const database = await useDatabase(t);
  await database.fresh();
  await insertEntry(database);
  await insertEntry(database, {
    pr_number: 141,
    user_text: '😀'.repeat(280),
    audience: 'everyone',
  });
  const { rows } = await database.pool.query(
    `SELECT pr_number, revision, published_revision, created_at IS NOT NULL AS created,
            updated_at IS NOT NULL AS updated
       FROM changelog_entries ORDER BY pr_number`,
  );
  assert.deepEqual(rows, [
    {
      pr_number: 140,
      revision: 1,
      published_revision: null,
      created: true,
      updated: true,
    },
    {
      pr_number: 141,
      revision: 1,
      published_revision: null,
      created: true,
      updated: true,
    },
  ]);
});

test('the checks refuse a bad sha, a 281-character user text, a user text with audience staff, and half-published rows', async (t) => {
  const database = await useDatabase(t);
  await database.fresh();
  const cases = [
    [{ merge_sha: 'a'.repeat(41) }, 'changelog_entries_merge_sha'],
    [{ merge_sha: 'A'.repeat(40) }, 'changelog_entries_merge_sha'],
    [{ pr_number: 0 }, 'changelog_entries_pr_number'],
    [{ pr_title: 'x'.repeat(257) }, 'changelog_entries_pr_title'],
    [{ staff_text: '' }, 'changelog_entries_staff_text'],
    [{ staff_text: 'x'.repeat(1001) }, 'changelog_entries_staff_text'],
    [
      { user_text: 'x'.repeat(281), audience: 'everyone' },
      'changelog_entries_user_text',
    ],
    [{ user_text: '', audience: 'everyone' }, 'changelog_entries_user_text'],
    [
      { user_text: 'You can pin.', audience: 'staff' },
      'changelog_entries_audience_staff',
    ],
    [
      { user_text: null, audience: 'everyone' },
      'changelog_entries_audience_staff',
    ],
    [{ audience: 'friends' }, 'changelog_entries_audience'],
    [
      { published_text: 'You can pin.' },
      'changelog_entries_published_together',
    ],
    [
      { published_text: 'You can pin.', published_audience: 'everyone' },
      'changelog_entries_published_together',
    ],
    [
      {
        published_text: 'x'.repeat(281),
        published_audience: 'everyone',
        published_revision: 1,
      },
      'changelog_entries_published_text',
    ],
    [
      {
        published_text: null,
        published_audience: 'friends',
        published_revision: 1,
      },
      'changelog_entries_published_audience',
    ],
    [{ revision: 0 }, 'changelog_entries_revision'],
    [{ live_version: 'abc' }, 'changelog_entries_live_version'],
  ];
  for (const [values, constraint] of cases)
    assert.equal(
      await failure(insertEntry(database, values)),
      constraint,
      JSON.stringify(values).slice(0, 80),
    );
  assert.equal(await database.count('changelog_entries'), 0);
  // An approval as staff only (a user text removed, then approved) is a whole published copy.
  await insertEntry(database, {
    published_text: null,
    published_audience: 'staff',
    published_revision: 2,
    revision: 2,
    live_version: 'abcdef012345',
  });
  assert.equal(await database.count('changelog_entries'), 1);
});

test('withdrawn columns are all set or all null', async (t) => {
  const database = await useDatabase(t);
  await database.fresh();
  for (const values of [
    { withdrawn_at: '2026-11-06T11:00:00Z' },
    { withdrawn_at: '2026-11-06T11:00:00Z', withdrawn_by: ADA_USER },
    { withdrawn_by: ADA_USER, withdrawn_reason: 'Not shipped' },
    {
      withdrawn_at: '2026-11-06T11:00:00Z',
      withdrawn_by: ADA_USER,
      withdrawn_reason: '',
    },
  ])
    assert.equal(
      await failure(insertEntry(database, values)),
      'changelog_entries_withdrawn_together',
      JSON.stringify(values),
    );
  await insertEntry(database, {
    withdrawn_at: '2026-11-06T11:00:00Z',
    withdrawn_by: ADA_USER,
    withdrawn_reason: 'The change was rolled back',
  });
  assert.equal(await database.count('changelog_entries'), 1);
});

test('changelog_reads holds one timestamp per person', async (t) => {
  const database = await useDatabase(t);
  await database.fresh();
  await database.pool.query(
    `INSERT INTO changelog_reads (user_id, seen_through) VALUES ($1, now())`,
    [ADA_USER],
  );
  assert.equal(
    await failure(
      database.pool.query(
        `INSERT INTO changelog_reads (user_id, seen_through) VALUES ($1, now())`,
        [ADA_USER],
      ),
    ),
    'changelog_reads_pkey',
  );
  assert.equal(
    await failure(
      database.pool.query(
        `INSERT INTO changelog_reads (user_id, seen_through) VALUES (gen_random_uuid(), now())`,
      ),
    ),
    'changelog_reads_user_id_users_id_fk',
  );
  assert.equal(
    await failure(
      database.pool.query(
        `INSERT INTO changelog_reads (user_id, seen_through) VALUES ($1, NULL)
         ON CONFLICT (user_id) DO UPDATE SET seen_through = EXCLUDED.seen_through`,
        [ADA_USER],
      ),
    ),
    '23502',
  );
});

test('the user, admin and pending indexes exist', async (t) => {
  const database = await useDatabase(t);
  const { rows } = await database.pool.query(
    `SELECT indexname, indexdef FROM pg_indexes WHERE tablename = 'changelog_entries' ORDER BY indexname`,
  );
  const defs = Object.fromEntries(rows.map((r) => [r.indexname, r.indexdef]));
  assert.match(
    defs.changelog_entries_user_list,
    /live_at DESC NULLS LAST, pr_number DESC NULLS LAST\) WHERE/,
  );
  assert.match(defs.changelog_entries_user_list, /withdrawn_at IS NULL/);
  assert.match(
    defs.changelog_entries_user_list,
    /published_audience <> 'staff'/,
  );
  assert.match(defs.changelog_entries_merged, /merged_at DESC NULLS LAST/);
  assert.match(
    defs.changelog_entries_pending,
    /\(pr_number\) WHERE \(\(live_at IS NULL\) AND \(withdrawn_at IS NULL\)\)/,
  );
});

test('role_permissions_known accepts both new permissions and still refuses an unknown one', async (t) => {
  const database = await useDatabase(t);
  await database.fresh();
  await database.pool.query(
    `INSERT INTO roles (id, name) VALUES ('r-editor', 'Editor')`,
  );
  await database.pool.query(
    `INSERT INTO role_permissions (role_id, permission)
     VALUES ('r-editor', 'changelog.edit'), ('r-editor', 'changelog.publish')`,
  );
  assert.equal(
    await failure(
      database.pool.query(
        `INSERT INTO role_permissions (role_id, permission) VALUES ('r-editor', 'changelog.delete')`,
      ),
    ),
    'role_permissions_known',
  );
  const { rows } = await database.pool.query(
    `SELECT pg_get_constraintdef(oid) AS def FROM pg_constraint WHERE conname = 'staff_permission_overrides_known'`,
  );
  assert.match(rows[0].def, /changelog\.edit/);
  assert.match(rows[0].def, /changelog\.publish/);
});

// Public API step 13: the "For developers" note, working and published, each null or 1–1,000
// characters. Expand-only: entries without a note are unchanged.
test('developer_text and published_developer_text take null or 1–1,000 characters, never empty', async (t) => {
  const database = await useDatabase(t);
  await database.fresh();
  await insertEntry(database, { developer_text: null });
  await insertEntry(database, {
    pr_number: 141,
    developer_text: '😀'.repeat(1000),
  });
  await insertEntry(database, {
    pr_number: 142,
    developer_text: 'Webhooks: `data.object`.',
    published_developer_text: 'Webhooks: `data.object`.',
    published_audience: 'staff',
    published_revision: 1,
  });
  const { rows } = await database.pool.query(
    `SELECT pr_number, developer_text IS NULL AS none, published_developer_text IS NULL AS unpublished
       FROM changelog_entries ORDER BY pr_number`,
  );
  assert.deepEqual(rows, [
    { pr_number: 140, none: true, unpublished: true },
    { pr_number: 141, none: false, unpublished: true },
    { pr_number: 142, none: false, unpublished: false },
  ]);
  for (const [column, value, constraint] of [
    ['developer_text', '', 'changelog_entries_developer_text'],
    ['developer_text', 'x'.repeat(1001), 'changelog_entries_developer_text'],
    [
      'published_developer_text',
      '',
      'changelog_entries_published_developer_text',
    ],
    [
      'published_developer_text',
      'x'.repeat(1001),
      'changelog_entries_published_developer_text',
    ],
  ])
    assert.equal(
      await failure(insertEntry(database, { pr_number: 150, [column]: value })),
      constraint,
      `${column} ${value.length}`,
    );
});

// Review round 1 (m3): during a blue/green deploy the old release can still approve, and it doesn't
// know the note. Whoever moves published_revision up to the revision publishes the note with it.
test('approving a revision publishes its developer note, even from a release that does not know it', async (t) => {
  const database = await useDatabase(t);
  await database.fresh();
  await insertEntry(database, {
    user_text: 'Pins.',
    audience: 'everyone',
    developer_text: 'Webhooks: one.',
    published_text: 'Pins.',
    published_audience: 'everyone',
    published_revision: 1,
    published_developer_text: 'Webhooks: one.',
    approved_at: '2026-11-06T11:00:00Z',
    approved_by: ADA_USER,
  });
  const published = async () =>
    (
      await database.pool.query(
        'SELECT published_developer_text AS t FROM changelog_entries WHERE pr_number = 140',
      )
    ).rows[0].t;
  // An edit leaves the published copy alone.
  await database.pool.query(
    `UPDATE changelog_entries SET developer_text = 'Webhooks: two.', revision = 2 WHERE pr_number = 140`,
  );
  assert.equal(await published(), 'Webhooks: one.');
  // The old release's approve: every published column but the note.
  await database.pool.query(
    `UPDATE changelog_entries SET published_text = user_text, published_audience = audience,
            published_revision = 2, approved_at = now(), approved_by = $1 WHERE pr_number = 140`,
    [ADA_USER],
  );
  assert.equal(await published(), 'Webhooks: two.');
  // A note removed, then approved: the published copy goes too.
  await database.pool.query(
    `UPDATE changelog_entries SET developer_text = NULL, revision = 3 WHERE pr_number = 140`,
  );
  await database.pool.query(
    `UPDATE changelog_entries SET published_revision = 3 WHERE pr_number = 140`,
  );
  assert.equal(await published(), null);
});
