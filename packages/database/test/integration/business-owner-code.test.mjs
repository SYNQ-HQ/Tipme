import assert from 'node:assert/strict';
import { randomUUID } from 'node:crypto';
import { test } from 'node:test';
import { ownerInviteCodeRequestSchema } from '@tipme/contracts';
import {
  DEMO_PROFILES,
  acceptBusinessInvitation,
  deleteAccount,
  inviteToBusiness,
  listBusinessInvitations,
  mailSealing,
  listManagers,
  previewBusinessInvitation,
  removeBusinessOwner,
  removeManager,
  requestWithdrawalPinCode,
  revokeBusinessInvitation,
  setInvitationBlock,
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
  /** A login with a proven address and no page. */
  const seedPageless = async (email) => {
    const id = randomUUID();
    await q(
      `INSERT INTO users (id, email, email_verified_at) VALUES ($1, $2, now())`,
      [id, email],
    );
    return id;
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
          bank: { owner: 'me', bankCode: '058', accountNumber: '0123456789' },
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

  await t.test(
    'each new link clears one cancelled link, not all of them',
    async () => {
      const { businessId } = await setUp();
      for (const days of [2, 3, 4])
        await q(
          `INSERT INTO business_invitations (id, business_id, kind, manager_role, target,
             code_sha256, invited_by, expires_at, revoked_at, revoked_for_code)
           VALUES ($1, $2, 'manager', 'owner', 'link', $3, $4, now() + $5 * interval '1 day', now(), true)`,
          [randomUUID(), businessId, randomUUID(), TOBI.userId, days],
        );
      const waiting = async () =>
        (await listBusinessInvitations(db, TOBI.userId, businessId)).filter(
          (row) => row.needsCode,
        ).length;
      assert.equal(await waiting(), 3);
      for (const left of [2, 1, 0]) {
        await inviteOwner(database, sealing, {
          userId: TOBI.userId,
          businessId,
          target: LINK,
        });
        assert.equal(await waiting(), left);
      }
    },
  );

  await t.test(
    'someone with an open invitation: said before a code is sent, a blocked one the same',
    async () => {
      const { businessId } = await setUp();
      await setInvitationBlock(db, ADA.userId, businessId, true);
      const seen = [];
      // Ada blocked the business; nobody has the other address.
      const start = Date.now();
      for (const [i, email] of [
        'ada@example.com',
        'new@example.com',
      ].entries()) {
        const now = new Date(start + i * 60_000);
        const first = await ask(businessId, byEmail(email), now);
        await invite(businessId, byEmail(email), first.code, now);
        const codes = await database.count('email_codes');
        const mails = await database.count('mail_messages');
        const refusal = await ask(businessId, byEmail(email), now).then(
          () => assert.fail('a code was sent'),
          (error) => [error.code, Date.parse(error.detail) - now.getTime()],
        );
        // No code, so nothing counts towards the three an hour, and nobody is emailed.
        assert.equal(await database.count('email_codes'), codes);
        assert.equal(await database.count('mail_messages'), mails);
        seen.push([first.answer, refusal]);
      }
      assert.deepEqual(seen[0][1], seen[1][1]);
      assert.deepEqual(seen[0][1], ['OWNER_INVITE_OPEN', 7 * 24 * HOUR]);
    },
  );

  await t.test(
    'an open invitation is never answered as if a new one was sent',
    async () => {
      const { businessId } = await setUp();
      const other = await seedPageless('other@example.com');
      await seedManager(database, { businessId, userId: other });
      const target = byEmail('kemi@example.com');
      // Tobi has a code; the other owner invites the same person first.
      const { code } = await ask(businessId, target);
      const { id } = await inviteOwner(database, sealing, {
        userId: other,
        businessId,
        target,
      });
      await refusedWith(invite(businessId, target), 'OWNER_INVITE_CODE_NEEDED');
      await refusedWith(
        invite(businessId, target, wrong(code)),
        'CODE_INVALID',
      );
      await refusedWith(invite(businessId, target, code), 'OWNER_INVITE_OPEN');
      assert.equal((await made()).length, 1);
      // Cancelled as the words say, the same code still works: it was never spent.
      await revokeBusinessInvitation(db, TOBI.userId, businessId, id);
      assert.ok((await invite(businessId, target, code)).id);
    },
  );

  await t.test(
    'the invitation keeps the code that was checked, not a newer one for another business',
    async () => {
      const { businessId } = await setUp();
      const other = await seedBusiness(database, { owner: TOBI.userId });
      const target = byEmail('kemi@example.com');
      const { code } = await ask(businessId, target);
      const [checked] = await q(`SELECT id FROM email_codes`);
      // A wrong try leaves a row the check deletes: holding it stops the check part-way.
      await refusedWith(
        invite(businessId, target, wrong(code)),
        'CODE_INVALID',
      );
      const holder = await database.pool.connect();
      let making;
      try {
        await holder.query('BEGIN');
        await holder.query(
          'SELECT 1 FROM email_code_purpose_lockouts FOR UPDATE',
        );
        making = invite(businessId, target, code);
        making.catch(() => undefined);
        for (let i = 0; ; i++) {
          const [{ n }] = await q(
            `SELECT count(*)::int AS n FROM pg_stat_activity
              WHERE datname = current_database() AND wait_event_type = 'Lock'
                AND query ILIKE 'delete from "email_code_purpose_lockouts"%'`,
          );
          if (n > 0) break;
          assert.ok(i < 200, 'the check never waited');
          await new Promise((resolve) => setTimeout(resolve, 25));
        }
        await ask(other.businessId, target);
      } finally {
        await holder.query('COMMIT');
        holder.release();
      }
      const { id } = await making;
      const [row] = await q(
        `SELECT owner_code_id FROM business_invitations WHERE id = $1`,
        [id],
      );
      assert.equal(row.owner_code_id, checked.id);
    },
  );

  await t.test('the longest address there can be is invited', async () => {
    const { businessId } = await setUp();
    const label = 'a'.repeat(61);
    const email = `k@${label}.${label}.${label}.${'b'.repeat(61)}.com`;
    assert.equal(email.length, 253);
    const target = byEmail(email);
    assert.deepEqual(ownerInviteCodeRequestSchema.parse({ target }), {
      target,
    });
    const { code, mail } = await ask(businessId, target);
    // Its end, which says whose it is: the whole would make the email wider than a phone.
    const shown = `k•••@…${`${'b'.repeat(61)}.com`.slice(-32)}`;
    assert.equal(mail.data.invitee, shown);
    assert.ok((await invite(businessId, target, code)).id);
    assert.equal(await ownerNotices(), 1);
    // Joining with no page, they are named by the same.
    const kay = await seedPageless(email);
    const [{ id }] = await made();
    await acceptBusinessInvitation(db, sealing, kay, { invitationId: id });
    const [joined] = (await queuedMail(db, sealing, { limit: 100 })).filter(
      (m) => m.type === 'business_owner_change' && m.data.change === 'joined',
    );
    assert.equal(joined.data.ownerName, shown);
    // One no email can be sent to is refused before a code is.
    const codes = await database.count('email_codes');
    await refusedWith(
      ask(businessId, byEmail(`${'k'.repeat(65)}@example.com`)),
      'INVALID_INPUT',
    );
    assert.equal(await database.count('email_codes'), codes);
  });

  await t.test(
    'the code email names the business and who is invited',
    async () => {
      const { businessId } = await setUp();
      await setInvitationBlock(db, ADA.userId, businessId, true);
      const said = [];
      for (const target of [
        byEmail('new@example.com'),
        // Blocked the business: nothing in the email says so.
        byEmail('ada@example.com'),
        LINK,
      ]) {
        const { mail, code } = await ask(businessId, target);
        assert.equal(mail.data.code, code);
        assert.equal(mail.data.businessName, 'The Yellow Chilli');
        said.push(mail.data.invitee ?? null);
      }
      assert.deepEqual(said, ['n•••@example.com', 'a•••@example.com', null]);
      const { businessId: second } = await setUp();
      const { mail } = await ask(second, { kind: 'user', handle: 'ada' });
      assert.equal(mail.data.invitee, '@ada');
    },
  );

  await t.test(
    'owners with no page are named as the Managers list names them',
    async () => {
      const { businessId } = await setUp();
      const ngozi = await seedPageless('ngozi@example.com');
      const seat = await seedManager(database, { businessId, userId: ngozi });
      await q(
        `UPDATE business_managers SET shown_name = 'Ngozi' WHERE id = $1`,
        [seat.managerId],
      );
      // Their name at another business stays there.
      const elsewhere = await seedBusiness(database, { owner: ngozi });
      await q(
        `UPDATE business_managers SET shown_name = 'Madam N' WHERE business_id = $1`,
        [elsewhere.businessId],
      );
      const heard = async (change) =>
        (await queuedMail(db, sealing, { limit: 100 })).filter(
          (mail) =>
            mail.type === 'business_owner_change' &&
            mail.data.change === change &&
            mail.userId === TOBI.userId,
        );
      await inviteOwner(database, sealing, {
        userId: ngozi,
        businessId,
        target: byEmail('kemi@example.com'),
      });
      assert.equal((await heard('invited'))[0].data.actorName, 'Ngozi');
      // Someone joining with no page: the address the business typed, partly hidden.
      const kemi = await seedPageless('kemi@example.com');
      const [{ id }] = await made();
      await acceptBusinessInvitation(db, sealing, kemi, { invitationId: id });
      assert.equal(
        (await heard('joined'))[0].data.ownerName,
        'k•••@example.com',
      );
      // Still named once their seat has ended.
      await removeManager(db, sealing, ngozi, businessId, seat.managerId);
      assert.equal((await heard('stepped_down'))[0].data.ownerName, 'Ngozi');
    },
  );
});

// An owner's invitations end with their seat (25 Dec 2026): otherwise someone who stepped down, or
// whom TipMe removed, could open their own link and be an owner again.
test('the owner invitations of someone who stops being an owner', async (t) => {
  const database = await useDatabase(t);
  const { db } = database;
  const q = (text, values) =>
    database.pool.query(text, values).then((result) => result.rows);
  const person = async (email) => {
    const id = randomUUID();
    await q(
      `INSERT INTO users (id, email, email_verified_at) VALUES ($1, $2, now())`,
      [id, email],
    );
    return id;
  };
  const joinCode = ({ link }) => ({ code: link.split('#join=')[1] });
  const accept = (userId, answer) =>
    acceptBusinessInvitation(db, sealing, userId, answer);
  const remove = (tx, { businessId, seat }) =>
    removeBusinessOwner(tx, {
      businessId,
      managerId: seat,
      staffUserId: ADA.userId,
      reason: 'Both owners confirmed by email',
      now: new Date(),
      sealing,
    });

  /** Funmi, with no page, and Tobi own a business; Tobi's seat is the one that ends. */
  let funmi;
  const setUp = async (status) => {
    await database.fresh();
    for (const [name, { userId }] of Object.entries({ tobi: TOBI, ada: ADA }))
      await q(
        `UPDATE users SET email = $2, email_verified_at = now() WHERE id = $1`,
        [userId, `${name}@example.com`],
      );
    funmi = await person('funmi@example.com');
    const { businessId, locations } = await seedBusiness(database, {
      owner: funmi,
      ...(status ? { status } : {}),
    });
    const { managerId } = await seedManager(database, {
      businessId,
      userId: TOBI.userId,
    });
    return { businessId, locations, seat: managerId };
  };
  const inviteAs = (userId, businessId, target) =>
    inviteOwner(database, sealing, { userId, businessId, target });
  const owners = async (businessId) =>
    (await listManagers(db, funmi, businessId)).filter(
      (row) => row.role === 'owner',
    ).length;
  const open = async () =>
    (
      await q(
        `SELECT id FROM business_invitations
          WHERE accepted_at IS NULL AND declined_at IS NULL AND revoked_at IS NULL ORDER BY id`,
      )
    ).map((row) => row.id);
  /** Waits until `n` statements are held up by someone else's lock. */
  const waiting = async (n) => {
    for (let i = 0; ; i++) {
      const [row] = await q(
        `SELECT count(*)::int AS n FROM pg_stat_activity
          WHERE datname = current_database() AND wait_event_type = 'Lock'`,
      );
      if (row.n >= n) return;
      assert.ok(i < 200, 'nothing waited');
      await new Promise((resolve) => setTimeout(resolve, 25));
    }
  };

  await t.test(
    'someone who steps down can’t come back by their own link',
    async () => {
      const { businessId, seat } = await setUp();
      const link = await inviteAs(TOBI.userId, businessId, LINK);
      await removeManager(db, sealing, TOBI.userId, businessId, seat);
      await refusedWith(
        previewBusinessInvitation(db, TOBI.userId, joinCode(link)),
        'INVITATION_INVALID',
      );
      await refusedWith(
        accept(TOBI.userId, joinCode(link)),
        'INVITATION_INVALID',
      );
      assert.equal(await owners(businessId), 1);
      // The other owner sees it as any cancelled one.
      const [row] = await listBusinessInvitations(db, funmi, businessId);
      assert.deepEqual(
        [row.id, row.state, row.needsCode],
        [link.id, 'revoked', undefined],
      );
    },
  );

  for (const [how, end] of [
    [
      'stepping down',
      ({ businessId, seat }) =>
        removeManager(db, sealing, TOBI.userId, businessId, seat),
    ],
    ['TipMe removing them', (at) => db.transaction((tx) => remove(tx, at))],
    [
      'deleting their account',
      () => deleteAccount(db, { userId: TOBI.userId, sealing }),
    ],
  ])
    await t.test(
      `${how} cancels their owner invitations there, and nothing else`,
      async () => {
        const at = await setUp();
        const { businessId, locations } = at;
        const elsewhere = await seedBusiness(database, { owner: funmi });
        await seedManager(database, {
          businessId: elsewhere.businessId,
          userId: TOBI.userId,
        });
        for (const target of [
          LINK,
          byEmail('kemi@example.com'),
          { kind: 'user', handle: 'ada' },
        ])
          // Two hours ago, so the three codes an hour leave room for one more.
          await inviteOwner(database, sealing, {
            userId: TOBI.userId,
            businessId,
            target,
            now: new Date(Date.now() - 2 * HOUR),
          });
        const keep = [];
        const invite = async (userId, input) =>
          keep.push(
            (await inviteToBusiness(db, sealing, userId, businessId, input)).id,
          );
        await invite(TOBI.userId, {
          kind: 'staff',
          locationId: locations[0].id,
          target: LINK,
        });
        await invite(TOBI.userId, {
          kind: 'manager',
          role: 'location_manager',
          locationId: locations[0].id,
          target: byEmail('manager@example.com'),
        });
        keep.push(
          (await inviteAs(funmi, businessId, byEmail('dayo@example.com'))).id,
        );
        const other = await inviteAs(TOBI.userId, elsewhere.businessId, LINK);
        await end(at);
        // Deleting the account ends their seat at the other business too.
        if (how !== 'deleting their account') keep.push(other.id);
        assert.deepEqual(await open(), keep.sort());
      },
    );

  await t.test(
    'deleting the account of a business still being checked cancels them too',
    async () => {
      const { businessId, seat } = await setUp('pending');
      await q(
        `UPDATE business_managers SET removed_at = now() WHERE id <> $1`,
        [seat],
      );
      const link = await inviteAs(TOBI.userId, businessId, LINK);
      await deleteAccount(db, { userId: TOBI.userId, sealing });
      await refusedWith(
        accept(ADA.userId, joinCode(link)),
        'INVITATION_INVALID',
      );
    },
  );

  await t.test(
    'accepted or made while the seat is ending: neither makes an owner',
    async () => {
      const at = await setUp();
      const { businessId } = at;
      const kemi = await person('kemi@example.com');
      const link = await inviteAs(TOBI.userId, businessId, LINK);
      const target = byEmail('dayo@example.com');
      const { code } = await ownerInviteCode(database, sealing, {
        userId: TOBI.userId,
        businessId,
        target,
      });
      // The seat has ended, but not yet committed, until `commit`.
      let commit;
      let ended;
      const committed = new Promise((resolve) => (commit = resolve));
      const done = new Promise((resolve) => (ended = resolve));
      const removing = db.transaction(async (tx) => {
        await remove(tx, at);
        ended();
        await committed;
      });
      await Promise.race([done, removing]);
      const late = Promise.allSettled([
        accept(kemi, joinCode(link)),
        inviteToBusiness(
          db,
          sealing,
          TOBI.userId,
          businessId,
          { kind: 'manager', role: 'owner', target, emailCode: code },
          new Date(),
          { secret: SECRET },
        ),
      ]);
      try {
        // Both have begun, and wait for the removal to commit.
        await waiting(2);
      } finally {
        commit();
      }
      await removing;
      assert.deepEqual(
        (await late).map((result) => result.reason?.code),
        ['INVITATION_INVALID', 'NOT_A_MANAGER'],
      );
      assert.equal(await owners(businessId), 1);
      assert.deepEqual(await open(), []);
    },
  );

  await t.test(
    'accepted just before the seat ends: both finish, and the new owner stays',
    async () => {
      const { businessId, seat } = await setUp();
      const kemi = await person('kemi@example.com');
      const link = await inviteAs(TOBI.userId, businessId, LINK);
      const holder = await database.pool.connect();
      let both;
      try {
        // The accept is first in line for the invitation, the step-down behind it.
        await holder.query('BEGIN');
        await holder.query(
          'SELECT 1 FROM business_invitations WHERE id = $1 FOR UPDATE',
          [link.id],
        );
        const accepting = accept(kemi, joinCode(link));
        accepting.catch(() => undefined);
        await waiting(1);
        both = Promise.all([
          accepting,
          removeManager(db, sealing, TOBI.userId, businessId, seat),
        ]);
        both.catch(() => undefined);
        await waiting(2);
      } finally {
        await holder.query('COMMIT');
        holder.release();
      }
      await both;
      assert.equal(await owners(businessId), 2);
      const [row] = await listBusinessInvitations(db, funmi, businessId);
      assert.equal(row.state, 'accepted');
    },
  );
});
