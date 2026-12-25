import assert from 'node:assert/strict';
import { randomUUID } from 'node:crypto';
import { test } from 'node:test';
import {
  confirmAccountReset,
  coverFor,
  coverRenditionFor,
  deleteAccount,
  deleteStudioData,
  discardStudioDraft,
  forgetStudioDraftCover,
  getMyStudio,
  markStudioCoverRemoval,
  mailSealing,
  myStudioDraftCoverFile,
  openSecret,
  publishStudio,
  removeCover,
  setCover,
  setCoverDesign,
  setStudioDraftCover as setStudioDraftCoverOfPage,
  setStudioDraftCoverDesign,
  staffRemovePageImage,
  startAccountReset,
} from '../../dist/index.js';
import { ADA, useDatabase } from './helpers.mjs';

const sealing = mailSealing(Buffer.alloc(32, 7));
/** The upload's MyStudio; the page id it also returns is for the API's logs (checked below). */
const setStudioDraftCover = async (...args) =>
  (await setStudioDraftCoverOfPage(...args)).studio;

// A cover chosen in Page Studio is a draft (spec 2026-12-07-studio-cover-upload §4.1, §4.3): the
// live cover stays until Publish swaps it on, Discard throws it away, and nothing public can reach
// it before then.

/** An in-memory stand-in for the R2 store. */
function memoryStore() {
  const objects = new Map();
  return {
    endpoint: 'memory://',
    objects,
    removed: [],
    async put(key, webp) {
      objects.set(key, Buffer.from(webp));
    },
    async get(key) {
      return objects.get(key) ?? null;
    },
    async remove(key) {
      this.removed.push(key);
      objects.delete(key);
    },
  };
}

async function fresh(t) {
  const database = await useDatabase(t);
  await database.fresh();
  const rows = (sql, params) =>
    database.pool.query(sql, params).then((r) => r.rows);
  const [{ user_id: userId }] = await rows(
    'SELECT user_id FROM profiles WHERE id = $1',
    [ADA],
  );
  return { ...database, rows, userId };
}

const webp = (label) => Buffer.from(`RIFF0000WEBPVP8 ${label}`);
const versionOf = (path) => Number(/\/(\d+)\.webp$/.exec(path)[1]);

/** A full set of renditions, labelled, as the API cuts them. */
const renditionsOf = (label) => [
  ...[640, 1080, 1600].map((width) => ({
    shape: 'wide',
    width,
    webp: webp(`${label} wide ${width}`),
  })),
  ...[480, 720, 960].map((width) => ({
    shape: 'tall',
    width,
    webp: webp(`${label} tall ${width}`),
  })),
];

const draft = (label, phoneFramed = false) => ({
  band: webp(`${label} band`),
  renditions: renditionsOf(label),
  phoneFramed,
});

/** The live cover a public request would get, at the page's current version. */
async function publicCover(db, rows, store) {
  const [page] = await rows('SELECT cover_path FROM profiles WHERE id = $1', [
    ADA,
  ]);
  if (!page.cover_path) return null;
  return coverFor(
    db,
    { profileId: ADA, version: versionOf(page.cover_path) },
    store,
  );
}

const draftRows = async (rows) => ({
  covers: await rows(
    'SELECT * FROM studio_draft_covers WHERE profile_id = $1',
    [ADA],
  ),
  renditions: await rows(
    'SELECT * FROM studio_draft_cover_renditions WHERE profile_id = $1',
    [ADA],
  ),
});

test('a Studio cover upload is a draft: the live cover is unchanged', async (t) => {
  const { db, rows, userId } = await fresh(t);
  const store = memoryStore();
  await setCover(db, userId, webp('live band'), store, renditionsOf('live'));
  const [before] = await rows(
    'SELECT cover_path, cover_version FROM profiles WHERE id = $1',
    [ADA],
  );

  const studio = await setStudioDraftCover(db, userId, draft('new'), store);

  assert.equal(studio.draftCover.action, 'replace');
  assert.equal(studio.draftCover.phoneFramed, false);
  assert.equal(typeof studio.draftCover.version, 'number');
  const [after] = await rows('SELECT cover_path FROM profiles WHERE id = $1', [
    ADA,
  ]);
  assert.equal(after.cover_path, before.cover_path);
  assert.deepEqual(await publicCover(db, rows, store), webp('live band'));
  assert.deepEqual(
    await coverRenditionFor(
      db,
      { profileId: ADA, version: versionOf(before.cover_path), width: 640 },
      store,
    ),
    webp('live wide 640'),
  );
  // The draft is only the owner's, at its current version.
  const { version } = studio.draftCover;
  assert.deepEqual(
    await myStudioDraftCoverFile(db, userId, { version, file: 'band' }, store),
    { bytes: webp('new band'), type: 'image/webp' },
  );
  assert.deepEqual(
    await myStudioDraftCoverFile(
      db,
      userId,
      { version, file: 'tall-720' },
      store,
    ),
    { bytes: webp('new tall 720'), type: 'image/webp' },
  );
  assert.equal(
    await myStudioDraftCoverFile(
      db,
      userId,
      { version: version - 1, file: 'band' },
      store,
    ),
    null,
  );
  assert.equal(
    await myStudioDraftCoverFile(
      db,
      userId,
      { version, file: 'master' },
      store,
    ),
    null,
  );
  assert.equal(
    await myStudioDraftCoverFile(
      db,
      userId,
      { version, file: 'wide-480' },
      store,
    ),
    null,
  );
  // Another person asking for the same version gets nothing.
  const [{ user_id: tobiUser }] = await rows(
    "SELECT user_id FROM profiles WHERE id <> $1 AND page_state <> 'deleted' LIMIT 1",
    [ADA],
  );
  assert.equal(
    await myStudioDraftCoverFile(
      db,
      tobiUser,
      { version, file: 'band' },
      store,
    ),
    null,
  );
});

test('publishing applies the draft cover and removes the draft', async (t) => {
  const { db, rows, userId } = await fresh(t);
  const store = memoryStore();
  await setCover(db, userId, webp('live band'), store, renditionsOf('live'));
  const [before] = await rows('SELECT cover_path FROM profiles WHERE id = $1', [
    ADA,
  ]);
  const oldKeys = [
    ...(await rows(
      'SELECT object_key FROM profile_covers WHERE profile_id = $1',
      [ADA],
    )),
    ...(await rows(
      'SELECT object_key FROM profile_cover_renditions WHERE profile_id = $1',
      [ADA],
    )),
  ].map((r) => r.object_key);
  const studio = await setStudioDraftCover(
    db,
    userId,
    draft('new', true),
    store,
  );

  const result = await publishStudio(db, userId, { rev: studio.rev }, store);

  assert.equal(result.published, true, JSON.stringify(result.issues));
  assert.equal(result.studio.draftCover, null);
  const [after] = await rows(
    'SELECT cover_path, cover_version FROM profiles WHERE id = $1',
    [ADA],
  );
  assert.notEqual(after.cover_path, before.cover_path);
  assert.ok(versionOf(after.cover_path) > versionOf(before.cover_path));
  assert.deepEqual(await publicCover(db, rows, store), webp('new band'));
  const [cover] = await rows(
    'SELECT version, phone_framed FROM profile_covers WHERE profile_id = $1',
    [ADA],
  );
  assert.equal(cover.version, versionOf(after.cover_path));
  assert.equal(cover.phone_framed, true);
  const renditions = await rows(
    'SELECT version, shape, width FROM profile_cover_renditions WHERE profile_id = $1 ORDER BY shape, width',
    [ADA],
  );
  assert.equal(renditions.length, 6);
  assert.ok(renditions.every((r) => r.version === cover.version));
  for (const r of renditions)
    assert.deepEqual(
      await coverRenditionFor(
        db,
        {
          profileId: ADA,
          version: cover.version,
          shape: r.shape,
          width: r.width,
        },
        store,
      ),
      webp(`new ${r.shape} ${r.width}`),
    );
  const left = await draftRows(rows);
  assert.equal(left.covers.length, 0);
  assert.equal(left.renditions.length, 0);
  // The old live files went after the commit; the new ones are kept.
  for (const key of oldKeys) assert.equal(store.objects.has(key), false);
  assert.equal(store.objects.size, 7);
  assert.equal(result.studio.coverFraming, 'framed');
});

test('publishing a draft cover kept in Postgres moves its bytes to the live cover', async (t) => {
  const { db, rows, userId } = await fresh(t);
  const studio = await setStudioDraftCover(db, userId, draft('pg'));
  const result = await publishStudio(db, userId, { rev: studio.rev });
  assert.equal(result.published, true, JSON.stringify(result.issues));
  assert.deepEqual(await publicCover(db, rows), webp('pg band'));
  const [cover] = await rows(
    'SELECT version FROM profile_covers WHERE profile_id = $1',
    [ADA],
  );
  assert.deepEqual(
    await coverRenditionFor(db, {
      profileId: ADA,
      version: cover.version,
      shape: 'tall',
      width: 480,
    }),
    webp('pg tall 480'),
  );
  assert.equal((await draftRows(rows)).covers.length, 0);
});

test('discard drops the draft cover and its files', async (t) => {
  const { db, rows, userId } = await fresh(t);
  const store = memoryStore();
  await setCover(db, userId, webp('live band'), store, renditionsOf('live'));
  const liveKeys = new Set(store.objects.keys());
  await setStudioDraftCover(db, userId, draft('new'), store);
  const draftKeys = [...store.objects.keys()].filter((k) => !liveKeys.has(k));
  assert.equal(draftKeys.length, 7);

  const studio = await discardStudioDraft(db, userId, store);

  assert.equal(studio.draftCover, null);
  for (const key of draftKeys) assert.equal(store.objects.has(key), false);
  for (const key of liveKeys) assert.equal(store.objects.has(key), true);
  const left = await draftRows(rows);
  assert.equal(left.covers.length, 0);
  assert.equal(left.renditions.length, 0);
  assert.deepEqual(await publicCover(db, rows, store), webp('live band'));
});

test('keeping the live cover forgets the draft and its files', async (t) => {
  const { db, rows, userId } = await fresh(t);
  const store = memoryStore();
  await setCover(db, userId, webp('live band'), store, renditionsOf('live'));
  const liveKeys = new Set(store.objects.keys());
  await setStudioDraftCover(db, userId, draft('new'), store);

  const studio = await forgetStudioDraftCover(db, userId, store);

  assert.equal(studio.draftCover, null);
  assert.deepEqual(new Set(store.objects.keys()), liveKeys);
  assert.equal((await draftRows(rows)).covers.length, 0);
});

test('a removal is published as no cover', async (t) => {
  const { db, rows, userId } = await fresh(t);
  const store = memoryStore();
  await setCover(db, userId, webp('live band'), store, renditionsOf('live'));
  await setStudioDraftCover(db, userId, draft('new'), store);
  const liveKeys = (
    await rows('SELECT object_key FROM profile_covers WHERE profile_id = $1', [
      ADA,
    ])
  ).map((r) => r.object_key);

  const marked = await markStudioCoverRemoval(db, userId, store);

  assert.equal(marked.draftCover.action, 'remove');
  // The draft photo it replaced is gone; the live one stays until Publish.
  assert.equal((await draftRows(rows)).renditions.length, 0);
  assert.equal(store.objects.size, 7);
  assert.deepEqual(await publicCover(db, rows, store), webp('live band'));

  const result = await publishStudio(db, userId, { rev: marked.rev }, store);

  assert.equal(result.published, true, JSON.stringify(result.issues));
  const [page] = await rows('SELECT cover_path FROM profiles WHERE id = $1', [
    ADA,
  ]);
  assert.equal(page.cover_path, null);
  assert.equal(
    (await rows('SELECT 1 FROM profile_covers WHERE profile_id = $1', [ADA]))
      .length,
    0,
  );
  for (const key of liveKeys) assert.equal(store.objects.has(key), false);
  assert.equal(store.objects.size, 0);
  assert.equal(result.studio.draftCover, null);
  assert.equal((await draftRows(rows)).covers.length, 0);
});

test('removal with no live photo forgets the draft', async (t) => {
  const { db, rows, userId } = await fresh(t);
  const store = memoryStore();
  await setStudioDraftCover(db, userId, draft('new'), store);
  assert.equal(store.objects.size, 7);

  const studio = await markStudioCoverRemoval(db, userId, store);

  assert.equal(studio.draftCover, null);
  assert.equal(store.objects.size, 0);
  const left = await draftRows(rows);
  assert.equal(left.covers.length, 0);
  assert.equal(left.renditions.length, 0);
});

test('a draft cover alone makes the page unpublished-changed and publishable', async (t) => {
  const { db, rows, userId } = await fresh(t);
  const store = memoryStore();
  // Never used Studio: no Studio row yet. The upload alone is publishable at rev 0.
  const first = await setStudioDraftCover(db, userId, draft('one'), store);
  assert.notEqual(first.draftCover, null);
  assert.equal(first.rev, 0);
  const published = await publishStudio(db, userId, { rev: first.rev }, store);
  assert.equal(published.published, true, JSON.stringify(published.issues));
  assert.deepEqual(await publicCover(db, rows, store), webp('one band'));

  // Published and unchanged: the draft document is the published one, and a cover alone still
  // counts as a change to publish.
  const second = await setStudioDraftCover(db, userId, draft('two'), store);
  assert.deepEqual(second.draft, second.published);
  assert.notEqual(second.draftCover, null);
  assert.equal(second.rev, published.studio.rev);
  const again = await publishStudio(db, userId, { rev: second.rev }, store);
  assert.equal(again.published, true, JSON.stringify(again.issues));
  assert.deepEqual(await publicCover(db, rows, store), webp('two band'));
});

test('coverKind and coverFraming follow the draft', async (t) => {
  const { db, userId } = await fresh(t);
  const store = memoryStore();
  const none = await getMyStudio(db, userId);
  assert.notEqual(none.context.coverKind, 'photo');
  assert.equal(none.coverFraming, null);
  assert.equal(none.draftCover, null);

  const drafted = await setStudioDraftCover(
    db,
    userId,
    draft('new', true),
    store,
  );
  assert.equal(drafted.context.coverKind, 'photo');
  assert.equal(drafted.coverFraming, 'framed');

  await setCover(db, userId, webp('live band'), store, renditionsOf('live'));
  const forgotten = await forgetStudioDraftCover(db, userId, store);
  assert.equal(forgotten.context.coverKind, 'photo');
  assert.equal(forgotten.coverFraming, 'automatic');

  const removing = await markStudioCoverRemoval(db, userId, store);
  assert.equal(removing.draftCover.action, 'remove');
  assert.equal(removing.context.coverKind, none.context.coverKind);
  assert.equal(removing.coverFraming, null);
  assert.equal(
    (await getMyStudio(db, userId)).context.coverKind,
    none.context.coverKind,
  );
});

test('a failed swap rolls publish back', async (t) => {
  const { db, pool, rows, userId } = await fresh(t);
  const store = memoryStore();
  await setCover(db, userId, webp('live band'), store, renditionsOf('live'));
  const studio = await setStudioDraftCover(
    db,
    userId,
    draft('new', true),
    store,
  );
  const snapshot = async () => ({
    page: await rows(
      'SELECT cover_path, cover_version FROM profiles WHERE id = $1',
      [ADA],
    ),
    cover: await rows(
      'SELECT version, object_key, phone_framed FROM profile_covers WHERE profile_id = $1',
      [ADA],
    ),
    renditions: await rows(
      'SELECT version, shape, width, object_key FROM profile_cover_renditions WHERE profile_id = $1 ORDER BY shape, width',
      [ADA],
    ),
    draft: await draftRows(rows),
    studio: await rows(
      'SELECT published, published_at FROM page_studios WHERE profile_id = $1',
      [ADA],
    ),
    objects: [...store.objects.keys()].sort(),
  });
  const before = await snapshot();
  // The live cover's write fails inside publish's transaction, after the draft files were read.
  await pool.query(`
    CREATE FUNCTION test_refuse_cover() RETURNS trigger LANGUAGE plpgsql AS $$
    BEGIN RAISE EXCEPTION 'cover write refused'; END $$;
    CREATE TRIGGER test_refuse_cover BEFORE INSERT OR UPDATE ON profile_covers
      FOR EACH ROW EXECUTE FUNCTION test_refuse_cover();
  `);
  try {
    // The trigger's refusal and nothing else: P0001 is RAISE EXCEPTION's SQLSTATE. Persistence
    // errors never carry the driver's message (it can quote values), so the words "cover write
    // refused" can't be matched; the state is what only that trigger raises here.
    await assert.rejects(
      publishStudio(db, userId, { rev: studio.rev }, store),
      {
        name: 'PersistenceError',
        sqlState: 'P0001',
      },
    );
  } finally {
    await pool.query(`
      DROP TRIGGER test_refuse_cover ON profile_covers;
      DROP FUNCTION test_refuse_cover();
    `);
  }

  assert.deepEqual(await snapshot(), before);
  assert.deepEqual(store.removed, []);
  assert.deepEqual(await publicCover(db, rows, store), webp('live band'));
});

/** Starts a staff reset of Ada's page and reads the emailed link, as account-reset.test does. */
async function resetLink(pool, db) {
  await pool.query(
    `UPDATE users SET email = 'ada@example.com', email_verified_at = now() WHERE id = (SELECT user_id FROM profiles WHERE id = $1)`,
    [ADA],
  );
  const staffId = randomUUID();
  await pool.query(
    `INSERT INTO users (id, phone_e164, email, email_verified_at)
     VALUES ($1, '+2348000000777', 'ops.lead@example.com', now())`,
    [staffId],
  );
  await pool.query(
    `INSERT INTO roles (id, name) VALUES ('resetter', 'resetter') ON CONFLICT DO NOTHING`,
  );
  await pool.query(
    `INSERT INTO role_permissions (role_id, permission) VALUES ('resetter', 'accounts.reset')
     ON CONFLICT DO NOTHING`,
  );
  await pool.query(
    `INSERT INTO staff (user_id, role_id, granted_at, enrolled_at)
     VALUES ($1, 'resetter', now(), now())`,
    [staffId],
  );
  const { resetId } = await startAccountReset(db, {
    profileId: ADA,
    staffUserId: staffId,
    reason: 'She asked by email to start her page again',
    sealing,
  });
  const {
    rows: [mail],
  } = await pool.query(
    `SELECT data_sealed FROM mail_messages WHERE dedupe_key = $1`,
    [`account_reset_confirm.${resetId}`],
  );
  return JSON.parse(openSecret(sealing.key, mail.data_sealed)).token;
}

test('deleting Studio data, resetting or deleting the account removes the draft cover and files', async (t) => {
  for (const how of ['studio data', 'reset', 'delete']) {
    await t.test(how, async (t) => {
      const { db, pool, rows, userId } = await fresh(t);
      const store = memoryStore();
      await setStudioDraftCover(db, userId, draft('new'), store);
      assert.equal(store.objects.size, 7);
      // No money of theirs is left, so neither is refused.
      await rows("UPDATE tips SET status = 'FAILED' WHERE profile_id = $1", [
        ADA,
      ]);
      if (how === 'studio data') {
        const keys = await db.transaction((tx) => deleteStudioData(tx, ADA));
        assert.equal(keys.length, 7);
        for (const key of keys) await store.remove(key);
      } else if (how === 'reset') {
        const token = await resetLink(pool, db);
        const result = await confirmAccountReset(db, {
          token,
          userId,
          sealing,
          photos: store,
        });
        assert.equal(result.state, 'done');
      } else await deleteAccount(db, { userId, sealing, photos: store });
      const left = await draftRows(rows);
      assert.equal(left.covers.length, 0);
      assert.equal(left.renditions.length, 0);
      assert.equal(store.objects.size, 0);
    });
  }
});

test('two uploads at once leave one draft at the higher version', async (t) => {
  const { db, rows, userId } = await fresh(t);
  const store = memoryStore();
  const [a, b] = await Promise.all([
    setStudioDraftCover(db, userId, draft('a'), store),
    setStudioDraftCover(db, userId, draft('b'), store),
  ]);
  const { covers, renditions } = await draftRows(rows);
  assert.equal(covers.length, 1);
  const higher = Math.max(a.draftCover.version, b.draftCover.version);
  assert.notEqual(a.draftCover.version, b.draftCover.version);
  assert.equal(covers[0].version, higher);
  assert.equal(renditions.length, 6);
  assert.ok(renditions.every((r) => r.version === higher));
  // Only the winner's files are left.
  assert.equal(store.objects.size, 7);
  const winner = higher === a.draftCover.version ? 'a' : 'b';
  assert.deepEqual(
    await myStudioDraftCoverFile(
      db,
      userId,
      { version: higher, file: 'band' },
      store,
    ),
    { bytes: webp(`${winner} band`), type: 'image/webp' },
  );
});

test('a Settings upload while a draft exists keeps the draft and its files', async (t) => {
  const { db, rows, userId } = await fresh(t);
  const store = memoryStore();
  await setCover(db, userId, webp('live one'), store, renditionsOf('one'));
  const studio = await setStudioDraftCover(db, userId, draft('new'), store);
  const draftKeys = [
    ...(await rows(
      'SELECT object_key FROM studio_draft_covers WHERE profile_id = $1',
      [ADA],
    )),
    ...(await rows(
      'SELECT object_key FROM studio_draft_cover_renditions WHERE profile_id = $1',
      [ADA],
    )),
  ].map((r) => r.object_key);
  assert.equal(draftKeys.length, 7);

  await setCover(db, userId, webp('live two'), store, renditionsOf('two'));

  for (const key of draftKeys) assert.equal(store.objects.has(key), true);
  const after = await getMyStudio(db, userId);
  assert.deepEqual(after.draftCover, studio.draftCover);
  assert.deepEqual(await publicCover(db, rows, store), webp('live two'));
  // Publish still applies the draft (spec §4.3).
  const result = await publishStudio(db, userId, { rev: after.rev }, store);
  assert.equal(result.published, true, JSON.stringify(result.issues));
  assert.deepEqual(await publicCover(db, rows, store), webp('new band'));
});

// Task 3's "Your live cover changed after you chose this one" compares these two.
test('the draft cover and the live cover say when they were chosen', async (t) => {
  const { db, rows, userId } = await fresh(t);
  const store = memoryStore();
  const tick = () => new Promise((resolve) => setTimeout(resolve, 5));
  const changedAt = async () =>
    (
      await rows('SELECT cover_changed_at FROM profiles WHERE id = $1', [ADA])
    )[0].cover_changed_at?.toISOString() ?? null;
  const draftCreatedAt = async () =>
    (
      await rows(
        'SELECT created_at FROM studio_draft_covers WHERE profile_id = $1',
        [ADA],
      )
    )[0].created_at.toISOString();

  // Never had a photo: no time.
  assert.equal((await getMyStudio(db, userId)).liveCoverChangedAt, null);

  await setCover(db, userId, webp('live one'), store, renditionsOf('one'));
  const set = (await getMyStudio(db, userId)).liveCoverChangedAt;
  assert.equal(typeof set, 'string');
  assert.equal(set, await changedAt());

  await tick();
  const chosen = await setStudioDraftCover(db, userId, draft('new'), store);
  assert.equal(chosen.draftCover.createdAt, await draftCreatedAt());
  assert.ok(chosen.draftCover.createdAt > set);
  // A Studio draft is not a change to the live cover.
  assert.equal(chosen.liveCoverChangedAt, set);

  // Settings uploads after the draft was chosen: later than the draft.
  await tick();
  await setCover(db, userId, webp('live two'), store, renditionsOf('two'));
  const uploaded = await getMyStudio(db, userId);
  assert.ok(uploaded.liveCoverChangedAt > chosen.draftCover.createdAt);
  assert.deepEqual(uploaded.draftCover, chosen.draftCover);

  // Settings removes it: the time moves on, it is not lost with the row.
  await tick();
  await removeCover(db, userId, store);
  const removed = (await getMyStudio(db, userId)).liveCoverChangedAt;
  assert.ok(removed > uploaded.liveCoverChangedAt, removed);
  assert.equal(removed, await changedAt());

  // Staff removing the photo changes the live cover too.
  await setCover(db, userId, webp('live three'), store, renditionsOf('three'));
  const three = (await getMyStudio(db, userId)).liveCoverChangedAt;
  await tick();
  await staffRemovePageImage(db, {
    profileId: ADA,
    staffUserId: '00000000-0000-7000-8000-000000007c11',
    image: 'cover',
    reason: 'test',
    sealing,
    store,
  });
  assert.ok((await getMyStudio(db, userId)).liveCoverChangedAt > three);

  // A removal draft says when it was chosen too.
  await setCover(db, userId, webp('live four'), store, renditionsOf('four'));
  const marked = await markStudioCoverRemoval(db, userId, store);
  assert.deepEqual(marked.draftCover, {
    action: 'remove',
    createdAt: await draftCreatedAt(),
  });

  // Publishing a draft changes the live cover: the time is the publish's.
  const before = (await getMyStudio(db, userId)).liveCoverChangedAt;
  await tick();
  const result = await publishStudio(db, userId, { rev: marked.rev }, store);
  assert.equal(result.published, true, JSON.stringify(result.issues));
  assert.ok(result.studio.liveCoverChangedAt > before);
});

// Fix round 1: the editor asks only for the draft's files that exist (a cut that timed out under
// load stores the band alone, or the tall crops without the wide copies).
test('the draft cover lists the renditions it has', async (t) => {
  const { db, userId } = await fresh(t);
  const store = memoryStore();
  const stored = await setStudioDraftCoverOfPage(
    db,
    userId,
    draft('full'),
    store,
  );
  assert.equal(stored.profileId, ADA);
  assert.equal('profileId' in stored.studio, false);
  const full = stored.studio;
  assert.deepEqual(full.draftCover.widths, [640, 1080, 1600]);
  assert.deepEqual(full.draftCover.tallWidths, [480, 720, 960]);

  const bare = await setStudioDraftCover(
    db,
    userId,
    { band: webp('bare band'), renditions: [], phoneFramed: false },
    store,
  );
  assert.deepEqual(bare.draftCover.widths, []);
  assert.deepEqual(bare.draftCover.tallWidths, []);
  assert.deepEqual(
    await myStudioDraftCoverFile(
      db,
      userId,
      { version: bare.draftCover.version, file: 'band' },
      store,
    ),
    { bytes: webp('bare band'), type: 'image/webp' },
  );

  const tallOnly = await setStudioDraftCover(
    db,
    userId,
    {
      band: webp('tall band'),
      renditions: renditionsOf('t').filter((r) => r.shape === 'tall'),
      phoneFramed: true,
    },
    store,
  );
  assert.deepEqual(tallOnly.draftCover.widths, []);
  assert.deepEqual(tallOnly.draftCover.tallWidths, [480, 720, 960]);
  assert.deepEqual(
    (await getMyStudio(db, userId)).draftCover,
    tallOnly.draftCover,
  );
});

// Fix round 1: the times are taken when the write runs under the page's lock, not when its
// transaction began, so a write that waited on the lock is never dated before the one it waited on.
test('a cover write that waited on the page lock is dated after the lock was released', async (t) => {
  const { db, pool, rows, userId } = await fresh(t);
  const store = memoryStore();
  /** Runs `write` while the page is locked, and returns the moment the lock was released. */
  async function afterLock(write) {
    const client = await pool.connect();
    try {
      await client.query('BEGIN');
      await client.query('SELECT 1 FROM profiles WHERE id = $1 FOR UPDATE', [
        ADA,
      ]);
      const pending = write();
      await new Promise((resolve) => setTimeout(resolve, 200));
      const [{ at }] = (await client.query('SELECT clock_timestamp() AS at'))
        .rows;
      await client.query('COMMIT');
      await pending;
      return at.toISOString();
    } finally {
      client.release();
    }
  }
  const changedAt = async () =>
    (
      await rows('SELECT cover_changed_at FROM profiles WHERE id = $1', [ADA])
    )[0].cover_changed_at.toISOString();
  const draftAt = async () =>
    (
      await rows(
        'SELECT created_at FROM studio_draft_covers WHERE profile_id = $1',
        [ADA],
      )
    )[0].created_at.toISOString();

  let released = await afterLock(() =>
    setCover(db, userId, webp('live'), store, renditionsOf('live')),
  );
  assert.ok((await changedAt()) >= released, 'Settings upload');
  released = await afterLock(() =>
    setStudioDraftCover(db, userId, draft('new'), store),
  );
  assert.ok((await draftAt()) >= released, 'Studio upload');
  released = await afterLock(() => markStudioCoverRemoval(db, userId, store));
  assert.ok((await draftAt()) >= released, 'Studio removal');
  released = await afterLock(() => removeCover(db, userId, store));
  assert.ok((await changedAt()) >= released, 'Settings removal');
  await setCover(db, userId, webp('again'), store, renditionsOf('again'));
  released = await afterLock(() =>
    staffRemovePageImage(db, {
      profileId: ADA,
      staffUserId: '00000000-0000-7000-8000-000000007c11',
      image: 'cover',
      reason: 'test',
      sealing,
      store,
    }),
  );
  assert.ok((await changedAt()) >= released, 'staff removal');
});

// One of TipMe's own covers waits for Publish too (owner, 24 Dec 2026).

const pageCover = async (rows) =>
  (
    await rows(
      `SELECT cover_path, cover_design AS design, cover_colour AS colour,
              cover_animation AS animation, cover_motion AS motion
         FROM profiles WHERE id = $1`,
      [ADA],
    )
  )[0];
const setPlan = (rows, plan) =>
  rows('UPDATE profiles SET plan = $2 WHERE id = $1', [ADA, plan]);
const LAGOON = { design: 'lagoon', colour: null };

test('a chosen TipMe cover waits for Publish, which also takes the photo off', async (t) => {
  const { db, rows, userId } = await fresh(t);
  const store = memoryStore();
  await setCover(db, userId, webp('live'), store, renditionsOf('live'));
  const before = await pageCover(rows);
  await setStudioDraftCover(db, userId, draft('waiting'), store);

  const studio = await setStudioDraftCoverDesign(db, userId, LAGOON, store);
  assert.equal(studio.draftCover.action, 'design');
  assert.deepEqual(studio.draftCover.choice, {
    design: 'lagoon',
    colour: null,
    animation: null,
    motion: null,
  });
  assert.equal(studio.context.coverKind, 'design');
  assert.equal(studio.coverFraming, null);
  // Nothing on the page moved, and the photo that was waiting is gone with its files.
  assert.deepEqual(await pageCover(rows), before);
  assert.deepEqual(await publicCover(db, rows, store), webp('live'));
  assert.equal((await draftRows(rows)).renditions.length, 0);
  assert.equal(
    [...store.objects.values()].some((b) => b.includes('waiting')),
    false,
  );

  const result = await publishStudio(db, userId, { rev: studio.rev }, store);
  assert.equal(result.published, true);
  assert.equal(result.studio.draftCover, null);
  const after = await pageCover(rows);
  assert.equal(after.cover_path, null);
  assert.equal(after.design, 'lagoon');
  assert.equal(store.objects.size, 0);
});

test('Discard, Keep my live cover and the cover already shown leave nothing waiting', async (t) => {
  const { db, rows, userId } = await fresh(t);
  const before = await pageCover(rows);
  await setStudioDraftCoverDesign(db, userId, LAGOON);
  assert.equal((await discardStudioDraft(db, userId)).draftCover, null);
  await setStudioDraftCoverDesign(db, userId, LAGOON);
  assert.equal((await forgetStudioDraftCover(db, userId)).draftCover, null);
  assert.deepEqual(await pageCover(rows), before);

  // Going back to what people see is no change to publish.
  await setCoverDesign(db, userId, LAGOON);
  await setStudioDraftCoverDesign(db, userId, { design: 'danfo' });
  const back = await setStudioDraftCoverDesign(db, userId, LAGOON);
  assert.equal(back.draftCover, null);
  assert.equal((await draftRows(rows)).covers.length, 0);
});

test('TipMe’s own pick can be the draft, and a cover set at once replaces it', async (t) => {
  const { db, rows, userId } = await fresh(t);
  await setCoverDesign(db, userId, LAGOON);
  const studio = await setStudioDraftCoverDesign(db, userId, { design: null });
  assert.equal(studio.draftCover.choice.design, null);
  assert.equal(studio.context.coverKind, 'automatic');
  // Today's editors and Settings save at once: the last one chosen wins.
  await setCoverDesign(db, userId, { design: 'danfo' });
  assert.equal((await getMyStudio(db, userId)).draftCover, null);
  // A photo waiting for Publish is left alone, as before.
  const store = memoryStore();
  await setStudioDraftCover(db, userId, draft('photo'), store);
  await setCoverDesign(db, userId, LAGOON);
  assert.equal((await getMyStudio(db, userId)).draftCover.action, 'replace');
  assert.equal((await pageCover(rows)).design, 'lagoon');
});

test('a Pro cover is refused on Free, keeps the draft before it, and survives a lapse', async (t) => {
  const { db, rows, userId } = await fresh(t);
  const loop = { design: null, animation: 'drift', motion: 'loop' };
  await setPlan(rows, 'free');
  await setStudioDraftCoverDesign(db, userId, LAGOON);
  await assert.rejects(setStudioDraftCoverDesign(db, userId, loop), {
    code: 'COVER_DESIGN_PRO_REQUIRED',
  });
  assert.equal(
    (await getMyStudio(db, userId)).draftCover.choice.design,
    'lagoon',
  );

  await setPlan(rows, 'pro');
  const studio = await setStudioDraftCoverDesign(db, userId, loop);
  await setPlan(rows, 'free');
  // Published after Pro ended: kept on the page as any choice is through a lapse.
  const result = await publishStudio(db, userId, { rev: studio.rev });
  assert.equal(result.published, true);
  const { cover_path, ...kept } = await pageCover(rows);
  assert.equal(cover_path, null);
  assert.deepEqual(kept, {
    design: null,
    colour: null,
    animation: 'drift',
    motion: 'loop',
  });
});

test('erasing a page takes a waiting TipMe cover with it', async (t) => {
  const { db, rows, userId } = await fresh(t);
  await setStudioDraftCoverDesign(db, userId, LAGOON);
  await db.transaction((tx) => deleteStudioData(tx, ADA));
  assert.equal((await draftRows(rows)).covers.length, 0);
});
