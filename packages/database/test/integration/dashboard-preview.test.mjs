import assert from 'node:assert/strict';
import { test } from 'node:test';
import {
  DEMO_PROFILES,
  addDashboardPreviewEmail,
  listDashboardPreviewEmails,
  dashboardPreviewFor,
  removeDashboardPreviewEmail,
  setDashboardPreviewChoice,
} from '../../dist/index.js';
import { useDatabase } from './helpers.mjs';

// Preview emails for the new dashboard (owner, 13 Dec 2026): staff list emails on the
// dashboard_poster switch; a person whose verified account email is listed chooses which dashboard
// they see. Audited like the switch, under the same permission. Not money.

const STAFF = DEMO_PROFILES[0].userId;
const PERSON = DEMO_PROFILES[1].userId;
const REASON = 'Testing the new dashboard on staging';

async function fresh(t) {
  const database = await useDatabase(t);
  await database.fresh();
  const rows = (sql, params) =>
    database.pool.query(sql, params).then((r) => r.rows);
  await rows(
    `UPDATE users SET email = $2, email_verified_at = now() WHERE id = $1`,
    [PERSON, 'Preview.Person@Example.com'],
  );
  return { ...database, rows };
}

test('staff add an email: stored in lower case, masked on the screen, audited', async (t) => {
  const { db, rows } = await fresh(t);
  const added = await addDashboardPreviewEmail(db, {
    staffId: STAFF,
    email: '  Preview.Person@EXAMPLE.com ',
    reason: REASON,
  });
  assert.equal(added.ok, true);
  const list = await listDashboardPreviewEmails(db);
  assert.equal(list.length, 1);
  assert.equal(list[0].email, 'p•••@example.com');
  assert.equal(list[0].addedBy, STAFF);
  assert.equal(list[0].reason, REASON);
  const [stored] = await rows(`SELECT email FROM dashboard_preview_emails`);
  assert.equal(stored.email, 'preview.person@example.com');
  const audit = await rows(
    `SELECT action, permission, subject_type, subject_id, reason FROM audit_events
     WHERE action LIKE 'dashboard_preview.%'`,
  );
  assert.deepEqual(audit, [
    {
      action: 'dashboard_preview.email_added',
      permission: 'switches.manage',
      subject_type: 'dashboard_preview_email',
      subject_id: list[0].id,
      reason: REASON,
    },
  ]);
  assert.ok(
    !JSON.stringify(audit).includes('preview.person'),
    'the audit never keeps the address',
  );
});

test('an address that is not one, or one already listed, is refused', async (t) => {
  const { db } = await fresh(t);
  const input = { staffId: STAFF, reason: REASON };
  assert.deepEqual(
    await addDashboardPreviewEmail(db, { ...input, email: 'not an email' }),
    { ok: false, reason: 'invalid_email' },
  );
  await addDashboardPreviewEmail(db, { ...input, email: 'a@example.com' });
  assert.deepEqual(
    await addDashboardPreviewEmail(db, { ...input, email: 'A@Example.com' }),
    { ok: false, reason: 'already_listed' },
  );
  assert.equal((await listDashboardPreviewEmails(db)).length, 1);
});

test('a short reason is refused', async (t) => {
  const { db } = await fresh(t);
  await assert.rejects(
    addDashboardPreviewEmail(db, {
      staffId: STAFF,
      email: 'a@example.com',
      reason: 'short',
    }),
    { code: 'INVALID_INPUT' },
  );
});

test('a listed person sees the new dashboard by default and may turn it off and on', async (t) => {
  const { db } = await fresh(t);
  assert.deepEqual(await dashboardPreviewFor(db, PERSON), {
    listed: false,
    useNew: false,
    entryId: null,
  });
  const added = await addDashboardPreviewEmail(db, {
    staffId: STAFF,
    email: 'preview.person@example.com',
    reason: REASON,
  });
  // The live entry's id: a preview ticket is bound to it.
  assert.deepEqual(await dashboardPreviewFor(db, PERSON), {
    listed: true,
    useNew: true,
    entryId: added.id,
  });
  assert.equal(
    await setDashboardPreviewChoice(db, { userId: PERSON, useNew: false }),
    true,
  );
  assert.deepEqual(await dashboardPreviewFor(db, PERSON), {
    listed: true,
    useNew: false,
    entryId: added.id,
  });
  await setDashboardPreviewChoice(db, { userId: PERSON, useNew: true });
  assert.deepEqual(await dashboardPreviewFor(db, PERSON), {
    listed: true,
    useNew: true,
    entryId: added.id,
  });
});

test('someone not listed cannot store a choice', async (t) => {
  const { db, rows } = await fresh(t);
  assert.equal(
    await setDashboardPreviewChoice(db, { userId: PERSON, useNew: true }),
    false,
  );
  assert.deepEqual(await rows(`SELECT * FROM dashboard_preview_choices`), []);
});

test('an unverified account email is never matched', async (t) => {
  const { db, rows } = await fresh(t);
  await rows(`UPDATE users SET email_verified_at = NULL WHERE id = $1`, [
    PERSON,
  ]);
  await addDashboardPreviewEmail(db, {
    staffId: STAFF,
    email: 'preview.person@example.com',
    reason: REASON,
  });
  assert.equal((await dashboardPreviewFor(db, PERSON)).listed, false);
});

test('removing the email ends the preview at once, keeps the row as history, and is audited', async (t) => {
  const { db, rows } = await fresh(t);
  await addDashboardPreviewEmail(db, {
    staffId: STAFF,
    email: 'preview.person@example.com',
    reason: REASON,
  });
  const [entry] = await listDashboardPreviewEmails(db);
  assert.equal(
    await removeDashboardPreviewEmail(db, {
      staffId: STAFF,
      id: entry.id,
      reason: 'The staging test is finished now',
    }),
    true,
  );
  assert.deepEqual(await listDashboardPreviewEmails(db), []);
  assert.deepEqual(await dashboardPreviewFor(db, PERSON), {
    listed: false,
    useNew: false,
    entryId: null,
  });
  const [kept] = await rows(
    `SELECT removed_by, remove_reason FROM dashboard_preview_emails`,
  );
  assert.equal(kept.removed_by, STAFF);
  const audit = await rows(
    `SELECT subject_id FROM audit_events WHERE action = 'dashboard_preview.email_removed'`,
  );
  assert.deepEqual(audit, [{ subject_id: entry.id }]);
  // A second removal, or an unknown id, finds nothing.
  assert.equal(
    await removeDashboardPreviewEmail(db, {
      staffId: STAFF,
      id: entry.id,
      reason: 'The staging test is finished now',
    }),
    false,
  );
  assert.equal(
    await removeDashboardPreviewEmail(db, {
      staffId: STAFF,
      id: 'not-a-uuid',
      reason: 'The staging test is finished now',
    }),
    false,
  );
  // The same address can be listed again afterwards.
  const again = await addDashboardPreviewEmail(db, {
    staffId: STAFF,
    email: 'preview.person@example.com',
    reason: REASON,
  });
  assert.equal(again.ok, true);
  assert.notEqual(again.id, entry.id);
  assert.equal((await dashboardPreviewFor(db, PERSON)).entryId, again.id);
});
