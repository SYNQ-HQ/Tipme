import assert from 'node:assert/strict';
import { randomUUID } from 'node:crypto';
import { test } from 'node:test';
import {
  DEMO_PROFILES,
  acceptBusinessInvitation,
  inviteToBusiness,
  listBusinessInvitations,
  mailSealing,
  previewBusinessInvitation,
  requestWithdrawalPinCode,
  revokeBusinessInvitation,
  spendPayoutDestinationCode,
} from '../../dist/index.js';
import { queuedMail } from '../../dist/test-support.js';
import {
  OWNER_CODE_SECRET as SECRET,
  inviteOwner,
  ownerInviteCode,
  seedBusiness,
  seedManager,
} from './business-fixtures.mjs';
import { useDatabase } from './helpers.mjs';

// Inviting an owner needs a code emailed to the owner who invites (owner, 25 Dec 2026): an owner can
// change the bank and withdraw, so a signed-in session alone must not be able to make one.

const sealing = mailSealing(Buffer.alloc(32, 7));
const [ADA, TOBI] = DEMO_PROFILES;
const HOUR = 3_600_000;
const refusedWith = (promise, code) =>
  assert.rejects(promise, (error) => {
    assert.equal(error.code, code);
    return true;
  });
const LINK = { kind: 'link' };
const byEmail = (email) => ({ kind: 'email', email });
const wrong = (code) => (code === '111111' ? '222222' : '111111');

test('the code for inviting an owner', async (t) => {
  const database = await useDatabase(t);
  const { db } = database;
  const q = (text, values) =>
    database.pool.query(text, values).then((result) => result.rows);

  /** Tobi, with a proven address, owns a business. */
  const setUp = async () => {
    await database.fresh();
    for (const [name, { userId }] of Object.entries({ tobi: TOBI, ada: ADA }))
      await q(
        `UPDATE users SET email = $2, email_verified_at = now() WHERE id = $1`,
        [userId, `${name}@example.com`],
      );
    return seedBusiness(database, { owner: TOBI.userId });
  };
  const ask = (businessId, target, now) =>
    ownerInviteCode(database, sealing, {
      userId: TOBI.userId,
      businessId,
      target,
      now,
    });
  const invite = (businessId, target, emailCode, now) =>
    inviteToBusiness(
      db,
      sealing,
      TOBI.userId,
      businessId,
      {
        kind: 'manager',
        role: 'owner',
        target,
        ...(emailCode ? { emailCode } : {}),
      },
      now,
      { secret: SECRET },
    );
  const made = () =>
    q(`SELECT id, target FROM business_invitations ORDER BY created_at`);
  const ownerNotices = async () =>
    (await queuedMail(db, sealing, { limit: 100 })).filter(
      (mail) =>
        mail.type === 'business_owner_change' && mail.data.change === 'invited',
    ).length;

  await t.test('no code, no owner: by username, email or link', async () => {
    const { businessId } = await setUp();
    for (const target of [
      { kind: 'user', handle: 'ada' },
      byEmail('new@example.com'),
      LINK,
    ])
      await refusedWith(invite(businessId, target), 'OWNER_INVITE_CODE_NEEDED');
    assert.deepEqual(await made(), []);
    assert.equal(await ownerNotices(), 0);
  });

  await t.test(
    'the code goes to the inviting owner and invites that one person',
    async () => {
      const { businessId } = await setUp();
      for (const target of [
        { kind: 'user', handle: 'ada' },
        byEmail('new@example.com'),
        LINK,
      ]) {
        const { answer, code, mail } = await ask(businessId, target);
        assert.deepEqual(answer, { sent: true, to: answer.to });
        assert.match(answer.to, /^t.*•.*@example\.com$/);
        assert.equal(mail.to, 'tobi@example.com');
        const { id } = await invite(businessId, target, code);
        const [row] = await q(
          `SELECT i.owner_code_id = c.id AS linked, c.consumed_at IS NOT NULL AS spent
             FROM business_invitations i JOIN email_codes c ON c.id = i.owner_code_id
            WHERE i.id = $1`,
          [id],
        );
        assert.deepEqual(row, { linked: true, spent: true });
      }
      assert.equal((await made()).length, 3);
    },
  );

  await t.test('staff and location managers still need no code', async () => {
    const { businessId, locations } = await setUp();
    for (const input of [
      { kind: 'staff', locationId: locations[0].id, target: LINK },
      {
        kind: 'manager',
        role: 'location_manager',
        locationId: locations[0].id,
        target: byEmail('manager@example.com'),
      },
    ])
      assert.ok(
        (await inviteToBusiness(db, sealing, TOBI.userId, businessId, input))
          .id,
      );
  });

  await t.test(
    'a code for another person, business or purpose is refused',
    async () => {
      const { businessId } = await setUp();
      const other = await seedBusiness(database, { owner: TOBI.userId });
      const { code } = await ask(businessId, byEmail('kemi@example.com'));
      await refusedWith(
        invite(businessId, byEmail('thief@example.com'), code),
        'CODE_INVALID',
      );
      await refusedWith(invite(businessId, LINK, code), 'CODE_INVALID');
      await refusedWith(
        invite(businessId, { kind: 'user', handle: 'ada' }, code),
        'CODE_INVALID',
      );
      await refusedWith(
        invite(other.businessId, byEmail('kemi@example.com'), code),
        'CODE_INVALID',
      );
      // Nor does it approve anything else, such as changing the bank.
      assert.equal(
        await spendPayoutDestinationCode(db, {
          userId: TOBI.userId,
          code,
          secret: SECRET,
        }),
        'invalid',
      );
      await q(`DELETE FROM email_code_purpose_lockouts`);
      // Codes sent for other things, to the same inbox.
      await q(
        `INSERT INTO feature_switches (key, enabled, source, changed_at, reason)
         VALUES ('withdrawal_pin', true, 'default', now(), 'Test')
         ON CONFLICT (key) DO UPDATE SET enabled = true`,
      );
      await requestWithdrawalPinCode(db, sealing, {
        userId: TOBI.userId,
        secret: SECRET,
      });
      const [pin] = (await queuedMail(db, sealing, { limit: 100 })).filter(
        (m) => m.type === 'withdrawal_pin_code',
      );
      if (pin.data.code !== code)
        await refusedWith(
          invite(businessId, byEmail('kemi@example.com'), pin.data.code),
          'CODE_INVALID',
        );
      assert.deepEqual(await made(), []);
    },
  );

  await t.test('an older code, or one past its time, is refused', async () => {
    const { businessId } = await setUp();
    const target = byEmail('kemi@example.com');
    const start = new Date();
    const first = await ask(businessId, target, start);
    const second = await ask(
      businessId,
      target,
      new Date(start.getTime() + 60_000),
    );
    const at = (minutes) => new Date(start.getTime() + minutes * 60_000);
    if (first.code !== second.code)
      await refusedWith(
        invite(businessId, target, first.code, at(2)),
        'CODE_INVALID',
      );
    await refusedWith(
      invite(businessId, target, second.code, at(12)),
      'CODE_EXPIRED',
    );
    assert.deepEqual(await made(), []);
  });

  await t.test(
    'five wrong codes lock it, even against the right one',
    async () => {
      const { businessId } = await setUp();
      const { code } = await ask(businessId, LINK);
      for (let i = 0; i < 4; i++)
        await refusedWith(
          invite(businessId, LINK, wrong(code)),
          'CODE_INVALID',
        );
      await refusedWith(invite(businessId, LINK, wrong(code)), 'CODE_LOCKED');
      await refusedWith(invite(businessId, LINK, code), 'CODE_LOCKED');
      assert.equal((await ask(businessId, LINK)).answer.status, 'locked');
      assert.deepEqual(await made(), []);
    },
  );

  await t.test('three codes an hour, then a wait', async () => {
    const { businessId } = await setUp();
    for (let i = 0; i < 3; i++)
      assert.ok((await ask(businessId, LINK)).answer.sent);
    assert.equal((await ask(businessId, LINK)).answer.status, 'rate_limited');
  });

  await t.test(
    'none is sent or taken for 72 hours after the sign-in email changed',
    async () => {
      const { businessId } = await setUp();
      const { code } = await ask(businessId, LINK);
      const changed = new Date();
      await q(`UPDATE users SET email_changed_at = $2 WHERE id = $1`, [
        TOBI.userId,
        changed,
      ]);
      await refusedWith(ask(businessId, LINK), 'OWNER_INVITE_HELD');
      await assert.rejects(invite(businessId, LINK, code), (error) => {
        assert.equal(error.code, 'OWNER_INVITE_HELD');
        assert.equal(
          error.detail,
          new Date(changed.getTime() + 72 * HOUR).toISOString(),
        );
        return true;
      });
      const later = new Date(changed.getTime() + 72 * HOUR + 1000);
      const again = await ask(businessId, LINK, later);
      assert.ok((await invite(businessId, LINK, again.code, later)).link);
    },
  );

  await t.test('no proven address: no code', async () => {
    const { businessId } = await setUp();
    await q(`UPDATE users SET email_verified_at = NULL WHERE id = $1`, [
      TOBI.userId,
    ]);
    await refusedWith(ask(businessId, LINK), 'EMAIL_VERIFICATION_REQUIRED');
    await refusedWith(
      invite(businessId, LINK, '123456'),
      'EMAIL_VERIFICATION_REQUIRED',
    );
  });

  await t.test(
    'only an owner is sent one, and only for someone who can be invited',
    async () => {
      const { businessId, locations } = await setUp();
      const asAda = () =>
        ownerInviteCode(database, sealing, {
          userId: ADA.userId,
          businessId,
          target: LINK,
        });
      await refusedWith(asAda(), 'NOT_A_MANAGER');
      await seedManager(database, {
        businessId,
        userId: ADA.userId,
        locationId: locations[0].id,
      });
      await refusedWith(asAda(), 'OWNER_REQUIRED');
      await refusedWith(
        ask(businessId, { kind: 'user', handle: 'nobody-here' }),
        'INVITEE_UNAVAILABLE',
      );
      await refusedWith(
        ask(businessId, { kind: 'user', handle: 'tobi' }),
        'ALREADY_A_MEMBER',
      );
      await q(
        `UPDATE businesses SET status = 'suspended', suspended_at = now(), suspended_reason = 'x' WHERE id = $1`,
        [businessId],
      );
      await refusedWith(ask(businessId, LINK), 'BUSINESS_NOT_VERIFIED');
      assert.equal(await database.count('email_codes'), 0);
    },
  );

  await t.test(
    'sent again after a lost answer: the same invitation, no second code',
    async () => {
      const { businessId } = await setUp();
      for (const target of [
        byEmail('kemi@example.com'),
        { kind: 'user', handle: 'ada' },
      ]) {
        const { code } = await ask(businessId, target);
        const first = await invite(businessId, target, code);
        assert.deepEqual(await invite(businessId, target, code), first);
      }
      // Two owner invitations, each told once to the one owner.
      assert.equal(await ownerNotices(), 2);
      assert.equal((await made()).length, 2);
    },
  );

  await t.test(
    'a link sent for again is replaced: one invitation, and only the newest link works',
    async () => {
      const { businessId } = await setUp();
      const { code } = await ask(businessId, LINK);
      const lost = await invite(businessId, LINK, code);
      const again = await invite(businessId, LINK, code);
      assert.equal(again.id, lost.id);
      assert.notEqual(again.link, lost.link);
      assert.equal((await made()).length, 1);
      assert.equal(await ownerNotices(), 1);
      const joinCode = (link) => link.split('#join=')[1];
      await refusedWith(
        previewBusinessInvitation(db, ADA.userId, {
          code: joinCode(lost.link),
        }),
        'INVITATION_INVALID',
      );
      // A guess at a spent code is a wrong try like any other.
      await refusedWith(invite(businessId, LINK, wrong(code)), 'CODE_INVALID');
      const [{ failures }] = await q(
        `SELECT failures FROM email_code_purpose_lockouts WHERE purpose = 'business_owner_invite'`,
      );
      assert.equal(failures, 1);
      await acceptBusinessInvitation(db, sealing, ADA.userId, {
        code: joinCode(again.link),
      });
      // Answered: the code makes nothing more.
      await refusedWith(invite(businessId, LINK, code), 'CODE_INVALID');
      assert.equal((await made()).length, 1);
    },
  );

  await t.test('a cancelled invitation needs a new code', async () => {
    const { businessId } = await setUp();
    for (const target of [LINK, byEmail('kemi@example.com')]) {
      const { code } = await ask(businessId, target);
      const { id } = await invite(businessId, target, code);
      await revokeBusinessInvitation(db, TOBI.userId, businessId, id);
      await refusedWith(invite(businessId, target, code), 'CODE_INVALID');
    }
    assert.equal((await made()).length, 2);
  });

  await t.test(
    'the same request ten times at once: one invitation',
    async () => {
      for (const target of [LINK, byEmail('kemi@example.com')]) {
        const { businessId } = await setUp();
        const { code } = await ask(businessId, target);
        const answers = await Promise.all(
          Array.from({ length: 10 }, () => invite(businessId, target, code)),
        );
        assert.equal(new Set(answers.map((a) => a.id)).size, 1);
        assert.equal((await made()).length, 1);
        assert.equal(await ownerNotices(), 1);
      }
    },
  );

  await t.test(
    'ten people at once with one code: only the one it was for',
    async () => {
      const { businessId } = await setUp();
      const { code } = await ask(businessId, byEmail('p0@example.com'));
      const answers = await Promise.allSettled(
        Array.from({ length: 5 }, (_, i) =>
          invite(businessId, byEmail(`p${i}@example.com`), code),
        ),
      );
      assert.deepEqual(
        answers.map((a) => a.status),
        ['fulfilled', 'rejected', 'rejected', 'rejected', 'rejected'],
      );
      assert.equal((await made()).length, 1);
    },
  );

  await t.test(
    'one cancelled by the release says so until it is sent again',
    async () => {
      const { businessId } = await setUp();
      const target = byEmail('kemi@example.com');
      const put = (email, live = true) =>
        q(
          `INSERT INTO business_invitations (id, business_id, kind, manager_role, target, email_lower,
             code_sha256, invited_by, expires_at, revoked_at, revoked_for_code)
           VALUES ($1, $2, 'manager', 'owner', 'email', $3, $4, $5, now() + $6::interval, now(), true)`,
          [
            randomUUID(),
            businessId,
            email,
            randomUUID(),
            TOBI.userId,
            live ? '3 days' : '-1 minute',
          ],
        );
      await put('kemi@example.com');
      await put('dayo@example.com');
      await put('late@example.com', false);
      const waiting = async () =>
        (await listBusinessInvitations(db, TOBI.userId, businessId))
          .filter((row) => row.needsCode)
          .map((row) => [row.email, row.state])
          .sort();
      assert.deepEqual(await waiting(), [
        ['dayo@example.com', 'revoked'],
        ['kemi@example.com', 'revoked'],
      ]);
      await inviteOwner(database, sealing, {
        userId: TOBI.userId,
        businessId,
        target,
      });
      assert.deepEqual(await waiting(), [['dayo@example.com', 'revoked']]);
    },
  );
});
