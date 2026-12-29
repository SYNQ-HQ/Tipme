import assert from 'node:assert/strict';
import { test } from 'node:test';
import {
  cancelEmailRecoveries,
  completeDueRecoveries,
  confirmRecoveredEmail,
  confirmRecoveryEmail,
  createApiKey,
  createOAuthApp,
  createSession,
  createWebhookEndpoint,
  deleteAccount,
  findAppByClientId,
  findOwnerApp,
  grantOwner,
  mailSealing,
  needsRecoveryEmail,
  pendingEmailRecoveries,
  proposeRecoveredEmail,
  listUserGrants,
  removeRecoveryEmail,
  requestEmailSignInCode,
  requestRecoveryChangeCode,
  requestRecoveryEmailCode,
  resolveSession,
  restoreApp,
  updateWebhookEndpoint,
  startEmailRecovery,
  startGrant,
  startStaffRecovery,
  suspendApp,
  verifyEmailSignInCode,
} from '../../dist/index.js';
import { queuedMail } from '../../dist/test-support.js';
import { useDatabase } from './helpers.mjs';
import { appInput } from './oauth-helpers.mjs';

const sealing = mailSealing(Buffer.alloc(32, 7));
const secret = 'test-auth-code-secret-at-least-32-chars!';
const STAFF = '00000000-0000-7000-8000-000000007b11';

const NOTHING = {
  keys: 0,
  webhooks: 0,
  connections: 0,
  appSecrets: 0,
  appWebhooks: 0,
};

async function fresh(t) {
  const database = await useDatabase(t);
  await database.fresh();
  const { db } = database;
  const rows = (sql, params) =>
    database.pool.query(sql, params).then((r) => r.rows);
  const mails = () => queuedMail(db, sealing, { limit: 100 });
  const codeTo = async (to, type) =>
    (await mails()).find((m) => m.to === to && m.type === type).data.code;
  const account = async (email) => {
    await requestEmailSignInCode(db, sealing, { email, secret });
    const code = await codeTo(email, 'sign_in_code');
    const { userId } = await verifyEmailSignInCode(db, sealing, {
      email,
      code,
      secret,
      deviceHash: null,
      webOrigin: 'https://usetipme.xyz',
    });
    return userId;
  };
  const addRecovery = async (userId, recoveryEmail) => {
    await requestRecoveryEmailCode(db, sealing, {
      userId,
      recoveryEmail,
      secret,
    });
    await requestRecoveryChangeCode(db, sealing, { userId, secret });
    const [{ email }] = await rows('SELECT email FROM users WHERE id = $1', [
      userId,
    ]);
    return confirmRecoveryEmail(db, sealing, {
      userId,
      recoveryEmail,
      code: await codeTo(recoveryEmail, 'recovery_email_code'),
      signInCode: await codeTo(email, 'recovery_change_code'),
      secret,
    });
  };
  /** Runs self-service recovery up to the 24-hour hold. */
  const recover = async (signInEmail, recoveryEmail, newEmail, now) => {
    await startEmailRecovery(db, sealing, { signInEmail, secret });
    const proposed = await proposeRecoveredEmail(db, sealing, {
      signInEmail,
      recoveryCode: await codeTo(recoveryEmail, 'recovery_code'),
      newEmail,
      secret,
    });
    assert.equal(proposed, 'code_sent');
    return confirmRecoveredEmail(db, sealing, {
      signInEmail,
      newEmail,
      code: await codeTo(newEmail, 'recovery_new_email_code'),
      secret,
      ...(now ? { now } : {}),
    });
  };
  return { ...database, rows, mails, codeTo, account, addRecovery, recover };
}

test('a recovery email must differ from the sign-in email', async (t) => {
  const { db, account } = await fresh(t);
  const userId = await account('me@example.com');
  assert.deepEqual(
    await requestRecoveryEmailCode(db, sealing, {
      userId,
      recoveryEmail: 'ME@example.com',
      secret,
    }),
    { status: 'same_as_sign_in' },
  );
});

test('a recovery email that is another account’s sign-in email is refused', async (t) => {
  const { account, addRecovery } = await fresh(t);
  await account('other@example.com');
  const userId = await account('me@example.com');
  assert.equal(await addRecovery(userId, 'other@example.com'), 'taken');
});

test('someone else’s recovery email can’t be claimed, and adding one is proven by a code', async (t) => {
  const { db, account, addRecovery, rows } = await fresh(t);
  const first = await account('one@example.com');
  assert.equal(await addRecovery(first, 'safe@example.com'), 'confirmed');
  const [row] = await rows(
    'SELECT recovery_email, recovery_email_verified_at IS NOT NULL AS ok FROM users WHERE id = $1',
    [first],
  );
  assert.deepEqual(row, { recovery_email: 'safe@example.com', ok: true });
  const second = await account('two@example.com');
  assert.equal(await addRecovery(second, 'safe@example.com'), 'taken');
  assert.equal(
    await confirmRecoveryEmail(db, sealing, {
      userId: second,
      recoveryEmail: 'new@example.com',
      code: '000000',
      signInCode: '000000',
      secret,
    }),
    'invalid',
  );
});

test('changing or removing a confirmed recovery email needs a code to the sign-in email', async (t) => {
  const { db, account, addRecovery, codeTo, rows } = await fresh(t);
  const userId = await account('me@example.com');
  await addRecovery(userId, 'safe@example.com');
  await requestRecoveryEmailCode(db, sealing, {
    userId,
    recoveryEmail: 'new@example.com',
    secret,
  });
  assert.equal(
    await confirmRecoveryEmail(db, sealing, {
      userId,
      recoveryEmail: 'new@example.com',
      code: await codeTo('new@example.com', 'recovery_email_code'),
      secret,
    }),
    'needs_sign_in_code',
  );
  assert.equal(
    await removeRecoveryEmail(db, { userId, signInCode: '000000', secret }),
    'invalid',
  );
  await requestRecoveryChangeCode(db, sealing, { userId, secret });
  const signInCode = await codeTo('me@example.com', 'recovery_change_code');
  assert.equal(
    await confirmRecoveryEmail(db, sealing, {
      userId,
      recoveryEmail: 'new@example.com',
      code: await codeTo('new@example.com', 'recovery_email_code'),
      secret,
      signInCode,
    }),
    'confirmed',
  );
  await requestRecoveryChangeCode(db, sealing, { userId, secret });
  const [mail] = (await queuedMail(db, sealing, { limit: 100 })).filter(
    (m) => m.to === 'me@example.com' && m.type === 'recovery_change_code',
  );
  assert.equal(
    await removeRecoveryEmail(db, {
      userId,
      signInCode: mail.data.code,
      secret,
    }),
    'removed',
  );
  const [row] = await rows('SELECT recovery_email FROM users WHERE id = $1', [
    userId,
  ]);
  assert.equal(row.recovery_email, null);
});

test('recovery answers identically for unknown addresses and accounts with no recovery email', async (t) => {
  const { db, account, mails } = await fresh(t);
  await account('no-recovery@example.com');
  const before = (await mails()).length;
  assert.equal(
    await startEmailRecovery(db, sealing, {
      signInEmail: 'nobody@example.com',
      secret,
    }),
    'sent',
  );
  assert.equal(
    await startEmailRecovery(db, sealing, {
      signInEmail: 'no-recovery@example.com',
      secret,
    }),
    'sent',
  );
  assert.equal((await mails()).length, before, 'no email at all');
});

test('a recovery waits 24 hours, tells the old address, and any session can cancel it', async (t) => {
  const { db, account, addRecovery, recover, mails } = await fresh(t);
  const userId = await account('me@example.com');
  await addRecovery(userId, 'safe@example.com');
  const result = await recover(
    'me@example.com',
    'safe@example.com',
    'new@example.com',
  );
  assert.equal(result.status, 'pending');
  assert.ok(result.effectiveAt.getTime() > Date.now() + 23 * 3_600_000);
  const notice = (await mails()).find(
    (m) => m.type === 'recovery_started_notice',
  );
  assert.equal(notice.to, 'me@example.com');
  assert.deepEqual(
    (await pendingEmailRecoveries(db, userId)).map((r) => r.newEmailHint),
    ['n•••@example.com'],
  );
  assert.equal(
    await completeDueRecoveries(db, sealing, new Date()),
    0,
    'not yet',
  );
  assert.equal(await cancelEmailRecoveries(db, userId), 1);
  assert.equal(
    await completeDueRecoveries(
      db,
      sealing,
      new Date(Date.now() + 25 * 3_600_000),
    ),
    0,
    'cancelled',
  );
  assert.deepEqual(await pendingEmailRecoveries(db, userId), []);
});

test('completion moves the sign-in email, notifies both addresses and ends sessions', async (t) => {
  const { db, account, addRecovery, recover, mails, rows } = await fresh(t);
  const userId = await account('me@example.com');
  await addRecovery(userId, 'safe@example.com');
  const live = await createSession(db, { userId, deviceLabel: 'Old phone' });
  await recover('me@example.com', 'safe@example.com', 'new@example.com');
  const later = new Date(Date.now() + 25 * 3_600_000);
  assert.equal(await completeDueRecoveries(db, sealing, later), 1);
  const [row] = await rows('SELECT email FROM users WHERE id = $1', [userId]);
  assert.equal(row.email, 'new@example.com');
  assert.equal(await resolveSession(db, live.token, new Date()), null);
  const notices = (await mails())
    .filter((m) => m.type === 'recovery_completed_notice')
    .map((m) => m.to)
    .sort();
  assert.deepEqual(notices, ['me@example.com', 'new@example.com']);
  assert.deepEqual(
    await rows(
      `SELECT 1 FROM audit_events WHERE action = 'account.recovery_developer_off'`,
    ),
    [],
    'nothing to switch off, nothing said',
  );
  assert.equal(await completeDueRecoveries(db, sealing, later), 0, 'only once');
});

/** An account's keys and webhooks, live and test, and a live key that had already ended. */
async function developer(database, userId) {
  const { db, pool } = database;
  const key = (mode, kind = 'secret') =>
    createApiKey(db, {
      userId,
      name: `${mode} ${kind}`,
      mode,
      kind,
      scopes: ['pages:read'],
      ...(kind === 'publishable' ? { origins: ['https://shop.example'] } : {}),
    }).then((made) => made.id);
  const hook = (mode, host) =>
    createWebhookEndpoint(db, sealing, {
      userId,
      mode,
      url: `https://${host}/tips`,
      events: ['*'],
    }).then((made) => made.endpoint.id);
  const ends = async (id, when) => {
    await pool.query(
      'UPDATE api_keys SET expires_at = $2 WHERE public_id = $1',
      [id, new Date(when)],
    );
    return id;
  };
  const made = {
    // One rolled out and long past its overlap, one still in it when the recovery finishes.
    past: await ends(await key('live'), Date.now() - 3_600_000),
    rolledOut: await ends(await key('live'), Date.now() + 40 * 3_600_000),
    live: await key('live'),
    page: await key('live', 'publishable'),
    test: await key('test'),
    liveHook: await hook('live', 'live.example.com'),
    testHook: await hook('test', 'test.example.com'),
  };
  return made;
}

test('completion switches off live keys and webhooks, and tells the new address only', async (t) => {
  const database = await fresh(t);
  const { db, account, addRecovery, recover, mails, rows } = database;
  const userId = await account('me@example.com');
  const other = await account('other@example.com');
  await addRecovery(userId, 'safe@example.com');
  const mine = await developer(database, userId);
  const theirs = await developer(database, other);
  await rows(
    `INSERT INTO webhook_deliveries (id, public_id, endpoint_id, mode, event_id, event_type, body, window_started_at, next_attempt_at)
     SELECT gen_random_uuid(), 'del_waiting', id, mode, 'evt_1', 'tip.succeeded', '{}', now(), now()
     FROM webhook_endpoints WHERE public_id = $1`,
    [mine.liveHook],
  );
  await recover('me@example.com', 'safe@example.com', 'new@example.com');
  const keysOff = () =>
    rows(
      `SELECT public_id, revoked_reason, revoked_by FROM api_keys
       WHERE revoked_at IS NOT NULL ORDER BY public_id`,
    );
  assert.deepEqual(await keysOff(), [], 'nothing before it finishes');

  const later = new Date(Date.now() + 25 * 3_600_000);
  assert.equal(await completeDueRecoveries(db, sealing, later), 1);
  assert.deepEqual(
    await keysOff(),
    [mine.live, mine.page, mine.rolledOut].sort().map((public_id) => ({
      public_id,
      revoked_reason: 'recovered',
      revoked_by: null,
    })),
  );
  const hooks = Object.fromEntries(
    (
      await rows(
        'SELECT public_id, enabled, disabled_reason, disabled_at FROM webhook_endpoints',
      )
    ).map((h) => [h.public_id, h]),
  );
  assert.equal(hooks[mine.liveHook].enabled, false);
  assert.equal(hooks[mine.liveHook].disabled_reason, 'recovered');
  assert.equal(+hooks[mine.liveHook].disabled_at, +later);
  for (const id of [mine.testHook, theirs.liveHook, theirs.testHook])
    assert.equal(hooks[id].enabled, true);
  const [waiting] = await rows(
    `SELECT status, last_error FROM webhook_deliveries WHERE public_id = 'del_waiting'`,
  );
  assert.deepEqual(waiting, {
    status: 'failed',
    last_error: 'endpoint_disabled',
  });

  const told = Object.fromEntries(
    (await mails())
      .filter((m) => m.type === 'recovery_completed_notice')
      .map((m) => [m.to, m.data]),
  );
  assert.deepEqual(told, {
    'new@example.com': {
      newEmailHint: 'n•••@example.com',
      switchedOff: { ...NOTHING, keys: 3, webhooks: 1 },
    },
    'me@example.com': { newEmailHint: 'n•••@example.com' },
  });
  const [audit] = await rows(
    `SELECT staff_user_id, subject_id, reason FROM audit_events
     WHERE action = 'account.recovery_developer_off'`,
  );
  assert.equal(audit.staff_user_id, null);
  assert.equal(audit.subject_id, userId);
  assert.match(audit.reason, /"keys":3,"webhooks":1,"connections":0/);

  // The owner turns it on again once they have checked it, and the mark goes.
  const back = await updateWebhookEndpoint(db, userId, mine.liveHook, {
    enabled: true,
  });
  assert.equal(back.disabledReason, null);
});

test('completion disconnects live apps, and stops the secrets of the ones they built', async (t) => {
  const { db, account, addRecovery, recover, mails, rows } = await fresh(t);
  const userId = await account('me@example.com');
  const staff = await account('staff@example.com');
  await addRecovery(userId, 'safe@example.com');
  const build = async (email, extra) => {
    const owner = await account(email);
    const { app } = await createOAuthApp(db, sealing, {
      ownerUserId: owner,
      input: appInput(extra),
    });
    return { owner, clientId: app.clientId };
  };
  const connect = async (who, clientId, mode = 'live') =>
    startGrant(db, {
      app: await findAppByClientId(db, clientId),
      userId: who,
      mode,
      scopes: ['pages:read'],
    });
  const shop = await build('shop@example.com');
  const cut = await build('cut@example.com');
  const mine = (
    await createOAuthApp(db, sealing, {
      ownerUserId: userId,
      input: appInput({
        webhookUrlLive: 'https://live.example.com/app',
        webhookUrlTest: 'https://test.example.com/app',
      }),
    })
  ).app.clientId;
  await connect(userId, shop.clientId);
  await connect(userId, shop.clientId, 'test');
  await connect(userId, cut.clientId);
  // Someone else's connections, to the shop's app and to theirs, are not theirs to lose.
  await connect(cut.owner, shop.clientId);
  await connect(cut.owner, mine);
  await suspendApp(db, {
    clientId: cut.clientId,
    staffUserId: staff,
    reason: 'Asked people for their passwords',
  });

  await recover('me@example.com', 'safe@example.com', 'new@example.com');
  const later = new Date(Date.now() + 25 * 3_600_000);
  assert.equal(await completeDueRecoveries(db, sealing, later), 1);

  assert.deepEqual(
    (await listUserGrants(db, userId)).map((g) => g.mode),
    ['test'],
  );
  assert.equal((await listUserGrants(db, cut.owner)).length, 2);
  const [ended] = await rows(
    `SELECT g.revoked_reason FROM oauth_grants g JOIN oauth_apps a ON a.id = g.app_id
     WHERE g.user_id = $1 AND a.client_id = $2 AND g.mode = 'live'`,
    [userId, shop.clientId],
  );
  assert.equal(ended.revoked_reason, 'user', 'the app only hears it ended');

  // A suspended app put back must not bring the old connection back with it.
  await restoreApp(db, {
    clientId: cut.clientId,
    staffUserId: staff,
    reason: 'They changed the page that asked',
  });
  assert.deepEqual(
    (await listUserGrants(db, userId)).map((g) => g.mode),
    ['test'],
  );

  const built = await findAppByClientId(db, mine);
  assert.equal(built.clientSecretHash, null);
  assert.equal(built.previousSecretHash, null);
  const view = await findOwnerApp(db, userId, mine);
  assert.equal(view.secretLast4, null);
  assert.equal(view.secretMadeAt, null);
  assert.equal(view.webhooks.live, null);
  assert.equal(view.webhooks.test.url, 'https://test.example.com/app');
  assert.ok((await findAppByClientId(db, shop.clientId)).clientSecretHash);

  const told = (await mails()).find(
    (m) => m.type === 'recovery_completed_notice' && m.to === 'new@example.com',
  );
  assert.deepEqual(told.data.switchedOff, {
    ...NOTHING,
    connections: 1,
    appSecrets: 1,
    appWebhooks: 1,
  });
});

test('a live key or webhook being made as a recovery finishes: one waits for the other', async (t) => {
  const { db, pool, account, addRecovery, recover } = await fresh(t);
  const userId = await account('me@example.com');
  await addRecovery(userId, 'safe@example.com');
  await recover('me@example.com', 'safe@example.com', 'new@example.com');
  const later = new Date(Date.now() + 25 * 3_600_000);
  for (const lock of [
    `api_keys:${userId}`,
    `webhook_endpoints:${userId}:live`,
  ]) {
    await pool.query('UPDATE email_recoveries SET completed_at = NULL');
    const making = await pool.connect();
    try {
      // As making one does: its account's lock, then a row that points at the account.
      await making.query('BEGIN');
      await making.query(
        'SELECT pg_advisory_xact_lock(hashtextextended($1, 0))',
        [lock],
      );
      const finishing = completeDueRecoveries(db, sealing, later);
      finishing.catch(() => {});
      for (let i = 0; i < 100; i++) {
        const { rows } = await pool.query(
          `SELECT 1 FROM pg_locks WHERE locktype = 'advisory' AND NOT granted
             AND database = (SELECT oid FROM pg_database WHERE datname = current_database())`,
        );
        if (rows.length) break;
        await new Promise((resolve) => setTimeout(resolve, 50));
      }
      await making.query('SELECT 1 FROM users WHERE id = $1 FOR KEY SHARE', [
        userId,
      ]);
      await making.query('COMMIT');
      assert.equal(await finishing, 1, lock);
    } finally {
      making.release();
    }
  }
});

test('a recovery staff started switches them off too', async (t) => {
  const database = await fresh(t);
  const { db, account, codeTo, mails, rows } = database;
  const userId = await account('lost@example.com');
  const mine = await developer(database, userId);
  await updateWebhookEndpoint(db, userId, mine.liveHook, { enabled: false });
  await startStaffRecovery(db, sealing, {
    staffUserId: STAFF,
    userId,
    newEmail: 'found@example.com',
    secret,
    checks: 'Matched their last three tips and government ID',
    reason: 'Lost access to their email after a job change',
  });
  await confirmRecoveredEmail(db, sealing, {
    signInEmail: 'lost@example.com',
    newEmail: 'found@example.com',
    code: await codeTo('found@example.com', 'recovery_new_email_code'),
    secret,
  });
  const later = new Date(Date.now() + 25 * 3_600_000);
  assert.equal(await completeDueRecoveries(db, sealing, later), 1);
  const [key] = await rows(
    'SELECT revoked_reason FROM api_keys WHERE public_id = $1',
    [mine.live],
  );
  assert.equal(key.revoked_reason, 'recovered');
  const [hook] = await rows(
    'SELECT disabled_reason FROM webhook_endpoints WHERE public_id = $1',
    [mine.liveHook],
  );
  assert.equal(hook.disabled_reason, null, 'its owner had turned it off');
  const told = (await mails()).find(
    (m) =>
      m.type === 'recovery_completed_notice' && m.to === 'found@example.com',
  );
  assert.deepEqual(told.data.switchedOff, { ...NOTHING, keys: 3 });
});

test('a recovery code alone proves nothing about the new address', async (t) => {
  const { db, account, addRecovery, codeTo } = await fresh(t);
  const userId = await account('me@example.com');
  await addRecovery(userId, 'safe@example.com');
  await startEmailRecovery(db, sealing, {
    signInEmail: 'me@example.com',
    secret,
  });
  assert.equal(
    await proposeRecoveredEmail(db, sealing, {
      signInEmail: 'me@example.com',
      recoveryCode: '000000',
      newEmail: 'evil@example.com',
      secret,
    }),
    'invalid',
  );
  await proposeRecoveredEmail(db, sealing, {
    signInEmail: 'me@example.com',
    recoveryCode: await codeTo('safe@example.com', 'recovery_code'),
    newEmail: 'new@example.com',
    secret,
  });
  // A code for a different address than the one proposed doesn't confirm it.
  assert.equal(
    (
      await confirmRecoveredEmail(db, sealing, {
        signInEmail: 'me@example.com',
        newEmail: 'evil@example.com',
        code: await codeTo('new@example.com', 'recovery_new_email_code'),
        secret,
      })
    ).status,
    'invalid',
  );
});

test('recovery to an address already on another account is refused', async (t) => {
  const { db, account, addRecovery, codeTo } = await fresh(t);
  await account('taken@example.com');
  const userId = await account('me@example.com');
  await addRecovery(userId, 'safe@example.com');
  await startEmailRecovery(db, sealing, {
    signInEmail: 'me@example.com',
    secret,
  });
  await proposeRecoveredEmail(db, sealing, {
    signInEmail: 'me@example.com',
    recoveryCode: await codeTo('safe@example.com', 'recovery_code'),
    newEmail: 'taken@example.com',
    secret,
  });
  const code = (await queuedMail(db, sealing, { limit: 100 })).find(
    (m) => m.to === 'taken@example.com' && m.type === 'recovery_new_email_code',
  ).data.code;
  assert.equal(
    (
      await confirmRecoveredEmail(db, sealing, {
        signInEmail: 'me@example.com',
        newEmail: 'taken@example.com',
        code,
        secret,
      })
    ).status,
    'taken',
  );
});

test('staff recovery records the checks, the same hold applies, and staff accounts are refused', async (t) => {
  const { db, account, codeTo, rows } = await fresh(t);
  const userId = await account('lost@example.com');
  const input = {
    staffUserId: STAFF,
    secret,
    newEmail: 'found@example.com',
    checks: 'Matched their last three tips and government ID',
    reason: 'Lost access to their email after a job change',
  };
  assert.equal(
    await startStaffRecovery(db, sealing, { ...input, userId }),
    'code_sent',
  );
  const [audit] = await rows(
    `SELECT reason FROM audit_events WHERE action = 'account.staff_recovery_started'`,
  );
  assert.match(audit.reason, /Matched their last three tips/);
  const result = await confirmRecoveredEmail(db, sealing, {
    signInEmail: 'lost@example.com',
    newEmail: 'found@example.com',
    code: await codeTo('found@example.com', 'recovery_new_email_code'),
    secret,
  });
  assert.equal(result.status, 'pending');
  assert.equal(
    await completeDueRecoveries(
      db,
      sealing,
      new Date(Date.now() + 25 * 3_600_000),
    ),
    1,
  );
  const owner = await grantOwner(db, { email: 'staffer@example.com' });
  assert.equal(
    await startStaffRecovery(db, sealing, { ...input, userId: owner.userId }),
    'staff_account',
  );
});

test('staff accounts are never recovered by email', async (t) => {
  const { db, mails, account, addRecovery, pool } = await fresh(t);
  const userId = await account('owner@example.com');
  await addRecovery(userId, 'safe@example.com');
  await grantOwner(db, { email: 'owner@example.com' });
  const before = (await mails()).length;
  await startEmailRecovery(db, sealing, {
    signInEmail: 'owner@example.com',
    secret,
  });
  assert.equal((await mails()).length, before);
  void pool;
});

test('the reminder shows until a recovery email is confirmed', async (t) => {
  const { db, account, addRecovery } = await fresh(t);
  const userId = await account('me@example.com');
  assert.equal(await needsRecoveryEmail(db, userId), true);
  await addRecovery(userId, 'safe@example.com');
  assert.equal(await needsRecoveryEmail(db, userId), false);
});

test('fix: a mistyped code while replacing a recovery email leaves the other code usable', async (t) => {
  const { db, account, addRecovery, codeTo, rows } = await fresh(t);
  const userId = await account('me@example.com');
  await addRecovery(userId, 'safe@example.com');
  await requestRecoveryEmailCode(db, sealing, {
    userId,
    recoveryEmail: 'new@example.com',
    secret,
  });
  await requestRecoveryChangeCode(db, sealing, { userId, secret });
  const signInCode = await codeTo('me@example.com', 'recovery_change_code');
  const code = await codeTo('new@example.com', 'recovery_email_code');
  const wrong = code === '000000' ? '000001' : '000000';
  const attempt = (typed) =>
    confirmRecoveryEmail(db, sealing, {
      userId,
      recoveryEmail: 'new@example.com',
      code: typed,
      signInCode,
      secret,
    });
  assert.equal(await attempt(wrong), 'invalid');
  assert.equal(await attempt(code), 'confirmed');
  const [row] = await rows('SELECT recovery_email FROM users WHERE id = $1', [
    userId,
  ]);
  assert.equal(row.recovery_email, 'new@example.com');
});

test('fix: a code proving an address that is in use is not spent on it, and says so', async (t) => {
  const { db, account, addRecovery, codeTo } = await fresh(t);
  await account('taken@example.com');
  const userId = await account('me@example.com');
  await addRecovery(userId, 'safe@example.com');
  await requestRecoveryEmailCode(db, sealing, {
    userId,
    recoveryEmail: 'taken@example.com',
    secret,
  });
  await requestRecoveryChangeCode(db, sealing, { userId, secret });
  const signInCode = await codeTo('me@example.com', 'recovery_change_code');
  assert.equal(
    await confirmRecoveryEmail(db, sealing, {
      userId,
      recoveryEmail: 'taken@example.com',
      code: await codeTo('taken@example.com', 'recovery_email_code'),
      signInCode,
      secret,
    }),
    'taken',
  );
  await requestRecoveryEmailCode(db, sealing, {
    userId,
    recoveryEmail: 'other@example.com',
    secret,
  });
  assert.equal(
    await confirmRecoveryEmail(db, sealing, {
      userId,
      recoveryEmail: 'other@example.com',
      code: await codeTo('other@example.com', 'recovery_email_code'),
      signInCode,
      secret,
    }),
    'confirmed',
  );
});

test('fix: wrong codes while replacing still count towards the lockout', async (t) => {
  const { db, account, addRecovery, codeTo } = await fresh(t);
  const userId = await account('me@example.com');
  await addRecovery(userId, 'safe@example.com');
  await requestRecoveryEmailCode(db, sealing, {
    userId,
    recoveryEmail: 'new@example.com',
    secret,
  });
  await requestRecoveryChangeCode(db, sealing, { userId, secret });
  const signInCode = await codeTo('me@example.com', 'recovery_change_code');
  const code = await codeTo('new@example.com', 'recovery_email_code');
  const wrong = code === '000000' ? '000001' : '000000';
  for (let i = 0; i < 5; i += 1)
    await confirmRecoveryEmail(db, sealing, {
      userId,
      recoveryEmail: 'new@example.com',
      code: wrong,
      signInCode,
      secret,
    });
  const answer = await confirmRecoveryEmail(db, sealing, {
    userId,
    recoveryEmail: 'new@example.com',
    code,
    signInCode,
    secret,
  });
  // Signed in, about their own address: said as a lock since 18 Dec 2026, with when it ends.
  assert.equal(answer.status, 'locked');
  assert.ok(answer.retryAt instanceof Date);
});

test('fix: a recovery code survives a new address that is malformed or can’t take a code', async (t) => {
  const { db, account, addRecovery, codeTo, rows } = await fresh(t);
  const userId = await account('me@example.com');
  await addRecovery(userId, 'safe@example.com');
  await startEmailRecovery(db, sealing, {
    signInEmail: 'me@example.com',
    secret,
  });
  const recoveryCode = await codeTo('safe@example.com', 'recovery_code');
  const propose = (newEmail) =>
    proposeRecoveredEmail(db, sealing, {
      signInEmail: 'me@example.com',
      recoveryCode,
      newEmail,
      secret,
    });
  assert.equal(await propose('not-an-email'), 'bad_new_email');
  // Too many wrong guesses at this address: it can't take a code for now.
  await rows(
    `INSERT INTO email_code_purpose_lockouts (email, purpose, failures, locked_until)
     VALUES ($1, 'recovery_new_email', 0, now() + interval '15 minutes')`,
    ['busy@example.com'],
  );
  assert.equal(await propose('busy@example.com'), 'new_email_busy');
  const proposals = await rows(
    'SELECT id FROM email_recoveries WHERE user_id = $1',
    [userId],
  );
  assert.equal(proposals.length, 0, 'no orphan proposal');
  assert.equal(await propose('new@example.com'), 'code_sent');
});

test('fix: confirming a recovery to an address now in use says so', async (t) => {
  const { db, account, addRecovery, recover } = await fresh(t);
  await account('taken@example.com');
  const userId = await account('me@example.com');
  await addRecovery(userId, 'safe@example.com');
  const result = await recover(
    'me@example.com',
    'safe@example.com',
    'taken@example.com',
  );
  assert.equal(result.status, 'taken');
  assert.equal((await pendingEmailRecoveries(db, userId)).length, 0);
});

test('fix: deleting an account stops its recovery and leaves no address behind', async (t) => {
  const { db, account, addRecovery, recover, rows, mails } = await fresh(t);
  const userId = await account('me@example.com');
  await addRecovery(userId, 'safe@example.com');
  const started = new Date();
  await recover('me@example.com', 'safe@example.com', 'new@example.com');
  await deleteAccount(db, { userId, sealing });
  await completeDueRecoveries(
    db,
    sealing,
    new Date(started.getTime() + 25 * 60 * 60 * 1000),
  );
  const [user] = await rows('SELECT email FROM users WHERE id = $1', [userId]);
  assert.equal(user.email, null);
  assert.equal(
    (await rows('SELECT id FROM email_recoveries WHERE user_id = $1', [userId]))
      .length,
    0,
  );
  assert.equal(
    (await mails()).filter((m) => m.type === 'recovery_completed_notice')
      .length,
    0,
  );
});

const MIN = 60_000;
const wrongFor = (code) => (code === '000000' ? '000001' : '000000');

test('lockout fix: a recovery email code request says when a new one can be asked for', async (t) => {
  const { db, account, codeTo } = await fresh(t);
  const userId = await account('me@example.com');
  const ask = (now) =>
    requestRecoveryEmailCode(db, sealing, {
      userId,
      recoveryEmail: 'safe@example.com',
      secret,
      now,
    });
  const t0 = Date.now();
  for (const minutes of [0, 1, 2])
    assert.equal((await ask(new Date(t0 + minutes * MIN))).status, 'sent');
  const limited = await ask(new Date(t0 + 3 * MIN));
  assert.equal(limited.status, 'rate_limited');
  assert.equal(limited.retryAt.getTime(), t0 + 60 * MIN);
  // Five wrong codes lock it; asking again says until when.
  const code = await codeTo('safe@example.com', 'recovery_email_code');
  const confirm = (c) =>
    confirmRecoveryEmail(db, sealing, {
      userId,
      recoveryEmail: 'safe@example.com',
      code: c,
      signInCode: '000000',
      secret,
      now: new Date(t0 + 3 * MIN),
    });
  const answers = [];
  for (let i = 0; i < 5; i++) answers.push(await confirm(wrongFor(code)));
  assert.deepEqual(answers, [
    'invalid',
    'invalid',
    'invalid',
    'invalid',
    { status: 'locked', retryAt: new Date(t0 + 18 * MIN) },
  ]);
  const locked = await ask(new Date(t0 + 4 * MIN));
  assert.equal(locked.status, 'locked');
  assert.equal(locked.retryAt.getTime(), t0 + 18 * MIN);
  const change = await requestRecoveryChangeCode(db, sealing, {
    userId,
    secret,
  });
  assert.equal(change.status, 'sent', 'the sign-in address has its own count');
});

test('lockout fix: a right recovery code that ran out says expired, signed in and signed out', async (t) => {
  const { db, account, addRecovery, codeTo } = await fresh(t);
  const late = new Date(Date.now() + 11 * MIN);
  // Signed in: confirming a recovery email, and removing it.
  const userId = await account('me@example.com');
  await requestRecoveryEmailCode(db, sealing, {
    userId,
    recoveryEmail: 'safe@example.com',
    secret,
  });
  assert.equal(
    await confirmRecoveryEmail(db, sealing, {
      userId,
      recoveryEmail: 'safe@example.com',
      code: await codeTo('safe@example.com', 'recovery_email_code'),
      signInCode: '000000',
      secret,
      now: late,
    }),
    'expired',
  );
  const other = await account('two@example.com');
  assert.equal(await addRecovery(other, 'two-safe@example.com'), 'confirmed');
  await requestRecoveryChangeCode(db, sealing, { userId: other, secret });
  assert.equal(
    await removeRecoveryEmail(db, {
      userId: other,
      signInCode: await codeTo('two@example.com', 'recovery_change_code'),
      secret,
      now: late,
    }),
    'expired',
  );
  // Signed out: the recovery code, then the code to the new address.
  await startEmailRecovery(db, sealing, {
    signInEmail: 'two@example.com',
    secret,
  });
  const recoveryCode = await codeTo('two-safe@example.com', 'recovery_code');
  assert.equal(
    await proposeRecoveredEmail(db, sealing, {
      signInEmail: 'two@example.com',
      recoveryCode,
      newEmail: 'two-new@example.com',
      secret,
      now: late,
    }),
    'expired',
  );
  assert.equal(
    await proposeRecoveredEmail(db, sealing, {
      signInEmail: 'two@example.com',
      recoveryCode,
      newEmail: 'two-new@example.com',
      secret,
    }),
    'code_sent',
  );
  const confirmed = await confirmRecoveredEmail(db, sealing, {
    signInEmail: 'two@example.com',
    newEmail: 'two-new@example.com',
    code: await codeTo('two-new@example.com', 'recovery_new_email_code'),
    secret,
    now: late,
  });
  assert.deepEqual(confirmed, { status: 'expired' });
});

test('lockout fix: signed out, a lock reads as a wrong code, so nothing says an account exists', async (t) => {
  const { db, account, addRecovery } = await fresh(t);
  const userId = await account('me@example.com');
  await addRecovery(userId, 'safe@example.com');
  await startEmailRecovery(db, sealing, {
    signInEmail: 'me@example.com',
    secret,
  });
  const propose = (signInEmail) =>
    proposeRecoveredEmail(db, sealing, {
      signInEmail,
      recoveryCode: '000000',
      newEmail: 'new@example.com',
      secret,
    });
  const real = [];
  const nobody = [];
  for (let i = 0; i < 7; i++) {
    real.push(await propose('me@example.com'));
    nobody.push(await propose('nobody@example.com'));
  }
  assert.deepEqual(real, Array(7).fill('invalid'));
  assert.deepEqual(nobody, real);
});
