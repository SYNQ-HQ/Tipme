import type { MyProStore, StoreName } from '@tipme/contracts';
import { nextStoreCheck, storeCovers, STORE_RETRY_MS } from '@tipme/domain';
import { and, asc, eq, inArray, lte } from 'drizzle-orm';
import type { Database, Tx } from '../client.js';
import { profiles, storePayments, storeSubscriptions } from '../schema.js';
import { mailOwner } from './account-mail.js';
import {
  guarded,
  isDatabaseAvailabilityFailure,
  OperationError,
} from './errors.js';
import { newId } from './ids.js';
import type { MailSealing } from './mail-queue.js';
import { type ProPlanChange, recomputePlan } from './pro-periods.js';

/*
 * Pro bought in the phone app (ADR-0019). Apple or Google takes the payment; TipMe's server asks the
 * store what was bought and writes down only its answer. `profiles.plan` still has one writer,
 * recomputePlan, which counts a store's subscription beside the paid months. No ledger posting is made:
 * the money is the store's until it pays TipMe out.
 */

type Row = typeof storeSubscriptions.$inferSelect;
type State = 'ACTIVE' | 'GRACE' | 'RETRY' | 'ENDED' | 'REVOKED';

/** A subscription as its store describes it (packages/payments' StoreSubscription). */
export interface StoreAnswer {
  store: StoreName;
  reference: string;
  productId: string;
  sandbox: boolean;
  account: string | null;
  state: State | 'PENDING';
  startedAt: Date;
  paidUntil: Date;
  coveredUntil: Date;
  renews: boolean;
  payment: {
    reference: string;
    priceMilli: bigint | null;
    currency: string | null;
  } | null;
  replaces: string | null;
}
export interface ProStoreReader {
  store: StoreName;
  read(
    purchase: string,
    options: { sandbox: boolean },
  ): Promise<StoreAnswer | null>;
  confirm(reference: string): Promise<void>;
}

const dated = (row: Pick<Row, 'state' | 'coveredUntil'>) => ({
  state: row.state as State,
  coveredUntil: row.coveredUntil,
});

/** The subscription that keeps this page on Pro now, or the one its store is still trying to charge for. */
export async function storeSubscriptionOf(
  db: Database | Tx,
  profileId: string,
  now: Date,
): Promise<(Row & { covers: boolean }) | null> {
  const rows = await db
    .select()
    .from(storeSubscriptions)
    .where(
      and(
        eq(storeSubscriptions.profileId, profileId),
        inArray(storeSubscriptions.state, ['ACTIVE', 'GRACE', 'RETRY']),
      ),
    )
    .orderBy(asc(storeSubscriptions.coveredUntil));
  const all = rows.map((row) => ({
    ...row,
    covers: storeCovers(dated(row), now),
  }));
  return (
    all.findLast((row) => row.covers) ??
    all.findLast((row) => row.state === 'RETRY') ??
    null
  );
}

/** Whether a store's subscription keeps this page on Pro now. */
export const storeProCovers = async (
  db: Database | Tx,
  profileId: string,
  now: Date,
): Promise<boolean> =>
  (await storeSubscriptionOf(db, profileId, now))?.covers === true;

/** The same for its owner's plan (`MyPro.store`), with the month it paid for while it covers now. */
export function storeProView(sub: (Row & { covers: boolean }) | null): {
  store: (Omit<MyProStore, 'paidUntil'> & { paidUntil: Date }) | null;
  month: {
    startsAt: Date;
    endsAt: Date;
    graceEndsAt: Date;
    paidBy: 'app_store' | 'google_play';
  } | null;
} {
  if (!sub) return { store: null, month: null };
  const name = sub.store as StoreName;
  return {
    store: {
      name,
      renews: sub.renews,
      paidUntil: sub.paidUntil,
      paymentFailed: sub.state !== 'ACTIVE',
    },
    month: sub.covers
      ? {
          startsAt: sub.startedAt,
          endsAt: sub.paidUntil,
          graceEndsAt: sub.coveredUntil,
          paidBy: name === 'apple' ? 'app_store' : 'google_play',
        }
      : null,
  };
}

/** Locks the pages a change touches, always in the same order, and says which exist. */
async function lockPages(tx: Tx, ids: string[]): Promise<Set<string>> {
  const rows = await tx
    .select({ id: profiles.id })
    .from(profiles)
    .where(inArray(profiles.id, ids))
    .orderBy(asc(profiles.id))
    .for('update');
  return new Set(rows.map((row) => row.id));
}

const UUID = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/;

/**
 * Writes one answer down and works out the plan of every page it touches, in the caller's transaction.
 * The page is the one the store says the purchase was made for, so signing up again on the same store
 * account for another page moves it there. Null when no page can be told.
 */
async function record(
  tx: Tx,
  answer: StoreAnswer & { state: State },
  input: { known: Row | null; now: Date },
): Promise<{ row: Row; changes: ProPlanChange[] } | null> {
  const { known, now } = input;
  const named =
    answer.account && UUID.test(answer.account) ? answer.account : null;
  const touched = [
    ...new Set(
      [named, known?.profileId].filter((id): id is string => Boolean(id)),
    ),
  ];
  if (touched.length === 0) return null;
  const pages = await lockPages(tx, touched);
  const profileId =
    named && pages.has(named) ? named : (known?.profileId ?? null);
  if (!profileId) return null;
  const { state, renews, startedAt, paidUntil, coveredUntil, sandbox } = answer;
  const values = {
    profileId,
    productId: answer.productId,
    sandbox,
    state,
    renews,
    startedAt,
    paidUntil,
    coveredUntil,
    readAt: now,
    nextReadAt: nextStoreCheck({ state, coveredUntil }, now),
  };
  // Two at once for a new purchase: the second waits on the unique key, then updates the first's row.
  const [row] = await tx
    .insert(storeSubscriptions)
    .values({
      id: newId(),
      store: answer.store,
      reference: answer.reference,
      createdAt: now,
      ...values,
    })
    .onConflictDoUpdate({
      target: [storeSubscriptions.store, storeSubscriptions.reference],
      set: values,
    })
    .returning();
  if (answer.payment)
    await tx
      .insert(storePayments)
      .values({
        id: newId(),
        subscriptionId: row!.id,
        store: answer.store,
        ...answer.payment,
        paidUntil,
        createdAt: now,
      })
      .onConflictDoNothing();
  if (answer.replaces)
    await tx
      .update(storeSubscriptions)
      .set({ state: 'ENDED', renews: false, nextReadAt: null })
      .where(
        and(
          eq(storeSubscriptions.store, answer.store),
          eq(storeSubscriptions.reference, answer.replaces),
          // Never someone else's: its own page's lock isn't held here.
          eq(storeSubscriptions.profileId, profileId),
        ),
      );
  const changes: ProPlanChange[] = [];
  for (const id of [...pages].sort()) {
    const { plan, changed, handleLower } = await recomputePlan(tx, id, now);
    if (changed) changes.push({ profileId: id, handleLower, plan });
  }
  return { row: row!, changes };
}

const knownBy = async (
  db: Database | Tx,
  answer: Pick<StoreAnswer, 'store' | 'reference'>,
): Promise<Row | null> => {
  const [row] = await db
    .select()
    .from(storeSubscriptions)
    .where(
      and(
        eq(storeSubscriptions.store, answer.store),
        eq(storeSubscriptions.reference, answer.reference),
      ),
    );
  return row ?? null;
};

/**
 * Something the phone says was bought (or restored). The store is asked first; Pro starts only from its
 * answer, and only for the page the purchase was made for. Safe to send any number of times. The store's
 * own errors pass through: they say nothing about the purchase, so the phone tries again later.
 */
export async function linkStorePurchase(
  db: Database,
  input: {
    profileId: string;
    purchase: string;
    reader: ProStoreReader;
    /** Whether a tester's purchase counts. */
    sandbox: boolean;
    now: Date;
  },
): Promise<{
  planChanged: boolean;
  changes: ProPlanChange[];
  /** False when the store couldn't be told; the phone tells it too, and sending it again retries. */
  confirmed: boolean;
}> {
  const { profileId, reader, now } = input;
  const answer = await reader.read(input.purchase, { sandbox: input.sandbox });
  if (!answer) throw new OperationError('STORE_PURCHASE_NOT_FOUND');
  const known = await knownBy(db, answer);
  if (
    answer.account !== null
      ? answer.account !== profileId
      : known?.profileId !== profileId
  )
    throw new OperationError('STORE_PURCHASE_OTHER_ACCOUNT');
  const { state } = answer;
  if (state === 'PENDING') throw new OperationError('STORE_PURCHASE_PENDING');
  if (state === 'ENDED' || state === 'REVOKED')
    throw new OperationError('STORE_PURCHASE_ENDED');
  const changes = await guarded(() =>
    db.transaction(async (tx) => {
      const done = await record(tx, { ...answer, state }, { known, now });
      if (!done) throw new OperationError('PROFILE_NOT_FOUND');
      return done.changes;
    }),
  );
  let confirmed = true;
  try {
    await reader.confirm(answer.reference);
  } catch {
    confirmed = false;
  }
  return {
    planChanged: changes.some((change) => change.profileId === profileId),
    changes,
    confirmed,
  };
}

const UNANSWERED_PER_RUN = 3;

/**
 * Asks the stores again about every subscription that is due (every minute): renewals, cancellations,
 * failed cards and refunds are all noticed here. One subscription at a time; a store that can't answer
 * leaves its own as they were, until too long after the paid date (storeCovers). When Pro ends the
 * person is mailed once.
 */
export async function syncStoreSubscriptions(
  db: Database,
  input: {
    readers: Record<StoreName, ProStoreReader | null>;
    now: Date;
    sealing: MailSealing;
    limit?: number;
  },
): Promise<{ read: number; failed: number; changed: ProPlanChange[] }> {
  const { now } = input;
  const due = await db
    .select()
    .from(storeSubscriptions)
    .where(lte(storeSubscriptions.nextReadAt, now))
    .orderBy(asc(storeSubscriptions.nextReadAt))
    .limit(input.limit ?? 100);
  const changed: ProPlanChange[] = [];
  let read = 0;
  let failed = 0;
  // A store that is down would otherwise be waited for once per subscription. What is left stays due.
  const unanswered = new Map<string, number>();
  for (const known of due) {
    if ((unanswered.get(known.store) ?? 0) >= UNANSWERED_PER_RUN) continue;
    let answer: StoreAnswer | null = null;
    let answered = false;
    try {
      const reader = input.readers[known.store as StoreName];
      if (reader) {
        answer = await reader.read(known.reference, { sandbox: known.sandbox });
        answered = answer?.state !== 'PENDING';
      }
    } catch {
      // Said nothing about the subscription: asked again below.
      unanswered.set(known.store, (unanswered.get(known.store) ?? 0) + 1);
    }
    const write = (told: boolean) =>
      guarded(() =>
        db.transaction(async (tx) => {
          let result: ProPlanChange[];
          if (told) {
            // The store no longer knows it: over, on the dates it last gave.
            const latest: StoreAnswer & { state: State } = answer
              ? { ...answer, state: answer.state as State }
              : {
                  store: known.store as StoreName,
                  reference: known.reference,
                  productId: known.productId,
                  sandbox: known.sandbox,
                  account: null,
                  state: 'ENDED',
                  startedAt: known.startedAt,
                  paidUntil: known.paidUntil,
                  coveredUntil: known.coveredUntil,
                  renews: false,
                  payment: null,
                  replaces: null,
                };
            result = (await record(tx, latest, { known, now }))?.changes ?? [];
          } else {
            await lockPages(tx, [known.profileId]);
            await tx
              .update(storeSubscriptions)
              .set({ nextReadAt: new Date(now.getTime() + STORE_RETRY_MS) })
              .where(eq(storeSubscriptions.id, known.id));
            const { plan, changed, handleLower } = await recomputePlan(
              tx,
              known.profileId,
              now,
            );
            result = changed
              ? [{ profileId: known.profileId, handleLower, plan }]
              : [];
          }
          for (const change of result)
            if (change.plan === 'free')
              await mailOwner(tx, input.sealing, {
                profileId: change.profileId,
                type: 'pro_ended',
                data: {},
                dedupeKey: `pro_ended.store.${known.id}.${known.paidUntil.getTime()}`,
                now,
              });
          return result;
        }),
      );
    let changes: ProPlanChange[] = [];
    try {
      changes = await write(answered);
    } catch (error) {
      if (isDatabaseAvailabilityFailure(error)) throw error;
      // This one can't be written down. It goes to the back of the line, as if the store had said
      // nothing, so it never holds up the ones behind it.
      if (answered) changes = await write(false).catch(() => []);
      answered = false;
    }
    if (answered) read += 1;
    else failed += 1;
    changed.push(...changes);
  }
  return { read, failed, changed };
}
