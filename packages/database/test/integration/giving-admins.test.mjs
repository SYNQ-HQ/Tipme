import assert from 'node:assert/strict';
import { createHash, randomUUID } from 'node:crypto';
import { test } from 'node:test';
import {
  DEMO_PROFILES,
  acceptGivingInvitation,
  declineGivingInvitation,
  givingSeatOf,
  inviteGivingAdmin,
  listGivingAdmins,
  listGivingInvitations,
  mailSealing,
  openSecret,
  organisationDetail,
  registerOrganisation,
  removeGivingAdmin,
  revokeGivingInvitation,
  setMayWithdraw,
} from '../../dist/index.js';
import { useDatabase } from './helpers.mjs';

// TipMe Giving, Task 4 (spec §3, §7): admins join by invitation (email or one-time link). Free is
// the owner plus one HQ admin; Pro allows 25 non-owner admins (ruling G-R3, provisional) and the
// Finance, Viewer and branch-admin roles. Removed and lapse-suspended seats never count (G-R12).

const sealing = mailSealing(Buffer.alloc(32, 7));
const [ADA, TOBI] = DEMO_PROFILES;
const sha256 = (value) => createHash('sha256').update(value).digest('hex');
const codeOf = (link) => link.split('#join=')[1];
const errorOf = async (promise) => {
  try {
    await promise;
  } catch (error) {
    return error.code;
  }
  return 'resolved';
};

const registration = (overrides = {}) => ({
  name: 'Grace Assembly',
  slug: `grace-${randomUUID().slice(0, 8)}`,
  type: 'church',
  contactName: 'Test Contact',
  contactEmail: 'contact@example.com',
  contactPhone: '+234 800 000 0000',
  ...overrides,
});
const byLink = (role = 'hq_admin', extra = {}) => ({
  role,
  ...extra,
  target: { kind: 'link' },
});

test('giving admins and invitations', async (t) => {
  const database = await useDatabase(t);
  const q = (text, values) =>
    database.pool.query(text, values).then((result) => result.rows);
  /** Another TipMe account, optionally with a proven email and a page name. */
  const person = async ({ email = null, verified = true, name } = {}) => {
    const userId = randomUUID();
    await q(
      `INSERT INTO users (id, phone_e164, email, email_verified_at) VALUES ($1, $2, $3, $4)`,
      [
        userId,
        `+23481${String(Math.floor(Math.random() * 1e8)).padStart(8, '0')}`,
        email,
        email && verified ? new Date() : null,
      ],
    );
    if (name) {
      const handle = `p${randomUUID().replaceAll('-', '').slice(0, 12)}`;
      await q(
        `INSERT INTO profiles (id, user_id, handle, handle_lower, display_name) VALUES ($1, $2, $3, $3, $4)`,
        [randomUUID(), userId, handle, name],
      );
    }
    return userId;
  };
  const setUp = async () => {
    await database.fresh();
    await q(
      `UPDATE users SET email = 'ada@example.com', email_verified_at = now() WHERE id = $1`,
      [ADA.userId],
    );
    const org = await registerOrganisation(
      database.db,
      ADA.userId,
      registration(),
    );
    return org.id;
  };
  const makePro = (id, { branchesOn = false } = {}) =>
    q(
      `UPDATE giving_organisations SET plan = 'pro', branches_on = $2 WHERE id = $1`,
      [id, branchesOn],
    );
  const addAdmin = async (organisationId, userId, role, extra = {}) => {
    const id = randomUUID();
    await q(
      `INSERT INTO giving_admins (id, organisation_id, user_id, role, branch_id, removed_at, lapse_suspended_at)
       VALUES ($1, $2, $3, $4, $5, $6, $7)`,
      [
        id,
        organisationId,
        userId,
        role,
        extra.branchId ?? null,
        extra.removedAt ?? null,
        extra.suspendedAt ?? null,
      ],
    );
    return id;
  };
  const addBranch = async (organisationId, { closed = false } = {}) => {
    const id = randomUUID();
    await q(
      `INSERT INTO giving_branches (id, organisation_id, slug, name, city, closed_at)
       VALUES ($1, $2, $3, 'Ikeja', 'Lagos', $4)`,
      [id, organisationId, `b-${id.slice(0, 8)}`, closed ? new Date() : null],
    );
    return id;
  };
  const audit = (organisationId) =>
    q(
      `SELECT action, actor_user_id, subject_id FROM giving_audit_events
        WHERE organisation_id = $1 AND action LIKE 'admin.%' ORDER BY created_at, id`,
      [organisationId],
    );

  await t.test(
    'Free: the owner invites one HQ admin by link; only the code’s sha256 is kept, and the invite is audited',
    async () => {
      const id = await setUp();
      const created = await inviteGivingAdmin(
        database.db,
        sealing,
        ADA.userId,
        id,
        byLink(),
      );
      assert.match(created.link, /^\/dashboard\/giving#join=[A-Z2-7]{16}$/);
      const code = codeOf(created.link);
      const rows = await q(`SELECT * FROM giving_invitations`);
      assert.equal(rows.length, 1);
      assert.equal(rows[0].id, created.invitationId);
      assert.equal(rows[0].code_sha256, sha256(code));
      assert.equal(rows[0].role, 'hq_admin');
      assert.equal(rows[0].target, 'link');
      assert.ok(
        !JSON.stringify(rows[0]).includes(code),
        'the code itself is stored nowhere',
      );
      // A link invitation sends no email.
      assert.equal((await q(`SELECT 1 FROM mail_messages`)).length, 0);
      assert.deepEqual(await audit(id), [
        {
          action: 'admin.invite',
          actor_user_id: ADA.userId,
          subject_id: created.invitationId,
        },
      ]);
    },
  );

  await t.test(
    'Free: a second open invitation, or one once the admin joined, is GIVING_ADMIN_LIMIT',
    async () => {
      const id = await setUp();
      const first = await inviteGivingAdmin(
        database.db,
        sealing,
        ADA.userId,
        id,
        byLink(),
      );
      assert.equal(
        await errorOf(
          inviteGivingAdmin(database.db, sealing, ADA.userId, id, byLink()),
        ),
        'GIVING_ADMIN_LIMIT',
      );
      await acceptGivingInvitation(
        database.db,
        TOBI.userId,
        codeOf(first.link),
      );
      assert.equal(
        await errorOf(
          inviteGivingAdmin(database.db, sealing, ADA.userId, id, byLink()),
        ),
        'GIVING_ADMIN_LIMIT',
      );
      // Removing the admin frees the seat again.
      const [tobiSeat] = await q(
        `SELECT id FROM giving_admins WHERE user_id = $1`,
        [TOBI.userId],
      );
      await removeGivingAdmin(database.db, ADA.userId, id, tobiSeat.id);
      await inviteGivingAdmin(database.db, sealing, ADA.userId, id, byLink());
    },
  );

  await t.test(
    'Free: an expired, revoked or declined invitation frees the seat; removed and lapse-suspended admins never count (G-R12)',
    async () => {
      const id = await setUp();
      await addAdmin(id, TOBI.userId, 'hq_admin', { removedAt: new Date() });
      await addAdmin(id, await person(), 'hq_admin', {
        suspendedAt: new Date(),
      });
      const a = await inviteGivingAdmin(
        database.db,
        sealing,
        ADA.userId,
        id,
        byLink(),
      );
      await q(
        `UPDATE giving_invitations SET expires_at = now() - interval '1 minute' WHERE id = $1`,
        [a.invitationId],
      );
      const b = await inviteGivingAdmin(
        database.db,
        sealing,
        ADA.userId,
        id,
        byLink(),
      );
      await revokeGivingInvitation(database.db, ADA.userId, id, b.invitationId);
      const c = await inviteGivingAdmin(
        database.db,
        sealing,
        ADA.userId,
        id,
        byLink(),
      );
      await declineGivingInvitation(
        database.db,
        await person(),
        codeOf(c.link),
      );
      await inviteGivingAdmin(database.db, sealing, ADA.userId, id, byLink());
    },
  );

  await t.test(
    'Free: Finance, Viewer and branch admins are GIVING_PRO_REQUIRED',
    async () => {
      const id = await setUp();
      const branchId = await addBranch(id);
      for (const input of [
        byLink('finance'),
        byLink('viewer'),
        byLink('branch_admin', { branchId }),
      ])
        assert.equal(
          await errorOf(
            inviteGivingAdmin(database.db, sealing, ADA.userId, id, input),
          ),
          'GIVING_PRO_REQUIRED',
          input.role,
        );
      assert.equal((await q(`SELECT 1 FROM giving_invitations`)).length, 0);
    },
  );

  await t.test(
    'Pro: 25 non-owner admins (G-R3), the 26th is GIVING_ADMIN_LIMIT, open invitations included',
    async () => {
      const id = await setUp();
      await makePro(id);
      for (let n = 0; n < 23; n += 1)
        await addAdmin(id, await person(), n % 2 ? 'viewer' : 'finance');
      // Neither counts.
      await addAdmin(id, await person(), 'hq_admin', { removedAt: new Date() });
      await addAdmin(id, await person(), 'viewer', {
        suspendedAt: new Date(),
      });
      await inviteGivingAdmin(
        database.db,
        sealing,
        ADA.userId,
        id,
        byLink('finance'),
      );
      const last = await inviteGivingAdmin(
        database.db,
        sealing,
        ADA.userId,
        id,
        byLink('viewer'),
      );
      assert.equal(
        await errorOf(
          inviteGivingAdmin(database.db, sealing, ADA.userId, id, byLink()),
        ),
        'GIVING_ADMIN_LIMIT',
      );
      await acceptGivingInvitation(
        database.db,
        await person(),
        codeOf(last.link),
      );
      const open = await q(
        `SELECT count(*)::int AS n FROM giving_admins
          WHERE organisation_id = $1 AND role <> 'owner' AND removed_at IS NULL AND lapse_suspended_at IS NULL`,
        [id],
      );
      assert.equal(open[0].n, 24);
      assert.equal(
        await errorOf(
          inviteGivingAdmin(database.db, sealing, ADA.userId, id, byLink()),
        ),
        'GIVING_ADMIN_LIMIT',
      );
    },
  );

  await t.test(
    'only roles that manage branches and admins invite: a branch admin, Finance, Viewer or stranger is refused as an unknown organisation',
    async () => {
      const id = await setUp();
      await makePro(id, { branchesOn: true });
      const branchId = await addBranch(id);
      const branchAdmin = await person();
      await addAdmin(id, branchAdmin, 'branch_admin', { branchId });
      const finance = await person();
      await addAdmin(id, finance, 'finance');
      const viewer = await person();
      await addAdmin(id, viewer, 'viewer');
      for (const userId of [branchAdmin, finance, viewer, TOBI.userId]) {
        for (const input of [
          byLink('viewer'),
          byLink('branch_admin', { branchId }),
        ])
          assert.equal(
            await errorOf(
              inviteGivingAdmin(database.db, sealing, userId, id, input),
            ),
            'NOT_A_GIVING_ADMIN',
          );
        assert.equal(
          await errorOf(listGivingAdmins(database.db, userId, id)),
          'NOT_A_GIVING_ADMIN',
        );
      }
      // An HQ admin may.
      const hq = await person();
      await addAdmin(id, hq, 'hq_admin');
      await inviteGivingAdmin(database.db, sealing, hq, id, byLink('viewer'));
    },
  );

  await t.test(
    'another organisation’s owner can’t list, invite, revoke or remove here (IDOR)',
    async () => {
      const id = await setUp();
      await q(
        `UPDATE users SET email = 'tobi@example.com', email_verified_at = now() WHERE id = $1`,
        [TOBI.userId],
      );
      const other = await registerOrganisation(
        database.db,
        TOBI.userId,
        registration(),
      );
      const hq = await person();
      const hqSeat = await addAdmin(id, hq, 'hq_admin');
      const invitation = await inviteGivingAdmin(
        database.db,
        sealing,
        ADA.userId,
        id,
        byLink('hq_admin'),
      ).catch(() => null);
      assert.equal(invitation, null, 'Free is full with the HQ admin');
      await makePro(id);
      const open = await inviteGivingAdmin(
        database.db,
        sealing,
        ADA.userId,
        id,
        byLink('viewer'),
      );
      const refusals = [
        () => listGivingAdmins(database.db, TOBI.userId, id),
        () => listGivingInvitations(database.db, TOBI.userId, id),
        () =>
          inviteGivingAdmin(database.db, sealing, TOBI.userId, id, byLink()),
        () =>
          revokeGivingInvitation(
            database.db,
            TOBI.userId,
            id,
            open.invitationId,
          ),
        () => removeGivingAdmin(database.db, TOBI.userId, id, hqSeat),
        // Their own organisation, with this one's admin id: an unknown seat.
        () => removeGivingAdmin(database.db, TOBI.userId, other.id, hqSeat),
      ];
      for (const refusal of refusals)
        assert.equal(await errorOf(refusal()), 'NOT_A_GIVING_ADMIN');
      // ... and this one's invitation id: an unknown invitation.
      assert.equal(
        await errorOf(
          revokeGivingInvitation(
            database.db,
            TOBI.userId,
            other.id,
            open.invitationId,
          ),
        ),
        'INVITATION_INVALID',
      );
      // A branch of another organisation can't be named either.
      await makePro(other.id, { branchesOn: true });
      const foreignBranch = await addBranch(id);
      assert.equal(
        await errorOf(
          inviteGivingAdmin(
            database.db,
            sealing,
            TOBI.userId,
            other.id,
            byLink('branch_admin', { branchId: foreignBranch }),
          ),
        ),
        'NOT_A_GIVING_ADMIN',
      );
      // Nothing changed.
      assert.equal(
        (
          await q(`SELECT removed_at FROM giving_admins WHERE id = $1`, [
            hqSeat,
          ])
        )[0].removed_at,
        null,
      );
      assert.equal(
        (
          await q(`SELECT revoked_at FROM giving_invitations WHERE id = $1`, [
            open.invitationId,
          ])
        )[0].revoked_at,
        null,
      );
    },
  );

  await t.test(
    'accepting one code three times at once makes one admin; the others are ALREADY_A_MEMBER',
    async () => {
      const id = await setUp();
      const { link } = await inviteGivingAdmin(
        database.db,
        sealing,
        ADA.userId,
        id,
        byLink(),
      );
      const outcomes = await Promise.allSettled([
        acceptGivingInvitation(database.db, TOBI.userId, codeOf(link)),
        acceptGivingInvitation(database.db, TOBI.userId, codeOf(link)),
        acceptGivingInvitation(database.db, TOBI.userId, codeOf(link)),
      ]);
      const done = outcomes.filter((o) => o.status === 'fulfilled');
      assert.equal(done.length, 1);
      assert.deepEqual(done[0].value, { organisationId: id, role: 'hq_admin' });
      for (const o of outcomes.filter((o) => o.status === 'rejected'))
        assert.equal(o.reason.code, 'ALREADY_A_MEMBER');
      const admins = await q(
        `SELECT user_id, role, added_by FROM giving_admins WHERE organisation_id = $1 AND role <> 'owner'`,
        [id],
      );
      assert.deepEqual(admins, [
        { user_id: TOBI.userId, role: 'hq_admin', added_by: ADA.userId },
      ]);
      const [row] = await q(
        `SELECT accepted_by FROM giving_invitations WHERE organisation_id = $1`,
        [id],
      );
      assert.equal(row.accepted_by, TOBI.userId);
      const seat = await givingSeatOf(database.db, TOBI.userId, id);
      assert.equal(seat.role, 'hq_admin');
      const actions = (await audit(id)).map((e) => [e.action, e.actor_user_id]);
      assert.deepEqual(actions, [
        ['admin.invite', ADA.userId],
        ['admin.join', TOBI.userId],
      ]);
      // Someone else with the used link: invalid.
      assert.equal(
        await errorOf(
          acceptGivingInvitation(database.db, await person(), codeOf(link)),
        ),
        'INVITATION_INVALID',
      );
    },
  );

  await t.test(
    'an expired, revoked, declined or unknown code is INVITATION_INVALID',
    async () => {
      const id = await setUp();
      await makePro(id);
      const invite = () =>
        inviteGivingAdmin(
          database.db,
          sealing,
          ADA.userId,
          id,
          byLink('viewer'),
        );
      const expired = await invite();
      await q(
        `UPDATE giving_invitations SET expires_at = now() - interval '1 second' WHERE id = $1`,
        [expired.invitationId],
      );
      const revoked = await invite();
      await revokeGivingInvitation(
        database.db,
        ADA.userId,
        id,
        revoked.invitationId,
      );
      const declined = await invite();
      await declineGivingInvitation(
        database.db,
        TOBI.userId,
        codeOf(declined.link),
      );
      for (const code of [
        codeOf(expired.link),
        codeOf(revoked.link),
        codeOf(declined.link),
        'AAAAAAAAAAAAAAAA',
      ]) {
        assert.equal(
          await errorOf(acceptGivingInvitation(database.db, TOBI.userId, code)),
          'INVITATION_INVALID',
          code,
        );
        assert.equal(
          await errorOf(
            declineGivingInvitation(database.db, TOBI.userId, code),
          ),
          'INVITATION_INVALID',
          code,
        );
      }
      // Revoking twice, or an unknown id, is also invalid.
      assert.equal(
        await errorOf(
          revokeGivingInvitation(
            database.db,
            ADA.userId,
            id,
            revoked.invitationId,
          ),
        ),
        'INVITATION_INVALID',
      );
      assert.equal(
        (
          await q(`SELECT 1 FROM giving_admins WHERE user_id = $1`, [
            TOBI.userId,
          ])
        ).length,
        0,
      );
    },
  );

  await t.test(
    'an email invitation: sealed mail with the organisation’s name and a personal link, accepted only by that proven address',
    async () => {
      const id = await setUp();
      const kemi = await person({
        email: 'Kemi@Example.com',
        name: 'Kemi Bello',
      });
      const unproven = await person({
        email: 'kemi@example.com',
        verified: false,
      });
      const created = await inviteGivingAdmin(
        database.db,
        sealing,
        ADA.userId,
        id,
        {
          role: 'hq_admin',
          target: { kind: 'email', email: 'kemi@example.com' },
        },
      );
      assert.equal(created.link, null, 'an email invitation shows no link');
      const [mail] = await q(
        `SELECT type, data_sealed, user_id, dedupe_key, to_sealed FROM mail_messages`,
      );
      assert.equal(mail.type, 'giving_admin_invitation');
      assert.equal(mail.user_id, kemi);
      assert.equal(
        mail.dedupe_key,
        `giving_admin_invitation.${created.invitationId}`,
      );
      const data = JSON.parse(openSecret(sealing.key, mail.data_sealed));
      assert.equal(data.organisationName, 'Grace Assembly');
      assert.equal(data.roleWords, 'an HQ admin');
      // INVITATION_DAYS (@tipme/domain), not words fixed in the template.
      assert.equal(data.validDays, 7);
      assert.match(data.link, /^\/dashboard\/giving#join=[A-Z2-7]{16}$/);
      const code = codeOf(data.link);
      const [row] = await q(
        `SELECT email_lower, code_sha256 FROM giving_invitations`,
      );
      assert.deepEqual(row, {
        email_lower: 'kemi@example.com',
        code_sha256: sha256(code),
      });
      // The same open invitation again is not sent twice.
      const again = await inviteGivingAdmin(
        database.db,
        sealing,
        ADA.userId,
        id,
        {
          role: 'hq_admin',
          target: { kind: 'email', email: 'kemi@example.com' },
        },
      );
      assert.deepEqual(again, {
        invitationId: created.invitationId,
        link: null,
      });
      assert.equal((await q(`SELECT 1 FROM mail_messages`)).length, 1);
      // Someone else, or the same address unproven, gets the one answer.
      for (const userId of [TOBI.userId, unproven])
        assert.equal(
          await errorOf(acceptGivingInvitation(database.db, userId, code)),
          'INVITATION_INVALID',
        );
      assert.deepEqual(await acceptGivingInvitation(database.db, kemi, code), {
        organisationId: id,
        role: 'hq_admin',
      });
    },
  );

  await t.test(
    'Pro with branches on: a branch admin is invited to an open branch of this organisation only',
    async () => {
      const id = await setUp();
      await makePro(id);
      const branchId = await addBranch(id);
      const closed = await addBranch(id, { closed: true });
      // Branches off: no branch admin yet.
      assert.equal(
        await errorOf(
          inviteGivingAdmin(
            database.db,
            sealing,
            ADA.userId,
            id,
            byLink('branch_admin', { branchId }),
          ),
        ),
        'GIVING_BRANCH_UNAVAILABLE',
      );
      await makePro(id, { branchesOn: true });
      assert.equal(
        await errorOf(
          inviteGivingAdmin(
            database.db,
            sealing,
            ADA.userId,
            id,
            byLink('branch_admin', { branchId: closed }),
          ),
        ),
        'GIVING_BRANCH_UNAVAILABLE',
      );
      // A branch only for a branch admin, and a branch admin always with one.
      for (const input of [
        byLink('branch_admin'),
        byLink('hq_admin', { branchId }),
      ])
        assert.equal(
          await errorOf(
            inviteGivingAdmin(database.db, sealing, ADA.userId, id, input),
          ),
          'INVALID_INPUT',
        );
      const { link } = await inviteGivingAdmin(
        database.db,
        sealing,
        ADA.userId,
        id,
        byLink('branch_admin', { branchId }),
      );
      await acceptGivingInvitation(database.db, TOBI.userId, codeOf(link));
      const seat = await givingSeatOf(database.db, TOBI.userId, id);
      assert.deepEqual([seat.role, seat.branchId], ['branch_admin', branchId]);
    },
  );

  await t.test(
    'accepting re-checks the plan: a Pro role on an organisation now Free is GIVING_PRO_REQUIRED and the invitation stays open',
    async () => {
      const id = await setUp();
      await makePro(id);
      const { link, invitationId } = await inviteGivingAdmin(
        database.db,
        sealing,
        ADA.userId,
        id,
        byLink('finance'),
      );
      await q(`UPDATE giving_organisations SET plan = 'free' WHERE id = $1`, [
        id,
      ]);
      assert.equal(
        await errorOf(
          acceptGivingInvitation(database.db, TOBI.userId, codeOf(link)),
        ),
        'GIVING_PRO_REQUIRED',
      );
      const [row] = await q(
        `SELECT accepted_at FROM giving_invitations WHERE id = $1`,
        [invitationId],
      );
      assert.equal(row.accepted_at, null);
    },
  );

  await t.test(
    'removing: the owner is GIVING_OWNER_REQUIRED; an admin’s row stays with removed_at, admin.remove is written and access ends',
    async () => {
      const id = await setUp();
      await makePro(id);
      const [owner] = await q(
        `SELECT id FROM giving_admins WHERE organisation_id = $1 AND role = 'owner'`,
        [id],
      );
      const hq = await person();
      await addAdmin(id, hq, 'hq_admin');
      const viewer = await person();
      const viewerSeat = await addAdmin(id, viewer, 'viewer');
      const tobiSeat = await addAdmin(id, TOBI.userId, 'finance');
      for (const userId of [ADA.userId, hq])
        assert.equal(
          await errorOf(removeGivingAdmin(database.db, userId, id, owner.id)),
          'GIVING_OWNER_REQUIRED',
        );
      // A Viewer can't remove anyone.
      assert.equal(
        await errorOf(removeGivingAdmin(database.db, viewer, id, tobiSeat)),
        'NOT_A_GIVING_ADMIN',
      );
      // An unknown seat, or a bad id.
      for (const adminId of [randomUUID(), 'nope'])
        assert.equal(
          await errorOf(
            removeGivingAdmin(database.db, ADA.userId, id, adminId),
          ),
          'NOT_A_GIVING_ADMIN',
        );
      await removeGivingAdmin(database.db, hq, id, tobiSeat);
      const [row] = await q(
        `SELECT removed_at, role FROM giving_admins WHERE id = $1`,
        [tobiSeat],
      );
      assert.ok(row.removed_at, 'the row is kept, with removed_at');
      assert.equal(row.role, 'finance');
      assert.deepEqual(await audit(id), [
        { action: 'admin.remove', actor_user_id: hq, subject_id: tobiSeat },
      ]);
      assert.equal(
        await errorOf(givingSeatOf(database.db, TOBI.userId, id)),
        'NOT_A_GIVING_ADMIN',
      );
      // Removing again is the unknown seat's answer.
      assert.equal(
        await errorOf(removeGivingAdmin(database.db, ADA.userId, id, tobiSeat)),
        'NOT_A_GIVING_ADMIN',
      );
      // Removed, the person can be invited and join again.
      const { link } = await inviteGivingAdmin(
        database.db,
        sealing,
        ADA.userId,
        id,
        byLink('viewer'),
      );
      await acceptGivingInvitation(database.db, TOBI.userId, codeOf(link));
      assert.equal(
        (await givingSeatOf(database.db, TOBI.userId, id)).role,
        'viewer',
      );
      void viewerSeat;
    },
  );

  await t.test(
    'the admin list: owner first, open seats only (lapse-paused ones last, marked), names from pages never contacts',
    async () => {
      const id = await setUp();
      await makePro(id);
      const kemi = await person({
        email: 'kemi@example.com',
        name: 'Kemi Bello',
      });
      const kemiSeat = await addAdmin(id, kemi, 'finance');
      const plain = await person({ email: 'plain@example.com' });
      await addAdmin(id, plain, 'viewer');
      await addAdmin(id, await person({ name: 'Gone' }), 'viewer', {
        removedAt: new Date(),
      });
      await addAdmin(id, await person({ name: 'Paused' }), 'viewer', {
        suspendedAt: new Date(),
      });
      const rows = await listGivingAdmins(database.db, ADA.userId, id);
      assert.deepEqual(
        rows.map((r) => [r.role, r.name, r.you, r.paused ?? false]),
        [
          ['owner', 'Ada Okafor', true, false],
          ['finance', 'Kemi Bello', false, false],
          ['viewer', 'A TipMe user', false, false],
          // Task 14 fix 1: a seat a Pro lapse paused is listed, so the owner can remove it.
          ['viewer', 'Paused', false, true],
        ],
      );
      assert.equal(rows[1].adminId, kemiSeat);
      assert.ok(!JSON.stringify(rows).match(/@example|\+234/));
      // Invitations: open ones, with the address the organisation typed.
      await inviteGivingAdmin(database.db, sealing, ADA.userId, id, {
        role: 'viewer',
        target: { kind: 'email', email: 'new@example.com' },
      });
      const invitations = await listGivingInvitations(
        database.db,
        ADA.userId,
        id,
      );
      assert.deepEqual(
        invitations.map((i) => [i.role, i.target, i.email, i.state]),
        [['viewer', 'email', 'new@example.com', 'open']],
      );
    },
  );

  await t.test(
    'contact details are profile data: the owner and HQ admins see them; branch admins, Finance and Viewers don’t',
    async () => {
      const id = await setUp();
      await makePro(id, { branchesOn: true });
      const branchId = await addBranch(id);
      const seats = {
        hq_admin: await person(),
        branch_admin: await person(),
        finance: await person(),
        viewer: await person(),
      };
      for (const [role, userId] of Object.entries(seats))
        await addAdmin(
          id,
          userId,
          role,
          role === 'branch_admin' ? { branchId } : {},
        );
      const expected = {
        name: 'Test Contact',
        email: 'contact@example.com',
        phone: '+234 800 000 0000',
      };
      assert.deepEqual(
        (await organisationDetail(database.db, ADA.userId, id)).contact,
        expected,
      );
      assert.deepEqual(
        (await organisationDetail(database.db, seats.hq_admin, id)).contact,
        expected,
      );
      for (const role of ['branch_admin', 'finance', 'viewer'])
        assert.equal(
          (await organisationDetail(database.db, seats[role], id)).contact,
          null,
          role,
        );
    },
  );

  await t.test(
    'a suspended organisation invites nobody, and its open invitations can’t be answered; revoke and remove still work',
    async () => {
      const id = await setUp();
      await makePro(id);
      const hqSeat = await addAdmin(id, await person(), 'hq_admin');
      const open = await inviteGivingAdmin(
        database.db,
        sealing,
        ADA.userId,
        id,
        byLink('viewer'),
      );
      const other = await inviteGivingAdmin(
        database.db,
        sealing,
        ADA.userId,
        id,
        byLink('finance'),
      );
      await q(
        `UPDATE giving_organisations SET status = 'suspended', verified_at = now(), suspended_at = now(), suspended_reason = 'Test suspension' WHERE id = $1`,
        [id],
      );
      assert.equal(
        await errorOf(
          inviteGivingAdmin(database.db, sealing, ADA.userId, id, byLink()),
        ),
        'GIVING_ORGANISATION_SUSPENDED',
      );
      for (const answer of [acceptGivingInvitation, declineGivingInvitation])
        assert.equal(
          await errorOf(answer(database.db, TOBI.userId, codeOf(open.link))),
          'INVITATION_INVALID',
        );
      await revokeGivingInvitation(
        database.db,
        ADA.userId,
        id,
        other.invitationId,
      );
      await removeGivingAdmin(database.db, ADA.userId, id, hqSeat);
      // Restored, the open invitation works again.
      await q(
        `UPDATE giving_organisations SET status = 'verified', suspended_at = NULL, suspended_reason = NULL WHERE id = $1`,
        [id],
      );
      await acceptGivingInvitation(database.db, TOBI.userId, codeOf(open.link));
    },
  );

  await t.test(
    'a removed admin reopening the link they joined with gets INVITATION_INVALID, not ALREADY_A_MEMBER',
    async () => {
      const id = await setUp();
      const { link } = await inviteGivingAdmin(
        database.db,
        sealing,
        ADA.userId,
        id,
        byLink(),
      );
      await acceptGivingInvitation(database.db, TOBI.userId, codeOf(link));
      const [seat] = await q(
        `SELECT id FROM giving_admins WHERE user_id = $1 AND organisation_id = $2`,
        [TOBI.userId, id],
      );
      await removeGivingAdmin(database.db, ADA.userId, id, seat.id);
      assert.equal(
        await errorOf(
          acceptGivingInvitation(database.db, TOBI.userId, codeOf(link)),
        ),
        'INVITATION_INVALID',
      );
    },
  );

  await t.test(
    'removing an HQ admin withdraws the open invitations they sent; others’ stay open',
    async () => {
      const id = await setUp();
      await makePro(id);
      const hq = await person();
      const hqSeat = await addAdmin(id, hq, 'hq_admin');
      const theirs = await inviteGivingAdmin(
        database.db,
        sealing,
        hq,
        id,
        byLink('viewer'),
      );
      const theirEmail = await inviteGivingAdmin(database.db, sealing, hq, id, {
        role: 'finance',
        target: { kind: 'email', email: 'later@example.com' },
      });
      const owners = await inviteGivingAdmin(
        database.db,
        sealing,
        ADA.userId,
        id,
        byLink('viewer'),
      );
      // Already answered: left as it was.
      const answered = await inviteGivingAdmin(
        database.db,
        sealing,
        hq,
        id,
        byLink('viewer'),
      );
      await declineGivingInvitation(
        database.db,
        TOBI.userId,
        codeOf(answered.link),
      );
      await removeGivingAdmin(database.db, ADA.userId, id, hqSeat);
      const states = Object.fromEntries(
        (await listGivingInvitations(database.db, ADA.userId, id)).map((i) => [
          i.id,
          i.state,
        ]),
      );
      assert.deepEqual(states, {
        [theirs.invitationId]: 'revoked',
        [theirEmail.invitationId]: 'revoked',
        [owners.invitationId]: 'open',
        [answered.invitationId]: 'declined',
      });
      assert.equal(
        await errorOf(
          acceptGivingInvitation(database.db, TOBI.userId, codeOf(theirs.link)),
        ),
        'INVITATION_INVALID',
      );
    },
  );
  await t.test(
    'only the owner allows an HQ admin to withdraw, audited once per change, shown in the list',
    async () => {
      const id = await setUp();
      const hq = await person({ name: 'Tobi Adeyemi' });
      const hqSeat = await addAdmin(id, hq, 'hq_admin');
      const finance = await person();
      await makePro(id);
      await addAdmin(id, finance, 'finance');
      const may = (user, adminId, mayWithdraw) =>
        setMayWithdraw(database.db, {
          organisationId: id,
          ownerUserId: user,
          adminId,
          mayWithdraw,
        });
      const flag = async () =>
        (await listGivingAdmins(database.db, ADA.userId, id)).find(
          (row) => row.adminId === hqSeat,
        ).mayWithdraw;
      assert.equal(await flag(), false);
      // The HQ admin can't allow themselves; the code is the owner's answer.
      assert.equal(
        await errorOf(may(hq, hqSeat, true)),
        'GIVING_OWNER_REQUIRED',
      );
      assert.equal(await flag(), false);
      await may(ADA.userId, hqSeat, true);
      assert.equal(await flag(), true);
      // The same answer again changes nothing and writes nothing more.
      await may(ADA.userId, hqSeat, true);
      await may(ADA.userId, hqSeat, false);
      assert.equal(await flag(), false);
      const rows = await q(
        `SELECT action, actor_user_id, subject_id FROM giving_audit_events
          WHERE organisation_id = $1 AND action = 'giving.may_withdraw_changed' ORDER BY created_at, id`,
        [id],
      );
      assert.deepEqual(
        rows.map((row) => [row.actor_user_id, row.subject_id]),
        [
          [ADA.userId, hqSeat],
          [ADA.userId, hqSeat],
        ],
      );
    },
  );

  await t.test(
    'a branch admin, Finance or the owner can’t be allowed',
    async () => {
      const id = await setUp();
      await makePro(id, { branchesOn: true });
      const branch = await addBranch(id);
      const branchAdmin = await addAdmin(id, await person(), 'branch_admin', {
        branchId: branch,
      });
      const finance = await addAdmin(id, await person(), 'finance');
      const [{ id: ownerSeat }] = await q(
        `SELECT id FROM giving_admins WHERE organisation_id = $1 AND role = 'owner'`,
        [id],
      );
      for (const adminId of [branchAdmin, finance, ownerSeat])
        assert.equal(
          await errorOf(
            setMayWithdraw(database.db, {
              organisationId: id,
              ownerUserId: ADA.userId,
              adminId,
              mayWithdraw: true,
            }),
          ),
          'INVALID_INPUT',
        );
      assert.equal(
        await errorOf(
          setMayWithdraw(database.db, {
            organisationId: id,
            ownerUserId: ADA.userId,
            adminId: randomUUID(),
            mayWithdraw: true,
          }),
        ),
        'NOT_A_GIVING_ADMIN',
      );
      const [{ n }] = await q(
        `SELECT count(*)::int AS n FROM giving_admins WHERE organisation_id = $1 AND may_withdraw`,
        [id],
      );
      assert.equal(n, 0);
    },
  );

  await t.test(
    'removing the admin clears it, a role change away from HQ admin is refused while allowed, and a new seat starts without it',
    async () => {
      const id = await setUp();
      const hq = await person({ name: 'Tobi Adeyemi' });
      const hqSeat = await addAdmin(id, hq, 'hq_admin');
      await setMayWithdraw(database.db, {
        organisationId: id,
        ownerUserId: ADA.userId,
        adminId: hqSeat,
        mayWithdraw: true,
      });
      // The table never lets a seat that isn't an HQ admin hold it.
      await assert.rejects(
        q(`UPDATE giving_admins SET role = 'finance' WHERE id = $1`, [hqSeat]),
        /giving_admins_may_withdraw/,
      );
      await removeGivingAdmin(database.db, ADA.userId, id, hqSeat);
      const [row] = await q(
        `SELECT may_withdraw, removed_at FROM giving_admins WHERE id = $1`,
        [hqSeat],
      );
      assert.equal(row.may_withdraw, false);
      assert.ok(row.removed_at);
      // The removed seat can't be allowed again, and a seat they take later starts without it.
      assert.equal(
        await errorOf(
          setMayWithdraw(database.db, {
            organisationId: id,
            ownerUserId: ADA.userId,
            adminId: hqSeat,
            mayWithdraw: true,
          }),
        ),
        'NOT_A_GIVING_ADMIN',
      );
      const again = await addAdmin(id, hq, 'hq_admin');
      const [fresh] = await q(
        `SELECT may_withdraw FROM giving_admins WHERE id = $1`,
        [again],
      );
      assert.equal(fresh.may_withdraw, false);
    },
  );
});
