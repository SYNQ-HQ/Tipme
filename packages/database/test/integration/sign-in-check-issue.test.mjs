import assert from 'node:assert/strict';
import { test } from 'node:test';
import {
  autoResolveIssues,
  setSignInCheckIssue,
} from '../../dist/index.js';
import { useDatabase } from './helpers.mjs';

// The bot check on sign-in codes, on but protecting nothing (review of #568, S2): one staff issue
// while it lasts, closed by itself.

test('the bot check’s issue', async (t) => {
  const database = await useDatabase(t);
  const at = (minutes) =>
    new Date(Date.parse('2026-12-22T10:00:00Z') + minutes * 60_000);
  const set = (problem, minutes) =>
    setSignInCheckIssue(database.db, { problem, now: at(minutes) });
  const rows = async () =>
    (
      await database.pool.query(
        `SELECT id, kind, severity, status, summary, subject, resolved_by FROM issues ORDER BY opened_at`,
      )
    ).rows;

  await t.test('opens once, however often it is told', async () => {
    await database.fresh();
    // At the same moment too: two requests, or two copies of the API.
    const answers = await Promise.all([
      set('keys_refused', 0),
      set('keys_refused', 0),
      set('unreachable', 1),
    ]);
    assert.equal(answers.filter((a) => a === 'opened').length, 1);
    assert.equal(await set('keys_refused', 2), 'unchanged');
    const [issue, ...more] = await rows();
    assert.equal(more.length, 0);
    assert.equal(issue.kind, 'sign_in_code_spike');
    assert.equal(issue.severity, 'account');
    assert.equal(issue.status, 'open');
    assert.match(issue.summary, /Bot check on sign-in codes/);
    assert.match(issue.summary, /protecting nothing/);
    assert.doesNotMatch(issue.summary, /More sign-in codes than usual/);
  });

  await t.test('each cause has its own words, and nothing else', async () => {
    for (const [problem, words] of [
      ['not_set_up', /TURNSTILE_SECRET_KEY/],
      ['keys_refused', /swapped/],
      ['unreachable', /Cloudflare/],
    ]) {
      await database.fresh();
      await set(problem, 0);
      const [issue] = await rows();
      assert.match(issue.summary, words, problem);
      assert.deepEqual(issue.subject, { signInCheck: problem });
    }
  });

  await t.test(
    'closes by itself once checks work, and a later fault is a new issue',
    async () => {
      await database.fresh();
      assert.equal(await set(null, 0), 'unchanged');
      await set('unreachable', 1);
      await autoResolveIssues(database.db, at(2));
      assert.equal((await rows())[0].status, 'open');
      assert.equal(await set(null, 3), 'closed');
      const [closed] = await rows();
      assert.equal(closed.status, 'resolved');
      assert.equal(closed.resolved_by, 'system');
      assert.equal(await set('unreachable', 4), 'opened');
      assert.deepEqual(
        (await rows()).map((r) => r.status),
        ['resolved', 'open'],
      );
    },
  );

  await t.test('an ordinary spike issue is never closed by it', async () => {
    await database.fresh();
    await database.pool.query(
      `INSERT INTO issues (id, dedupe_key, kind, severity, subject, summary, opened_at)
       VALUES (gen_random_uuid(), 'sign_in_code_spike.1', 'sign_in_code_spike', 'account', '{}', 'x', now())`,
    );
    assert.equal(await set(null, 1), 'unchanged');
    assert.equal((await rows())[0].status, 'open');
  });
});
