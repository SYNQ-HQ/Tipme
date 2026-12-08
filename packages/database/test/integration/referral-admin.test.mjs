import assert from 'node:assert/strict';
import { test } from 'node:test';
import {
  OperationError,
  brmExportRows,
  clearFlag,
  endBrm,
  excludeReferral,
  getReferralSettings,
  makeBrm,
  myReferrals,
  opsBrmSummaries,
  opsOpenFlags,
  opsReferralRows,
  reassignReferral,
  setCustomCode,
  setReferralSettings,
  switchCodeOff,
} from '../../dist/index.js';
import { useDatabase } from './helpers.mjs';
import { DAY, NOW, referralWorld } from './referral-fixtures.mjs';

// Referral links, Task 4 (spec 2026-12-08 §8): staff actions, each audited once; the two serious
// actions' work; and the read models that never show a BRM an amount or a flag.

const REASON = 'Checked with the person on a call today';
const refuses = (code) => (error) =>
  error instanceof OperationError && error.code === code;

async function setup(t) {
  const database = await useDatabase(t);
  await database.fresh();
  const w = referralWorld(database);
  const staff = await w.user();
  return { database, db: database.db, w, staff };
}

const settings = { minTips: 3, minTotalMinor: 500000, windowDays: 60 };

test('settings: the defaults when the row is missing; a change is audited with what it was', async (t) => {
  const { db, w, staff } = await setup(t);
  assert.deepEqual(await getReferralSettings(db), {
    minTips: 2,
    minTotalMinor: 200000,
    windowDays: 90,
  });
  await w.query(`DELETE FROM referral_settings`);
  assert.deepEqual(await getReferralSettings(db), {
    minTips: 2,
    minTotalMinor: 200000,
    windowDays: 90,
  });

  assert.deepEqual(
    await setReferralSettings(db, { actorId: staff, settings, reason: REASON }),
    settings,
  );
  assert.deepEqual(await getReferralSettings(db), settings);
  // Setting it again (the row exists now) is an update, and each change is one audit row.
  await setReferralSettings(db, {
    actorId: staff,
    settings: { ...settings, minTips: 4 },
    reason: REASON,
  });
  const audit = await w.audit('referral.settings_changed');
  assert.equal(audit.length, 2);
  assert.equal(audit[1].staff_user_id, staff);
  assert.equal(audit[1].permission, 'referrals.manage');
  assert.match(audit[1].reason, /Was 3 tips, 500000 kobo, 60 days; now 4 tips/);
  const [row] = await w.rows(`SELECT updated_by FROM referral_settings`);
  assert.equal(row.updated_by, staff);
});

test('settings out of range, fractional or without a reason are refused and write nothing', async (t) => {
  const { db, w, staff } = await setup(t);
  const bad = [
    { ...settings, minTips: 0 },
    { ...settings, minTips: 51 },
    { ...settings, minTips: 1.5 },
    { ...settings, minTotalMinor: -1 },
    { ...settings, minTotalMinor: 100_000_001 },
    { ...settings, windowDays: 0 },
    { ...settings, windowDays: 366 },
    { ...settings, windowDays: '90' },
  ];
  for (const candidate of bad)
    await assert.rejects(
      setReferralSettings(db, {
        actorId: staff,
        settings: candidate,
        reason: REASON,
      }),
      refuses('INVALID_INPUT'),
      JSON.stringify(candidate),
    );
  await assert.rejects(
    setReferralSettings(db, { actorId: staff, settings, reason: 'short' }),
    refuses('INVALID_INPUT'),
  );
  assert.equal((await w.audit('referral.settings_changed')).length, 0);
  // The edges are allowed, including a zero money floor.
  for (const edge of [
    { minTips: 1, minTotalMinor: 0, windowDays: 1 },
    { minTips: 50, minTotalMinor: 100_000_000, windowDays: 365 },
  ])
    assert.deepEqual(
      await setReferralSettings(db, {
        actorId: staff,
        settings: edge,
        reason: REASON,
      }),
      edge,
    );
});

test('makeBrm: an exact verified email, one open period, a new period after one ends', async (t) => {
  const { db, w, staff } = await setup(t);
  const person = await w.user({ email: 'funke.brm@example.com' });
  await w.user({ email: 'unverified.brm@example.com', verified: false });
  const make = (email, startsOn = '2026-12-01') =>
    makeBrm(db, { actorId: staff, email, displayName: 'Funke A.', startsOn });

  await assert.rejects(
    make('nobody@example.com'),
    refuses('ACCOUNT_NOT_FOUND'),
  );
  await assert.rejects(make('funke.brm@example'), refuses('INVALID_INPUT'));
  await assert.rejects(
    make('funke.brm@example.co'),
    refuses('ACCOUNT_NOT_FOUND'),
  );
  await assert.rejects(
    make('unverified.brm@example.com'),
    refuses('ACCOUNT_NOT_FOUND'),
  );
  assert.equal(
    await w.query(`SELECT 1 FROM referral_brms`).then((r) => r.rowCount),
    0,
  );

  const made = await make('  Funke.BRM@Example.com ');
  assert.equal(made.userId, person);
  assert.match(made.code, /^[A-Z0-9]{7}$/);
  await assert.rejects(make('funke.brm@example.com'), refuses('ALREADY_BRM'));

  await endBrm(db, {
    actorId: staff,
    userId: person,
    endsOn: '2026-12-05',
    reason: REASON,
  });
  await make('funke.brm@example.com', '2026-12-10');
  const periods = await w.rows(
    `SELECT starts_on::text AS starts_on, ends_on::text AS ends_on, created_by FROM referral_brms
      WHERE user_id = $1 ORDER BY starts_on`,
    [person],
  );
  assert.deepEqual(periods, [
    { starts_on: '2026-12-01', ends_on: '2026-12-05', created_by: staff },
    { starts_on: '2026-12-10', ends_on: null, created_by: staff },
  ]);
  // One code, not a new one per period.
  assert.equal(
    (await w.rows(`SELECT 1 FROM referral_codes WHERE user_id = $1`, [person]))
      .length,
    1,
  );
  assert.equal((await w.audit('referral.brm_made')).length, 2);
});

test('makeBrm refuses a bad name or day', async (t) => {
  const { db, w, staff } = await setup(t);
  await w.user({ email: 'ok@example.com' });
  for (const [displayName, startsOn] of [
    ['', '2026-12-01'],
    ['x'.repeat(81), '2026-12-01'],
    ['Fine', '2026-13-01'],
    ['Fine', '2026-02-30'],
    ['Fine', 'tomorrow'],
  ])
    await assert.rejects(
      makeBrm(db, {
        actorId: staff,
        email: 'ok@example.com',
        displayName,
        startsOn,
      }),
      refuses('INVALID_INPUT'),
      `${displayName} ${startsOn}`,
    );
});

test('endBrm closes the open period, keeps the code live and the referrals, and audits once', async (t) => {
  const { db, w, staff } = await setup(t);
  const person = await w.user({ email: 'ends@example.com' });
  const brm = await makeBrm(db, {
    actorId: staff,
    email: 'ends@example.com',
    displayName: 'Ends A.',
    startsOn: '2026-12-01',
  });
  const referred = await w.user();
  const id = await w.referral(person, referred);

  await assert.rejects(
    endBrm(db, {
      actorId: staff,
      userId: person,
      endsOn: '2026-11-30',
      reason: REASON,
    }),
    refuses('INVALID_INPUT'),
  );
  await endBrm(db, {
    actorId: staff,
    userId: person,
    endsOn: '2026-12-31',
    reason: REASON,
  });
  await assert.rejects(
    endBrm(db, {
      actorId: staff,
      userId: person,
      endsOn: '2026-12-31',
      reason: REASON,
    }),
    refuses('BRM_NOT_FOUND'),
  );
  await assert.rejects(
    endBrm(db, {
      actorId: staff,
      userId: await w.user(),
      endsOn: '2026-12-31',
      reason: REASON,
    }),
    refuses('BRM_NOT_FOUND'),
  );
  const [code] = await w.rows(
    `SELECT code, switched_off_at FROM referral_codes WHERE user_id = $1`,
    [person],
  );
  assert.equal(code.code, brm.code);
  assert.equal(code.switched_off_at, null);
  assert.equal((await w.attribution(id)).excluded_at, null);
  assert.equal((await w.audit('referral.brm_ended')).length, 1);
});

test('setCustomCode: the old live code goes off, any clash (live, off, other case) is CODE_TAKEN', async (t) => {
  const { db, w, staff } = await setup(t);
  const person = await w.user();
  const rival = await w.user();
  const oldId = await w.code(person, 'OLDCODE');
  await w.code(rival, 'RIVAL-ONE');
  await w.code(rival, 'GONE-CODE', { off: true });

  for (const clash of [
    'RIVAL-ONE',
    'rival-one',
    'GONE-CODE',
    'gone-code',
    'oldcode',
  ])
    await assert.rejects(
      setCustomCode(db, { actorId: staff, userId: person, code: clash }),
      refuses('CODE_TAKEN'),
      clash,
    );
  for (const shape of ['abc', 'a'.repeat(21), 'has space', 'under_score', ''])
    await assert.rejects(
      setCustomCode(db, { actorId: staff, userId: person, code: shape }),
      refuses('INVALID_INPUT'),
      shape,
    );
  await assert.rejects(
    setCustomCode(db, {
      actorId: staff,
      userId: await w.user().then(() => 'not-an-id'),
      code: 'FREE-ONE',
    }),
    refuses('ACCOUNT_NOT_FOUND'),
  );
  assert.equal((await w.audit('referral.code_set')).length, 0);

  const set = await setCustomCode(db, {
    actorId: staff,
    userId: person,
    code: 'brand-x',
  });
  assert.equal(set.code, 'BRAND-X');
  const codes = await w.rows(
    `SELECT id, code, custom, switched_off_at FROM referral_codes WHERE user_id = $1 ORDER BY created_at`,
    [person],
  );
  assert.equal(codes.length, 2);
  assert.equal(codes[0].id, oldId);
  assert.notEqual(codes[0].switched_off_at, null);
  assert.equal(codes[1].custom, true);
  assert.equal(codes[1].switched_off_at, null);
  assert.equal((await w.audit('referral.code_set')).length, 1);
  // The old code is never reused, even by someone else.
  await assert.rejects(
    setCustomCode(db, { actorId: staff, userId: rival, code: 'OLDCODE' }),
    refuses('CODE_TAKEN'),
  );
});

test('setCustomCode for an account whose codes are all off creates the custom code live', async (t) => {
  const { db, w, staff } = await setup(t);
  const person = await w.user();
  await w.code(person, 'SWITCHD', { off: true });
  await setCustomCode(db, { actorId: staff, userId: person, code: 'Back-On' });
  const live = await w.rows(
    `SELECT code FROM referral_codes WHERE user_id = $1 AND switched_off_at IS NULL`,
    [person],
  );
  assert.deepEqual(live, [{ code: 'BACK-ON' }]);
});

test('switchCodeOff: one audit row, referrals stay, and a second switch is a no-op with none', async (t) => {
  const { db, w, staff } = await setup(t);
  const person = await w.user();
  const codeId = await w.code(person, 'TURNOFF');
  const id = await w.referral(person, await w.user(), { codeId });

  await assert.rejects(
    switchCodeOff(db, { actorId: staff, codeId, reason: 'no' }),
    refuses('INVALID_INPUT'),
  );
  assert.deepEqual(
    await switchCodeOff(db, { actorId: staff, codeId, reason: REASON }),
    {
      changed: true,
    },
  );
  assert.deepEqual(
    await switchCodeOff(db, { actorId: staff, codeId, reason: REASON }),
    {
      changed: false,
    },
  );
  await assert.rejects(
    switchCodeOff(db, {
      actorId: staff,
      codeId: crypto.randomUUID(),
      reason: REASON,
    }),
    refuses('REFERRAL_NOT_FOUND'),
  );
  await assert.rejects(
    switchCodeOff(db, { actorId: staff, codeId: 'nope', reason: REASON }),
    refuses('REFERRAL_NOT_FOUND'),
  );
  const [row] = await w.rows(
    `SELECT switched_off_at FROM referral_codes WHERE id = $1`,
    [codeId],
  );
  assert.notEqual(row.switched_off_at, null);
  assert.equal((await w.audit('referral.code_off')).length, 1);
  assert.equal((await w.attribution(id)).code_id, codeId);
});

test('clearFlag resolves it as cleared, once, with one audit row', async (t) => {
  const { db, w, staff } = await setup(t);
  const id = await w.referral(await w.user(), await w.user());
  const flagId = crypto.randomUUID();
  await w.query(
    `INSERT INTO referral_flags (id, attribution_id, kind) VALUES ($1, $2, 'burst')`,
    [flagId, id],
  );
  assert.deepEqual(
    await clearFlag(db, { actorId: staff, flagId, reason: REASON }),
    { changed: true },
  );
  assert.deepEqual(
    await clearFlag(db, { actorId: staff, flagId, reason: REASON }),
    { changed: false },
  );
  await assert.rejects(
    clearFlag(db, {
      actorId: staff,
      flagId: crypto.randomUUID(),
      reason: REASON,
    }),
    refuses('REFERRAL_NOT_FOUND'),
  );
  const [flag] = await w.flags(id);
  assert.equal(flag.resolution, 'cleared');
  assert.notEqual(flag.resolved_at, null);
  const [by] = await w.rows(
    `SELECT resolved_by FROM referral_flags WHERE id = $1`,
    [flagId],
  );
  assert.equal(by.resolved_by, staff);
  assert.equal((await w.audit('referral.flag_cleared')).length, 1);
});

test('excludeReferral sets the exclusion, resolves open flags as excluded, audits once', async (t) => {
  const { db, w, staff } = await setup(t);
  const id = await w.referral(await w.user(), await w.user());
  for (const kind of ['burst', 'same_bank'])
    await w.query(
      `INSERT INTO referral_flags (id, attribution_id, kind) VALUES ($1, $2, $3)`,
      [crypto.randomUUID(), id, kind],
    );
  const [clearedFlag] = await w.rows(
    `SELECT id FROM referral_flags WHERE kind = 'burst'`,
  );
  await clearFlag(db, {
    actorId: staff,
    flagId: clearedFlag.id,
    reason: REASON,
  });

  await db.transaction((tx) =>
    excludeReferral(tx, {
      attributionId: id,
      reason: REASON,
      actorId: staff,
      now: NOW,
    }),
  );
  const row = await w.attribution(id);
  assert.equal(row.excluded_at.toISOString(), NOW.toISOString());
  assert.equal(row.excluded_reason, REASON);
  const flags = await w.flags(id);
  assert.deepEqual(
    flags.map((f) => [f.kind, f.resolution]),
    [
      ['burst', 'cleared'],
      ['same_bank', 'excluded'],
    ],
  );
  assert.equal((await w.audit('referral.excluded')).length, 1);
  await assert.rejects(
    db.transaction((tx) =>
      excludeReferral(tx, {
        attributionId: id,
        reason: REASON,
        actorId: staff,
        now: NOW,
      }),
    ),
    refuses('INVALID_INPUT'),
  );
  await assert.rejects(
    db.transaction((tx) =>
      excludeReferral(tx, {
        attributionId: 'x',
        reason: REASON,
        actorId: staff,
        now: NOW,
      }),
    ),
    refuses('REFERRAL_NOT_FOUND'),
  );
  assert.equal((await w.audit('referral.excluded')).length, 1);
});

test('reassignReferral moves the code and the referrer, keeps the basis and the stages, audits once', async (t) => {
  const { db, w, staff } = await setup(t);
  const from = await w.user();
  const to = await w.user();
  const referred = await w.user();
  const id = await w.referral(from, referred, { basis: 'device' });
  await w.query(
    `UPDATE referral_attributions SET qualified_at = $2 WHERE id = $1`,
    [id, NOW],
  );
  const toCodeId = await w.code(to, 'MOVEHERE');
  await w.code(await w.user(), 'ELSEWHER', { off: true });
  const reassign = (toCode, who = staff) =>
    db.transaction((tx) =>
      reassignReferral(tx, {
        attributionId: id,
        toCode,
        reason: REASON,
        actorId: who,
        now: NOW,
      }),
    );

  await assert.rejects(reassign('NOSUCH22'), refuses('REFERRAL_NOT_FOUND'));
  await assert.rejects(reassign('ELSEWHER'), refuses('REFERRAL_NOT_FOUND'));
  await assert.rejects(reassign('xx'), refuses('REFERRAL_NOT_FOUND'));
  assert.equal((await w.attribution(id)).referrer_user_id, from);

  const moved = await reassign('movehere');
  assert.deepEqual(moved, {
    attributionId: id,
    fromReferrerId: from,
    toReferrerId: to,
  });
  const row = await w.attribution(id);
  assert.equal(row.referrer_user_id, to);
  assert.equal(row.code_id, toCodeId);
  assert.equal(row.basis, 'device');
  assert.equal(row.qualified_at.toISOString(), NOW.toISOString());
  const [audit] = await w.audit('referral.reassigned');
  assert.match(
    audit.reason,
    new RegExp(`from referrer ${from} to referrer ${to}`),
  );
  // The same referrer again, and crediting an account for its own sign-up, are refused.
  await assert.rejects(reassign('MOVEHERE'), refuses('INVALID_INPUT'));
  const selfCode = await w.code(referred, 'SELFCODE');
  assert.ok(selfCode);
  await assert.rejects(reassign('SELFCODE'), refuses('INVALID_INPUT'));
  assert.equal((await w.audit('referral.reassigned')).length, 1);
});

test('myReferrals: counts without names for most; excluded ones vanish; a BRM sees handles, never amounts or flags', async (t) => {
  const { db, w, staff } = await setup(t);
  const referrer = await w.user({ email: 'dash@example.com' });
  const plain = await myReferrals(db, referrer, NOW);
  assert.match(plain.code, /^[A-Z0-9]{7}$/);
  assert.equal(plain.link, `https://usetipme.xyz/r/${plain.code}`);
  assert.equal(plain.codeActive, true);
  assert.deepEqual(plain.counts, { signedUp: 0, pageLive: 0, qualified: 0 });
  assert.equal('people' in plain, false);
  // The same code the second time.
  assert.equal(
    (await myReferrals(db, referrer, NOW, 'https://staging.example')).link,
    `https://staging.example/r/${plain.code}`,
  );

  const a = await w.user();
  const aPage = await w.profile(a, { handle: 'ada_pat' });
  const b = await w.user();
  const biz = await w.user();
  await w.business(biz, { name: 'Chilli House' });
  const gone = await w.user();
  const idA = await w.referral(referrer, a, {
    createdAt: new Date(NOW.getTime() - 5 * DAY),
  });
  const idB = await w.referral(referrer, b, {
    createdAt: new Date(NOW.getTime() - 4 * DAY),
  });
  const idBiz = await w.referral(referrer, biz, {
    createdAt: new Date(NOW.getTime() - 3 * DAY),
  });
  const idGone = await w.referral(referrer, gone, {
    createdAt: new Date(NOW.getTime() - 2 * DAY),
  });
  await w.query(
    `UPDATE referral_attributions SET page_live_at = $2, qualified_at = $3 WHERE id = $1`,
    [idA, new Date(NOW.getTime() - 4 * DAY), new Date(NOW.getTime() - 3 * DAY)],
  );
  await w.query(
    `UPDATE referral_attributions SET page_live_at = $2 WHERE id = $1`,
    [idBiz, NOW],
  );
  await w.query(
    `UPDATE referral_attributions SET excluded_at = $2 WHERE id = $1`,
    [idGone, NOW],
  );
  await w.query(
    `INSERT INTO referral_flags (id, attribution_id, kind) VALUES ($1, $2, 'same_bank')`,
    [crypto.randomUUID(), idA],
  );
  await w.tip({ profileId: aPage }, NOW, { gross: 123456 });

  const counted = await myReferrals(db, referrer, NOW);
  assert.deepEqual(counted.counts, { signedUp: 3, pageLive: 2, qualified: 1 });
  assert.equal('people' in counted, false, 'not a BRM yet');

  await makeBrm(db, {
    actorId: staff,
    email: 'dash@example.com',
    displayName: 'Dash',
    startsOn: '2026-12-01',
  });
  const brm = await myReferrals(db, referrer, NOW);
  assert.deepEqual(
    brm.people.map((p) => [p.name, p.kind, p.stage]),
    [
      ['Chilli House', 'business', 'page_live'],
      [null, 'person', 'signed_up'],
      ['ada_pat', 'person', 'qualified'],
    ],
  );
  assert.equal(
    brm.people[2].qualifiedAt,
    new Date(NOW.getTime() - 3 * DAY).toISOString(),
  );
  const text = JSON.stringify(brm);
  assert.doesNotMatch(
    text,
    /123456|gross|flag|same_bank|dash@example|excluded/i,
  );
  assert.equal(idB.length > 0, true);

  // After the period ends the people list goes; counts stay.
  await endBrm(db, {
    actorId: staff,
    userId: referrer,
    endsOn: '2026-12-05',
    reason: REASON,
  });
  const ended = await myReferrals(db, referrer, NOW);
  assert.equal('people' in ended, false);
  assert.equal(ended.counts.signedUp, 3);
});

test('myReferrals for an account whose code staff switched off shows it as inactive, and makes no new one', async (t) => {
  const { db, w } = await setup(t);
  const person = await w.user();
  await w.code(person, 'WASLIVE');
  await w.query(
    `UPDATE referral_codes SET switched_off_at = now() WHERE user_id = $1`,
    [person],
  );
  const shown = await myReferrals(db, person, NOW);
  assert.equal(shown.code, 'WASLIVE');
  assert.equal(shown.codeActive, false);
  assert.equal(
    (await w.rows(`SELECT 1 FROM referral_codes WHERE user_id = $1`, [person]))
      .length,
    1,
  );
});

test('opsBrmSummaries: one row per BRM account, stage events counted inside the range', async (t) => {
  const { db, w, staff } = await setup(t);
  const person = await w.user({ email: 'sum@example.com' });
  await makeBrm(db, {
    actorId: staff,
    email: 'sum@example.com',
    displayName: 'Sum',
    startsOn: '2026-11-01',
  });
  await endBrm(db, {
    actorId: staff,
    userId: person,
    endsOn: '2026-11-30',
    reason: REASON,
  });
  await makeBrm(db, {
    actorId: staff,
    email: 'sum@example.com',
    displayName: 'Sum B.',
    startsOn: '2026-12-01',
  });
  const at = (day) =>
    new Date(`2026-12-${String(day).padStart(2, '0')}T12:00:00Z`);
  const inRange = await w.referral(person, await w.user(), {
    createdAt: at(3),
  });
  await w.query(
    `UPDATE referral_attributions SET page_live_at = $2, qualified_at = $3 WHERE id = $1`,
    [inRange, at(4), at(9)],
  );
  await w.referral(person, await w.user(), {
    createdAt: new Date('2026-11-20T12:00:00Z'),
  });
  const excluded = await w.referral(person, await w.user(), {
    createdAt: at(5),
  });
  await w.query(
    `UPDATE referral_attributions SET excluded_at = now() WHERE id = $1`,
    [excluded],
  );
  const other = await w.user({ email: 'old@example.com' });
  await makeBrm(db, {
    actorId: staff,
    email: 'old@example.com',
    displayName: 'Old',
    startsOn: '2026-01-01',
  });
  await endBrm(db, {
    actorId: staff,
    userId: other,
    endsOn: '2026-02-01',
    reason: REASON,
  });

  const december = await opsBrmSummaries(db, {
    from: new Date('2026-12-01T00:00:00Z'),
    to: new Date('2027-01-01T00:00:00Z'),
  });
  assert.equal(december.length, 1);
  assert.deepEqual(
    { ...december[0], code: undefined, codeId: undefined },
    {
      accountId: person,
      displayName: 'Sum B.',
      code: undefined,
      codeId: undefined,
      codeActive: true,
      startsOn: '2026-12-01',
      endsOn: null,
      counts: { signedUp: 1, pageLive: 1, qualified: 1 },
    },
  );
  assert.match(december[0].code, /^[A-Z0-9]{7}$/);
  // The code's id, so staff can switch that code off from the BRM's row (Ops → Referrals).
  const {
    rows: [shownCode],
  } = await w.query(
    'SELECT id FROM referral_codes WHERE code = $1 AND user_id = $2',
    [december[0].code, person],
  );
  assert.equal(december[0].codeId, shownCode.id);
  const until = await opsBrmSummaries(db, {
    from: new Date('2026-12-01T00:00:00Z'),
    to: new Date('2026-12-05T00:00:00Z'),
  });
  assert.deepEqual(until[0].counts, { signedUp: 1, pageLive: 1, qualified: 0 });
  const year = await opsBrmSummaries(db, {
    from: new Date('2026-01-01T00:00:00Z'),
    to: new Date('2027-01-01T00:00:00Z'),
  });
  assert.deepEqual(
    year.map((r) => r.displayName),
    ['Sum B.', 'Old'],
  );
});

test('opsReferralRows and opsOpenFlags: every referral with its flags, excluded marked; the queue is open flags only', async (t) => {
  const { db, w, staff } = await setup(t);
  const referrer = await w.user();
  const flagged = await w.referral(referrer, await w.user(), {
    basis: 'typed',
    createdAt: new Date(NOW.getTime() - 3 * DAY),
  });
  const quiet = await w.referral(referrer, await w.user(), {
    createdAt: new Date(NOW.getTime() - 2 * DAY),
  });
  const gone = await w.referral(referrer, await w.user(), {
    createdAt: new Date(NOW.getTime() - 1 * DAY),
  });
  const settled = await w.referral(referrer, await w.user(), {
    createdAt: NOW,
  });
  const flag = (id, kind, at) =>
    w.query(
      `INSERT INTO referral_flags (id, attribution_id, kind, created_at) VALUES ($1, $2, $3, $4)`,
      [crypto.randomUUID(), id, kind, at],
    );
  await flag(flagged, 'same_device', new Date(NOW.getTime() - 3 * DAY));
  await flag(flagged, 'burst', new Date(NOW.getTime() - 2 * DAY));
  await flag(settled, 'same_bank', new Date(NOW.getTime() - 5 * DAY));
  await flag(gone, 'mark_reused', NOW);
  const [done] = await w.rows(
    `SELECT id FROM referral_flags WHERE attribution_id = $1`,
    [settled],
  );
  await clearFlag(db, { actorId: staff, flagId: done.id, reason: REASON });
  await db.transaction((tx) =>
    excludeReferral(tx, {
      attributionId: gone,
      reason: REASON,
      actorId: staff,
      now: NOW,
    }),
  );

  const rows = await opsReferralRows(db, { referrerUserId: referrer });
  assert.deepEqual(
    rows.map((r) => r.id),
    [settled, gone, quiet, flagged],
  );
  assert.deepEqual(
    rows.map((r) => r.excluded),
    [false, true, false, false],
  );
  const first = rows.find((r) => r.id === flagged);
  assert.equal(first.basis, 'typed');
  assert.equal(first.stage, 'signed_up');
  assert.equal(first.referrerId, referrer);
  assert.match(first.referrerCode, /^[A-Z0-9]+$/);
  assert.deepEqual(
    first.flags.map((f) => [f.kind, f.clearedAt]),
    [
      ['same_device', null],
      ['burst', null],
    ],
  );
  const cleared = rows.find((r) => r.id === settled).flags[0];
  assert.equal(cleared.kind, 'same_bank');
  assert.notEqual(cleared.clearedAt, null);
  assert.deepEqual(
    await opsReferralRows(db, { referrerUserId: crypto.randomUUID() }),
    [],
  );
  assert.deepEqual(await opsReferralRows(db, { referrerUserId: 'bad' }), []);

  const queue = await opsOpenFlags(db, { limit: 10 });
  assert.deepEqual(
    queue.map((r) => r.id),
    [flagged],
  );
  assert.equal(queue[0].flags.length, 2);
  assert.deepEqual(
    await opsOpenFlags(db, { limit: 0 }).then((r) => r.length),
    1,
  );
});

test('brmExportRows: a BRM referrals oldest first, no email, no amount, no flag, no excluded', async (t) => {
  const { db, w } = await setup(t);
  const brm = await w.user({ email: 'hr@example.com' });
  const a = await w.user({ email: 'a-referred@example.com' });
  await w.profile(a, { handle: 'first_one' });
  const b = await w.user({ email: 'b-referred@example.com' });
  const excluded = await w.user();
  const idA = await w.referral(brm, a, {
    createdAt: new Date(NOW.getTime() - 2 * DAY),
  });
  await w.referral(brm, b, { createdAt: new Date(NOW.getTime() - 1 * DAY) });
  const idX = await w.referral(brm, excluded, { createdAt: NOW });
  await w.query(
    `UPDATE referral_attributions SET excluded_at = now() WHERE id = $1`,
    [idX],
  );
  await w.query(
    `UPDATE referral_attributions SET page_live_at = $2 WHERE id = $1`,
    [idA, NOW],
  );
  await w.query(
    `INSERT INTO referral_flags (id, attribution_id, kind) VALUES ($1, $2, 'burst')`,
    [crypto.randomUUID(), idA],
  );
  const rows = await brmExportRows(db, { userId: brm });
  assert.deepEqual(
    rows.map((r) => [r.name, r.kind, r.stage]),
    [
      ['first_one', 'person', 'page_live'],
      [null, 'person', 'signed_up'],
    ],
  );
  assert.deepEqual(Object.keys(rows[0]).sort(), [
    'kind',
    'name',
    'pageLiveAt',
    'qualifiedAt',
    'signedUpAt',
    'stage',
  ]);
  assert.doesNotMatch(JSON.stringify(rows), /example\.com|burst/);
});

test('opsBrmSummaries: a BRM who renewed after a gap still shows in a past month their earlier period covers', async (t) => {
  const { db, w, staff } = await setup(t);
  const person = await w.user({ email: 'gap@example.com' });
  const brm = (startsOn) =>
    makeBrm(db, {
      actorId: staff,
      email: 'gap@example.com',
      displayName: 'Gap',
      startsOn,
    });
  await brm('2026-01-01');
  await endBrm(db, {
    actorId: staff,
    userId: person,
    endsOn: '2026-03-31',
    reason: REASON,
  });
  await brm('2026-06-01');
  await w.referral(person, await w.user(), {
    createdAt: new Date('2026-02-10T12:00:00Z'),
  });
  const february = await opsBrmSummaries(db, {
    from: new Date('2026-02-01T00:00:00Z'),
    to: new Date('2026-03-01T00:00:00Z'),
  });
  assert.equal(february.length, 1);
  assert.equal(february[0].accountId, person);
  // The period that overlaps the range is the one shown, not the latest one.
  assert.equal(february[0].startsOn, '2026-01-01');
  assert.equal(february[0].endsOn, '2026-03-31');
  assert.deepEqual(february[0].counts, {
    signedUp: 1,
    pageLive: 0,
    qualified: 0,
  });
  // A month in the gap, when they were nobody's BRM, has no row.
  const gap = await opsBrmSummaries(db, {
    from: new Date('2026-04-15T00:00:00Z'),
    to: new Date('2026-05-15T00:00:00Z'),
  });
  assert.equal(gap.length, 0);
});
