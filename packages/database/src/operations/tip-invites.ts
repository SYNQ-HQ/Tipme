import {
  shortInviteName,
  TIP_INVITE_CHECK_EVENT,
  TIP_INVITE_NOTICE,
  TIP_INVITE_READY_EVENT,
  tipInviteName,
  type JoinedTipInvite,
  type MyTipInvite,
  type MyTipInvites,
  type OpenedTipInvite,
} from '@tipme/contracts';
import { CURRENT_FEE_POLICY, STANDARD_TIP_PRESETS_MINOR } from '@tipme/domain';
import { and, desc, eq, gt, isNull, or, sql, type SQL } from 'drizzle-orm';
import { createHash, randomBytes } from 'node:crypto';
import type { Database, Tx } from '../client.js';
import { notifications, profiles, tipInvites, users } from '../schema.js';
import { normaliseEmail } from './email-address.js';
import { guarded, OperationError, safeError } from './errors.js';
import { newId } from './ids.js';
import { openIssue } from './issues.js';
import { enqueueMail, type MailSealing } from './mail-queue.js';
import { enqueueOutbox } from './outbox.js';
import { openSecret, sealSecret } from './secret-box.js';

/*
 * Invites to get a tip (owner, 28 Dec 2026). A supporter names someone who isn't on TipMe and an amount,
 * and gets a link to send. The person who opens it makes a page; when that page is open the supporter is
 * told and tips from it as anyone does. Nothing here takes, holds or promises money, writes to the ledger,
 * or touches fees or referrals.
 */

const DAY_MS = 86_400_000;
/** How long a link works, and how long a ready one stays on its supporter's list. */
export const TIP_INVITE_DAYS = 14;
const LIFE_MS = TIP_INVITE_DAYS * DAY_MS;
/** The most one supporter (an account, or a browser) may have waiting at once. */
export const TIP_INVITE_MAX_WAITING = 10;
/** An ended, used or cancelled invite is deleted this long after; a reported one waits for staff. */
export const TIP_INVITE_KEPT_MS = 30 * DAY_MS;
export const TIP_INVITE_REPORTED_KEPT_MS = 180 * DAY_MS;
/** One sweep tells at most this many; the next one goes on. */
const SWEEP_BATCH = 500;
/** An email still unsent after this is no news: it goes, with the address. */
const EMAIL_LIFE_MS = 3 * DAY_MS;

/** Who is asking: the signed-in account, the secret this browser holds (as its hash), or both. */
export interface TipInviteCaller {
  userId: string | null;
  browserHash: string | null;
}

/** 128 random bits: the secret part of a link. */
export const newTipInviteCode = (): string =>
  randomBytes(16).toString('base64url');
/** What is stored of a browser's secret. */
export const tipInviteBrowserHash = (secret: string): string =>
  createHash('sha256').update(secret).digest('hex');

type InviteRow = typeof tipInvites.$inferSelect;

const naira = (minor: bigint) =>
  `₦${new Intl.NumberFormat('en').format(minor / 100n)}`;

const isMine = (row: InviteRow, caller: TipInviteCaller): boolean =>
  (row.supporterUserId !== null && row.supporterUserId === caller.userId) ||
  (row.browserHash !== null && row.browserHash === caller.browserHash);

/** Null when the caller holds nothing an invite could belong to. */
function mineSql(caller: TipInviteCaller): SQL | null {
  const parts = [
    ...(caller.userId ? [eq(tipInvites.supporterUserId, caller.userId)] : []),
    ...(caller.browserHash
      ? [eq(tipInvites.browserHash, caller.browserHash)]
      : []),
  ];
  return parts.length > 0 ? (or(...parts) ?? null) : null;
}

/** The account's page, when it has one that isn't deleted. */
async function pageOf(db: Database | Tx, userId: string | null) {
  if (!userId) return null;
  const [page] = await db
    .select({
      id: profiles.id,
      handle: profiles.handle,
      displayName: profiles.displayName,
      pageState: profiles.pageState,
      status: profiles.status,
    })
    .from(profiles)
    .where(eq(profiles.userId, userId));
  return page && page.pageState !== 'deleted' ? page : null;
}
type Page = NonNullable<Awaited<ReturnType<typeof pageOf>>>;
const takesTips = (page: Page | null): page is Page =>
  page !== null && page.pageState === 'live' && page.status === 'active';

/** The name on their page, or @username when that name couldn't stand on an invite. */
const pageName = (page: Page): string =>
  tipInviteName(page.displayName) ?? `@${page.handle}`;

const viewOf = (row: InviteRow, handle: string | null): MyTipInvite => ({
  id: row.id,
  code: row.code,
  recipientName: row.recipientName,
  amountMinor: String(row.amountMinor),
  status: row.status === 'ready' ? 'ready' : 'waiting',
  endsAt: row.endsAt.toISOString(),
  willEmail: row.emailSealed !== null,
  handle,
});

/** Everything `/invite` needs: who is asking, the rules, and their own ready and waiting invites. */
export function myTipInvites(
  db: Database,
  input: { caller: TipInviteCaller; now: Date },
): Promise<MyTipInvites> {
  return guarded(async () => {
    const page = await pageOf(db, input.caller.userId);
    const mine = mineSql(input.caller);
    const rows = mine
      ? await db
          .select({
            invite: tipInvites,
            handle: profiles.handle,
          })
          .from(tipInvites)
          .leftJoin(
            profiles,
            and(
              eq(profiles.userId, tipInvites.joinedUserId),
              eq(profiles.pageState, 'live'),
              eq(profiles.status, 'active'),
            ),
          )
          .where(
            and(
              mine,
              or(
                and(
                  eq(tipInvites.status, 'waiting'),
                  gt(tipInvites.endsAt, input.now),
                ),
                and(
                  eq(tipInvites.status, 'ready'),
                  gt(
                    tipInvites.readyAt,
                    new Date(input.now.getTime() - LIFE_MS),
                  ),
                ),
              ),
            ),
          )
          .orderBy(
            sql`${tipInvites.status} = 'ready' DESC`,
            desc(tipInvites.createdAt),
          )
      : [];
    return {
      maker: page
        ? { kind: 'page', name: pageName(page) }
        : { kind: 'browser', name: null },
      allowed: page?.status !== 'suspended',
      rules: {
        minMinor: String(CURRENT_FEE_POLICY.minTipMinor),
        amountsMinor: STANDARD_TIP_PRESETS_MINOR.map(String),
        days: TIP_INVITE_DAYS,
        maxWaiting: TIP_INVITE_MAX_WAITING,
      },
      invites: rows.map(({ invite, handle }) =>
        viewOf(invite, invite.status === 'ready' ? handle : null),
      ),
    };
  });
}

/**
 * Makes one. It belongs to the account when signed in, else to the browser. An account with a page signs
 * with the page's name, whatever was sent. The ten-at-once limit is counted under a lock on the owner, so
 * two at the same moment can't both be the tenth.
 */
export function createTipInvite(
  db: Database,
  input: {
    caller: TipInviteCaller;
    recipientName: string;
    supporterName: string | null;
    amountMinor: bigint;
    now: Date;
  },
): Promise<MyTipInvite> {
  const { caller, now } = input;
  return guarded(async () => {
    const recipientName = tipInviteName(input.recipientName);
    if (!recipientName || (!caller.userId && !caller.browserHash))
      throw new OperationError('INVALID_INPUT');
    if (
      input.amountMinor < CURRENT_FEE_POLICY.minTipMinor ||
      input.amountMinor % 100n !== 0n
    )
      throw new OperationError('AMOUNT_OUT_OF_RANGE');
    return db.transaction(async (tx) => {
      const owner = caller.userId
        ? eq(tipInvites.supporterUserId, caller.userId)
        : eq(tipInvites.browserHash, caller.browserHash as string);
      await tx.execute(
        sql`SELECT pg_advisory_xact_lock(hashtext(${`tipme.tip_invites:${caller.userId ?? caller.browserHash}`}))`,
      );
      if (caller.userId) {
        const [user] = await tx
          .select({ deletedAt: users.deletedAt })
          .from(users)
          .where(eq(users.id, caller.userId))
          // Closing the account waits, then finds and deletes this invite too.
          .for('key share');
        if (!user || user.deletedAt)
          throw new OperationError('TIP_INVITES_NOT_ALLOWED');
      }
      const page = await pageOf(tx, caller.userId);
      if (page?.status === 'suspended')
        throw new OperationError('TIP_INVITES_NOT_ALLOWED');
      const supporterName = page
        ? pageName(page)
        : tipInviteName(input.supporterName ?? '');
      if (!supporterName) throw new OperationError('TIP_INVITE_NAME_NEEDED');
      const [waiting] = await tx
        .select({ count: sql<number>`count(*)::int` })
        .from(tipInvites)
        .where(
          and(
            owner,
            eq(tipInvites.status, 'waiting'),
            gt(tipInvites.endsAt, now),
          ),
        );
      if ((waiting?.count ?? 0) >= TIP_INVITE_MAX_WAITING)
        throw new OperationError('TIP_INVITES_FULL');
      const [row] = await tx
        .insert(tipInvites)
        .values({
          id: newId(),
          code: newTipInviteCode(),
          supporterUserId: caller.userId,
          browserHash: caller.userId ? null : caller.browserHash,
          supporterName,
          recipientName,
          amountMinor: input.amountMinor,
          endsAt: new Date(now.getTime() + LIFE_MS),
          createdAt: now,
        })
        .returning();
      return viewOf(row as InviteRow, null);
    });
  });
}

/** Their own waiting invite, locked. */
async function lockMine(
  tx: Tx,
  input: { caller: TipInviteCaller; id: string; now: Date },
): Promise<InviteRow> {
  const mine = mineSql(input.caller);
  const [row] = mine
    ? await tx
        .select()
        .from(tipInvites)
        .where(and(eq(tipInvites.id, input.id), mine))
        .for('update')
    : [];
  if (!row) throw new OperationError('TIP_INVITE_NOT_FOUND');
  if (row.status !== 'waiting' || row.endsAt <= input.now)
    throw new OperationError('TIP_INVITE_CLOSED');
  return row;
}

/**
 * The one email someone without a page may ask for. Sealed, and only ever used by `tellReady`. A second
 * one replaces the first. An account with a page has its bell, so none is taken.
 */
export function setTipInviteEmail(
  db: Database,
  sealing: MailSealing,
  input: { caller: TipInviteCaller; id: string; email: string; now: Date },
): Promise<void> {
  return guarded(() =>
    db.transaction(async (tx) => {
      const email = normaliseEmail(input.email);
      if (!email) throw new OperationError('INVALID_INPUT');
      const row = await lockMine(tx, input);
      if (row.supporterUserId && (await pageOf(tx, row.supporterUserId)))
        throw new OperationError('INVALID_INPUT');
      await tx
        .update(tipInvites)
        .set({ emailSealed: sealSecret(sealing.key, email) })
        .where(eq(tipInvites.id, row.id));
    }),
  );
}

/** Ends their own waiting invite: the link stops, and any email left with it is deleted. */
export function cancelTipInvite(
  db: Database,
  input: { caller: TipInviteCaller; id: string; now: Date },
): Promise<void> {
  return guarded(() =>
    db.transaction(async (tx) => {
      const row = await lockMine(tx, input);
      await tx
        .update(tipInvites)
        .set({ status: 'cancelled', closedAt: input.now, emailSealed: null })
        .where(eq(tipInvites.id, row.id));
    }),
  );
}

/** A supporter TipMe paused, or whose account is closed: their invites are as if they never were. */
async function supporterGone(
  db: Database | Tx,
  row: InviteRow,
): Promise<boolean> {
  if (!row.supporterUserId) return false;
  const [user] = await db
    .select({ deletedAt: users.deletedAt })
    .from(users)
    .where(eq(users.id, row.supporterUserId));
  if (!user || user.deletedAt) return true;
  return (await pageOf(db, row.supporterUserId))?.status === 'suspended';
}

/** What this person sees at `/i/<code>`. Reads only. */
export function openTipInvite(
  db: Database,
  input: { code: string; caller: TipInviteCaller; now: Date },
): Promise<OpenedTipInvite> {
  const { caller, now } = input;
  return guarded(async () => {
    const [row] = await db
      .select()
      .from(tipInvites)
      .where(eq(tipInvites.code, input.code));
    if (!row) return { state: 'lost' };
    const ended = row.endsAt <= now;
    if (isMine(row, caller))
      return {
        state: 'self',
        invite: row.status === 'waiting' && !ended ? viewOf(row, null) : null,
      };
    if (await supporterGone(db, row)) return { state: 'lost' };
    if (row.status === 'cancelled' || row.status === 'reported')
      return { state: 'off' };
    const { supporterName } = row;
    const joinedByThem =
      row.joinedUserId !== null && row.joinedUserId === caller.userId;
    if (row.status === 'ready')
      return joinedByThem
        ? { state: 'told', supporterName }
        : { state: 'used' };
    if (ended) return { state: 'ended', supporterName, days: TIP_INVITE_DAYS };
    if (row.joinedUserId && !joinedByThem) return { state: 'used' };
    const page = await pageOf(db, caller.userId);
    if (page?.status === 'suspended') return { state: 'paused' };
    return {
      state: joinedByThem ? 'joined' : page ? 'mine' : 'open',
      supporterName,
      amountMinor: String(row.amountMinor),
      signedIn: caller.userId !== null,
      handle: page?.handle ?? null,
      pageLive: takesTips(page),
    };
  });
}

/**
 * Ready: the supporter is told once, in the bell or by the one email they asked for, and that address
 * leaves the invite in the same transaction. The row must be locked by the caller.
 */
async function tellReady(
  tx: Tx,
  sealing: MailSealing,
  row: InviteRow,
  handle: string,
  now: Date,
): Promise<void> {
  await tx
    .update(tipInvites)
    .set({ status: 'ready', readyAt: now, emailSealed: null })
    .where(eq(tipInvites.id, row.id));
  if (row.supporterUserId) {
    await tx.insert(notifications).values({
      id: newId(),
      userId: row.supporterUserId,
      kind: 'tip_invite_ready',
      title: TIP_INVITE_NOTICE.title(row.recipientName),
      body: TIP_INVITE_NOTICE.body(naira(row.amountMinor)),
      createdAt: now,
    });
    await enqueueOutbox(tx, {
      eventType: TIP_INVITE_READY_EVENT,
      aggregateId: row.id,
      payload: { userId: row.supporterUserId },
    });
  }
  if (row.emailSealed)
    await enqueueMail(tx, sealing, {
      type: 'tip_invite_ready',
      to: openSecret(sealing.key, row.emailSealed),
      data: {
        name: shortInviteName(row.recipientName),
        amount: String(row.amountMinor),
        handle: handle.toLowerCase(),
      },
      dedupeKey: `tip_invite_ready.${row.id}`,
      expiresAt: new Date(now.getTime() + EMAIL_LIFE_MS),
      now,
    });
}

/**
 * Uses the invite, once: whoever's request locks the row first has it. With a page that is open the
 * supporter is told straight away; with one that isn't, or none yet, they are told when it opens. Asking
 * again with the same account changes nothing.
 */
export function joinTipInvite(
  db: Database,
  sealing: MailSealing,
  input: {
    code: string;
    userId: string;
    browserHash: string | null;
    now: Date;
  },
): Promise<JoinedTipInvite> {
  const { userId, now } = input;
  return guarded(() =>
    db.transaction(async (tx) => {
      const [row] = await tx
        .select()
        .from(tipInvites)
        .where(eq(tipInvites.code, input.code))
        .for('update');
      if (!row) throw new OperationError('TIP_INVITE_NOT_FOUND');
      if (isMine(row, { userId, browserHash: input.browserHash }))
        throw new OperationError('TIP_INVITE_OWN');
      const theirs = row.joinedUserId === userId;
      if (row.status === 'ready' && theirs) return { state: 'ready' };
      if (
        row.status !== 'waiting' ||
        row.endsAt <= now ||
        (row.joinedUserId && !theirs) ||
        (await supporterGone(tx, row))
      )
        throw new OperationError('TIP_INVITE_CLOSED');
      const [user] = await tx
        .select({ deletedAt: users.deletedAt })
        .from(users)
        .where(eq(users.id, userId))
        .for('key share');
      const page = await pageOf(tx, userId);
      if (!user || user.deletedAt || page?.status === 'suspended')
        throw new OperationError('TIP_INVITES_NOT_ALLOWED');
      if (!theirs)
        await tx
          .update(tipInvites)
          .set({ joinedUserId: userId, joinedAt: now })
          .where(eq(tipInvites.id, row.id));
      if (!takesTips(page)) return { state: 'waiting' };
      await tellReady(tx, sealing, row, page.handle, now);
      return { state: 'ready' };
    }),
  );
}

/**
 * Right after signing in, with an invite remembered from before it: someone without a page has joined.
 * Someone with one is only asked, on the invite itself (`confirm`), so signing in never says yes for them.
 */
export async function joinTipInviteAfterSignIn(
  db: Database,
  sealing: MailSealing,
  input: {
    code: string;
    userId: string;
    browserHash: string | null;
    now: Date;
  },
): Promise<'joined' | 'confirm'> {
  if (await pageOf(db, input.userId)) return 'confirm';
  await joinTipInvite(db, sealing, input);
  return 'joined';
}

/**
 * "I don't know this person": the invite ends, its email goes, and staff see it once in the issues inbox.
 * One already over answers the same and opens nothing.
 */
export function reportTipInvite(
  db: Database,
  input: { code: string; caller: TipInviteCaller; now: Date },
): Promise<'reported' | 'ignored'> {
  return guarded(() =>
    db.transaction(async (tx) => {
      const [row] = await tx
        .select()
        .from(tipInvites)
        .where(eq(tipInvites.code, input.code))
        .for('update');
      if (
        !row ||
        row.status !== 'waiting' ||
        row.endsAt <= input.now ||
        (row.joinedUserId && row.joinedUserId !== input.caller.userId) ||
        isMine(row, input.caller)
      )
        return 'ignored';
      await tx
        .update(tipInvites)
        .set({
          status: 'reported',
          closedAt: input.now,
          emailSealed: null,
        })
        .where(eq(tipInvites.id, row.id));
      await openIssue(tx, {
        dedupeKey: `invite_reported.${row.id}`,
        kind: 'invite_reported',
        subject: {
          inviteId: row.id,
          ...(row.supporterUserId ? { userId: row.supporterUserId } : {}),
        },
        now: input.now,
      });
      return 'reported';
    }),
  );
}

/** What staff see beside a reported invite. The two names are read by Reveal, with a reason. */
export async function reportedTipInvite(
  db: Database,
  inviteId: string,
): Promise<{
  amountMinor: string;
  createdAt: string;
  signedIn: boolean;
} | null> {
  const [row] = await db
    .select()
    .from(tipInvites)
    .where(eq(tipInvites.id, inviteId));
  return row
    ? {
        amountMinor: String(row.amountMinor),
        createdAt: row.createdAt.toISOString(),
        signedIn: row.supporterUserId !== null,
      }
    : null;
}
export async function tipInviteNames(
  db: Database,
  inviteId: string,
): Promise<{ supporterName: string; recipientName: string } | null> {
  const [row] = await db
    .select({
      supporterName: tipInvites.supporterName,
      recipientName: tipInvites.recipientName,
    })
    .from(tipInvites)
    .where(eq(tipInvites.id, inviteId));
  return row ?? null;
}

/**
 * Queues a look at the invites this page's owner joined with, in the transaction that opens the page. It
 * queues nothing when there are none, which is nearly always.
 */
export async function queueTipInviteCheck(
  tx: Tx,
  input: { profileId: string; userId: string; now: Date },
): Promise<void> {
  const [waiting] = await tx
    .select({ id: tipInvites.id })
    .from(tipInvites)
    .where(
      and(
        eq(tipInvites.joinedUserId, input.userId),
        eq(tipInvites.status, 'waiting'),
        gt(tipInvites.endsAt, input.now),
      ),
    )
    .limit(1);
  if (waiting)
    await enqueueOutbox(tx, {
      eventType: TIP_INVITE_CHECK_EVENT,
      aggregateId: input.profileId,
      dedupeSuffix: String(input.now.getTime()),
      payload: { profileId: input.profileId },
    });
}

/**
 * Tells the supporters of invites whose person now has an open page: one page's, or every one the sweep
 * finds (a page restored by staff, a lost event, the switch back on). Each invite is told once, in its own
 * transaction, whichever run gets to it.
 */
export async function tellReadyTipInvites(
  db: Database,
  sealing: MailSealing,
  input: { profileId?: string; now: Date },
): Promise<{ told: number; failed: number }> {
  const { now } = input;
  const due = await guarded(() =>
    db
      .select({ id: tipInvites.id })
      .from(tipInvites)
      .innerJoin(profiles, eq(profiles.userId, tipInvites.joinedUserId))
      .where(
        and(
          eq(tipInvites.status, 'waiting'),
          gt(tipInvites.endsAt, now),
          eq(profiles.pageState, 'live'),
          eq(profiles.status, 'active'),
          ...(input.profileId ? [eq(profiles.id, input.profileId)] : []),
        ),
      )
      .orderBy(tipInvites.endsAt)
      .limit(SWEEP_BATCH),
  );
  let told = 0;
  let failed = 0;
  for (const { id } of due) {
    try {
      const done = await guarded(() =>
        db.transaction(async (tx) => {
          const [row] = await tx
            .select()
            .from(tipInvites)
            .where(eq(tipInvites.id, id))
            .for('update', { skipLocked: true });
          if (!row || row.status !== 'waiting' || row.endsAt <= now)
            return false;
          const page = await pageOf(tx, row.joinedUserId);
          if (!takesTips(page) || (await supporterGone(tx, row))) return false;
          await tellReady(tx, sealing, row, page.handle, now);
          return true;
        }),
      );
      if (done) told += 1;
    } catch (error) {
      // One that fails must not stop the rest; the next sweep tries it again.
      failed += 1;
      console.warn(
        JSON.stringify({
          level: 'warn',
          event: 'tip_invites.tell_failed',
          ...safeError(error),
        }),
      );
    }
  }
  return { told, failed };
}

/**
 * What must go, whatever the switch says: the email of an invite that ended unopened; the address, the
 * words and the masked address of a "page is ready" email that is sent or given up; and invites long over.
 */
export function purgeTipInvites(
  db: Database,
  input: { now: Date },
): Promise<{ emails: number; mail: number; invites: number }> {
  const { now } = input;
  const ago = (ms: number) => new Date(now.getTime() - ms).toISOString();
  return guarded(async () => {
    const emails = await db
      .update(tipInvites)
      .set({ emailSealed: null })
      .where(
        and(
          sql`${tipInvites.emailSealed} IS NOT NULL`,
          sql`${tipInvites.endsAt} <= ${now.toISOString()}::timestamptz`,
        ),
      )
      .returning({ id: tipInvites.id });
    const mail = await db.execute(sql`
      UPDATE mail_messages
         SET to_sealed = NULL, data_sealed = NULL, rendered_sealed = NULL, to_hint = ''
       WHERE type = 'tip_invite_ready' AND final_at IS NOT NULL AND to_hint <> ''`);
    const invites = await db.execute(sql`
      DELETE FROM tip_invites i
       WHERE (i.status <> 'reported'
              AND greatest(i.ends_at, i.ready_at, i.closed_at) < ${ago(TIP_INVITE_KEPT_MS)}::timestamptz)
          OR (i.status = 'reported'
              AND i.closed_at < ${ago(TIP_INVITE_REPORTED_KEPT_MS)}::timestamptz
              AND NOT EXISTS (SELECT 1 FROM issues s
                               WHERE s.dedupe_key = 'invite_reported.' || i.id AND s.status = 'open'))`);
    return {
      emails: emails.length,
      mail: mail.rowCount ?? 0,
      invites: invites.rowCount ?? 0,
    };
  });
}

/**
 * Closing an account: the invites it made go, with any email left on them, and so do the ones it was told
 * ready by. One it had only joined is free for someone else to use until it ends.
 */
export async function eraseTipInvitesOf(tx: Tx, userId: string): Promise<void> {
  await tx.delete(tipInvites).where(eq(tipInvites.supporterUserId, userId));
  await tx
    .delete(tipInvites)
    .where(
      and(eq(tipInvites.joinedUserId, userId), eq(tipInvites.status, 'ready')),
    );
  await tx
    .update(tipInvites)
    .set({ joinedUserId: null, joinedAt: null })
    .where(
      and(eq(tipInvites.joinedUserId, userId), isNull(tipInvites.readyAt)),
    );
}
