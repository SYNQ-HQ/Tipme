import type {
  OpsMoney,
  OpsMoneyBank,
  OpsMoneyCheck,
  OpsMoneyPartner,
  OpsMoneySums,
} from '@tipme/contracts';
import { recordedProviderName } from '@tipme/contracts';
import { withdrawalMinimumMinor } from '@tipme/domain';
import { and, asc, eq, isNull, sql } from 'drizzle-orm';
import type { Database } from '../client.js';
import { payoutDestinations, withdrawalHolds } from '../schema.js';
import { balanceWithModeIn, businessBalanceIn } from './balance.js';
import { businessBankBlock } from './business-bank.js';
import { businessWithdrawalRoom } from './business-daily-limit.js';
import { collectWithdrawalRoom } from './collect-guards.js';
import { guarded, safeError } from './errors.js';
import type { MoneyOwner } from './owner.js';
import {
  ownerProviderSet,
  type PayoutProviderSet,
} from './payout-providers.js';
import {
  committedAtProvider,
  holdsOf,
  ownedBy,
  ownerSuspended,
  payoutRoute,
  withdrawalBlockOf,
  type PayoutReader,
  type ProviderReadFailureLog,
} from './payouts.js';
import { latestOpsTransactions } from './ops-transactions.js';
import { SPLIT_SHORT_THRESHOLD_MINOR } from './provider-split.js';
import { withdrawalPinState } from './withdrawal-pin.js';
import { withdrawalsSwitchedOff } from './withdrawals-switch.js';

// One person's or business's money, for staff (board batch 54, approved 2 Jan 2027): whether they can
// withdraw and why not, and where their money went. Reading only. The reasons are the rules a
// withdrawal meets (`withdrawalBlockOf`), told one by one; the sums come from the books, so they
// always add up. TipMe's own records are one read, and the payment partner is another, so a partner
// that doesn't answer never hides the rest.

/** Whose money: an account, by its user, or a business. */
export type OpsMoneySubject = { userId: string } | { businessId: string };

type Person = {
  user_id: string;
  profile_id: string | null;
  name: string | null;
  handle: string | null;
  plan: string | null;
  closed: boolean | null;
};
type Business = { id: string; name: string; plan: string };

type Found = {
  owner: OpsMoney['owner'];
  /** Null for an account with no page, which can hold no money. */
  money: MoneyOwner | null;
  /** Whose withdrawal PINs count: the person, or a business's owners. */
  pins: string[];
};

async function findSubject(
  db: Database,
  subject: OpsMoneySubject,
): Promise<Found | null> {
  if ('businessId' in subject) {
    const found = await db.execute<Business>(sql`
      SELECT id, name, plan FROM businesses WHERE id = ${subject.businessId}::uuid`);
    const row = found.rows[0];
    if (!row) return null;
    const owners = await db.execute<{ user_id: string }>(sql`
      SELECT user_id FROM business_managers
       WHERE business_id = ${row.id}::uuid AND role = 'owner' AND removed_at IS NULL
       ORDER BY created_at, id`);
    return {
      owner: {
        kind: 'business',
        name: row.name,
        handle: null,
        profileId: null,
        businessId: row.id,
        plan: row.plan === 'pro' ? 'pro' : 'free',
        collection: null,
      },
      money: { businessId: row.id },
      pins: owners.rows.map((owner) => owner.user_id),
    };
  }
  const found = await db.execute<Person>(sql`
    SELECT u.id AS user_id, p.id AS profile_id, p.display_name AS name, p.handle, p.plan,
           p.page_state = 'deleted' AS closed
      FROM users u LEFT JOIN profiles p ON p.user_id = u.id
     WHERE u.id = ${subject.userId}::uuid`);
  const row = found.rows[0];
  if (!row) return null;
  return {
    owner: {
      kind: 'person',
      name: row.name ?? 'No page yet',
      handle: row.closed ? null : row.handle,
      profileId: row.profile_id,
      businessId: null,
      plan: row.plan === 'pro' ? 'pro' : 'free',
      collection: null,
    },
    money: row.profile_id ? { profileId: row.profile_id } : null,
    pins: [row.user_id],
  };
}

interface Balances {
  availableMinor: bigint;
  arrivingMinor: bigint;
  onHoldMinor: bigint;
  /** Waits only for them to add a bank. */
  keptMinor: bigint;
  collecting: boolean;
}

async function balances(db: Database, owner: MoneyOwner): Promise<Balances> {
  if ('profileId' in owner) {
    const b = await balanceWithModeIn(db, owner.profileId);
    return {
      availableMinor: b.availableMinor,
      arrivingMinor: b.keptMinor + b.onItsWayMinor + b.movingMinor,
      onHoldMinor:
        b.refundHeldMinor + b.disputeHeldMinor + b.refundReservedMinor,
      keptMinor: b.keptMinor,
      collecting: b.collecting,
    };
  }
  const { availableMinor } = await businessBalanceIn(db, owner.businessId);
  // A share is the business's as the tip is paid, and reaches its account when its transfer is done.
  const waiting = await db.execute<{ total: string }>(sql`
    SELECT COALESCE(SUM(COALESCE(s.deliver_minor, s.amount_minor)), 0)::text AS total
      FROM share_transfers s
     WHERE s.business_id = ${owner.businessId}::uuid AND s.kind IN ('sweep', 'collect_sweep')
       AND s.status NOT IN ('done', 'cancelled')`);
  const moving = BigInt(waiting.rows[0]?.total ?? '0');
  const theirs = availableMinor > 0n ? availableMinor : 0n;
  const arrivingMinor = moving < theirs ? moving : theirs;
  return {
    availableMinor: availableMinor - arrivingMinor,
    arrivingMinor,
    onHoldMinor: 0n,
    keptMinor: 0n,
    collecting: false,
  };
}

/** What came in and what went out, from the books and what is still leaving. */
async function sumsOf(
  db: Database,
  owner: MoneyOwner,
  nowMinor: bigint,
): Promise<{ sums: OpsMoneySums; tipped: boolean }> {
  const person = 'profileId' in owner;
  const id = person ? owner.profileId : owner.businessId;
  const account = person
    ? sql`a.code = 'recipient_payable' AND a.profile_id = ${id}::uuid`
    : sql`a.code = 'business_payable' AND a.business_id = ${id}::uuid`;
  const payouts = person
    ? sql`o.profile_id = ${id}::uuid`
    : sql`o.business_id = ${id}::uuid`;
  const booked = (operation: string) => sql`
    COALESCE((SELECT SUM(CASE e.side WHEN 'credit' THEN e.amount_minor ELSE -e.amount_minor END)
       FROM ledger_entries e JOIN ledger_accounts a ON a.id = e.account_id
       JOIN ledger_transactions x ON x.id = e.transaction_id
      WHERE ${account} AND x.operation_type::text = ${operation}), 0)::text`;
  const result = await db.execute<Record<string, string>>(sql`
    SELECT ${booked('payment')} AS payment, ${booked('reversal')} AS reversal,
           ${booked('pro_sale')} AS pro_sale, ${booked('pro_refund')} AS pro_refund,
           ${
             person
               ? sql`(SELECT COALESCE(SUM(t.gross_minor), 0)::text FROM tips t
                       WHERE t.profile_id = ${id}::uuid AND t.status = 'SUCCEEDED')`
               : booked('payment')
           } AS gross,
           ${
             person
               ? sql`(SELECT COALESCE(SUM(s.share_minor), 0)::text FROM tip_business_shares s
                        JOIN tips t ON t.id = s.tip_id
                       WHERE t.profile_id = ${id}::uuid AND t.status = 'SUCCEEDED')`
               : sql`'0'`
           } AS shared,
           (SELECT COALESCE(SUM(o.amount_minor), 0)::text FROM payouts o
             WHERE ${payouts} AND o.status = 'PAID') AS withdrawn,
           (SELECT COALESCE(SUM(o.user_fee_minor), 0)::text FROM payouts o
             WHERE ${payouts} AND o.status = 'PAID') AS withdrawal_fees,
           (SELECT COALESCE(SUM(o.amount_minor + o.user_fee_minor), 0)::text FROM payouts o
             WHERE ${payouts} AND o.status IN ('REQUESTED', 'PROCESSING')) AS sending,
           ${
             person
               ? sql`(SELECT COALESCE(SUM(c.amount_minor), 0)::text FROM pro_purchases c
                       WHERE c.profile_id = ${id}::uuid AND c.method = 'balance'
                         AND c.status IN ('COLLECTING', 'UNKNOWN'))`
               : sql`'0'`
           } AS pro_open`);
  const at = (key: string) => BigInt(result.rows[0]?.[key] ?? '0');
  const inMinor = at('gross');
  const shared = at('shared');
  const fees = inMinor - shared - at('payment');
  const back = -at('reversal');
  const withdrawn = at('withdrawn');
  const withdrawalFees = at('withdrawal_fees');
  const sending = at('sending');
  const pro = -at('pro_sale') - at('pro_refund') + at('pro_open');
  const explained =
    inMinor - fees - shared - back - withdrawn - withdrawalFees - sending - pro;
  return {
    sums: {
      inMinor: String(inMinor),
      feesMinor: String(fees),
      sharedMinor: String(shared),
      givenBackMinor: String(back),
      withdrawnMinor: String(withdrawn),
      sendingMinor: String(sending),
      withdrawalFeesMinor: String(withdrawalFees),
      proMinor: String(pro),
      otherMinor: String(nowMinor - explained),
      nowMinor: String(nowMinor),
    },
    tipped: inMinor > 0n,
  };
}

const HOLD_WHY = {
  account_takeover: 'staff',
  same_bank: 'same_bank',
  reversal: 'money_back',
  in_debt: 'below_zero',
  unexpected_payout: 'unexpected',
} as const;

/** TipMe's own records about one person's or business's money. Null when there is no such account. */
export function readOpsMoney(
  db: Database,
  input: {
    subject: OpsMoneySubject;
    providers: PayoutProviderSet<PayoutReader>;
    now: Date;
  },
): Promise<OpsMoney | null> {
  const { now } = input;
  const { active } = input.providers;
  return guarded(async () => {
    const found = await findSubject(db, input.subject);
    if (!found) return null;
    const { money, owner } = found;
    const switchedOff = await withdrawalsSwitchedOff(db);
    if (!money)
      return {
        owner,
        readyMinor: '0',
        arrivingMinor: '0',
        onHoldMinor: '0',
        checks: [
          moneyCheck({ availableMinor: 0n, tipped: false }),
          { key: 'bank', ok: false, why: 'none', until: null },
          { key: 'switch', ok: !switchedOff },
        ],
        sums: {
          inMinor: '0',
          feesMinor: '0',
          sharedMinor: '0',
          givenBackMinor: '0',
          withdrawnMinor: '0',
          sendingMinor: '0',
          withdrawalFeesMinor: '0',
          proMinor: '0',
          otherMinor: '0',
          nowMinor: '0',
        },
        latest: [],
        account: null,
        bank: null,
      };

    const balance = await balances(db, money);
    const nowMinor =
      balance.availableMinor + balance.arrivingMinor + balance.onHoldMinor;
    const { sums, tipped } = await sumsOf(db, money, nowMinor);
    const route = await payoutRoute(db, {
      owner: money,
      provider: active,
      recheck: true,
    });
    const provider = recordedProviderName(active.name);
    const [saved] = await db
      .select()
      .from(payoutDestinations)
      .where(
        and(
          ownedBy(payoutDestinations, money),
          eq(payoutDestinations.provider, provider),
          isNull(payoutDestinations.replacedAt),
        ),
      );
    const bank: OpsMoneyBank | null = saved
      ? {
          bankName: saved.bankName,
          last4: saved.accountLast4,
          status: saved.status as OpsMoneyBank['status'],
          nameCheck: saved.nameCheck as OpsMoneyBank['nameCheck'],
          savedAt: saved.createdAt.toISOString(),
        }
      : null;

    const checks: OpsMoneyCheck[] = [
      moneyCheck({
        ...balance,
        tipped,
        roomMinor: await roomLeft(db, money, now),
      }),
    ];
    checks.push(await bankCheck(db, money, { bank, route, provider, now }));
    const pin = await pinCheck(db, found.pins, now);
    if (pin) checks.push(pin);
    checks.push(await holdCheck(db, money));
    checks.push({ key: 'switch', ok: !switchedOff });
    // The withdrawal's own rules have the last word: anything they stop that no line above says.
    const block = await withdrawalBlockOf(db, { owner: money, active, now });
    if (block && checks.every((check) => check.ok || check.key === 'money'))
      checks.splice(1, 0, { key: 'account', ok: false, why: 'not_ready' });

    return {
      owner: {
        ...owner,
        collection:
          'profileId' in money
            ? balance.collecting
              ? 'collect'
              : 'direct'
            : null,
      },
      readyMinor: String(balance.availableMinor),
      arrivingMinor: String(balance.arrivingMinor),
      onHoldMinor: String(balance.onHoldMinor),
      checks,
      sums,
      latest: await latestOpsTransactions(db, money, { now, limit: 6 }),
      account:
        route.accountless || route.accountReference
          ? { ready: route.accountless || route.manualPayouts }
          : null,
      bank,
    };
  });
}

function moneyCheck(input: {
  availableMinor: bigint;
  tipped: boolean;
  arrivingMinor?: bigint;
  keptMinor?: bigint;
  roomMinor?: bigint | null;
}): OpsMoneyCheck {
  const { availableMinor: ready, arrivingMinor = 0n, keptMinor = 0n } = input;
  const minimum = withdrawalMinimumMinor();
  const why =
    ready < 0n
      ? 'below_zero'
      : ready >= minimum
        ? input.roomMinor != null && input.roomMinor < minimum
          ? 'limit_today'
          : 'ready'
        : keptMinor > 0n
          ? 'needs_bank'
          : ready > 0n
            ? 'too_little'
            : arrivingMinor > 0n
              ? 'arriving'
              : input.tipped
                ? 'nothing'
                : 'never_tipped';
  return {
    key: 'money',
    ok: why === 'ready',
    why,
    amountMinor: String(ready),
    minimumMinor: String(minimum),
  };
}

/** What today's limit leaves; null without one. */
async function roomLeft(
  db: Database,
  owner: MoneyOwner,
  now: Date,
): Promise<bigint | null> {
  if ('businessId' in owner)
    return (await businessWithdrawalRoom(db, owner.businessId, now)).leftMinor;
  return (await collectWithdrawalRoom(db, owner.profileId, now)).dailyLeftMinor;
}

async function bankCheck(
  db: Database,
  owner: MoneyOwner,
  input: {
    bank: OpsMoneyBank | null;
    route: Awaited<ReturnType<typeof payoutRoute>>;
    provider: string;
    now: Date;
  },
): Promise<OpsMoneyCheck> {
  const check = (
    why: Extract<OpsMoneyCheck, { key: 'bank' }>['why'],
    until: string | null = null,
  ): OpsMoneyCheck => ({ key: 'bank', ok: why === 'saved', why, until });
  const { bank, route } = input;
  if (!bank)
    // The pretend provider needs no bank, so nothing is missing there.
    return { key: 'bank', ok: route.accountless, why: 'none', until: null };
  if (bank.status === 'rejected') return check('refused');
  if ('businessId' in owner) {
    const waits = await businessBankBlock(db, {
      businessId: owner.businessId,
      provider: input.provider,
      now: input.now,
    });
    if (waits)
      return waits.reason === 'new_bank'
        ? check('new_bank', waits.until ?? null)
        : check(
            waits.reason === 'name_changed'
              ? 'name_changed'
              : 'name_with_staff',
          );
  } else if (await bankNameHeld(db, owner)) return check('name_with_staff');
  if (bank.status === 'pending_review' || route.nameRecheck)
    return check('being_checked');
  return check('saved');
}

/** An older bank whose name doesn't match, waiting for staff: its own hold, said as the bank's. */
async function bankNameHeld(db: Database, owner: MoneyOwner): Promise<boolean> {
  const rows = await db
    .select({ id: withdrawalHolds.id })
    .from(withdrawalHolds)
    .where(
      and(
        holdsOf(owner),
        isNull(withdrawalHolds.releasedAt),
        eq(withdrawalHolds.reason, 'bank_name'),
      ),
    )
    .limit(1);
  return rows.length > 0;
}

async function pinCheck(
  db: Database,
  users: string[],
  now: Date,
): Promise<OpsMoneyCheck | null> {
  let best: OpsMoneyCheck | null = null;
  const rank = { set: 3, just_reset: 2, locked: 1, none: 0 };
  for (const userId of users) {
    const state = await withdrawalPinState(db, { userId, now });
    if (!state.required) return null;
    const why = !state.set
      ? 'none'
      : state.locked
        ? 'locked'
        : state.withdrawalsFrom
          ? 'just_reset'
          : 'set';
    if (!best || best.key !== 'pin' || rank[why] > rank[best.why])
      best = {
        key: 'pin',
        ok: why === 'set',
        why,
        until: why === 'just_reset' ? state.withdrawalsFrom : null,
      };
  }
  return best;
}

async function holdCheck(
  db: Database,
  owner: MoneyOwner,
): Promise<OpsMoneyCheck> {
  if (await ownerSuspended(db, owner))
    return {
      key: 'hold',
      ok: false,
      why: 'suspended',
      at: null,
      issueId: null,
    };
  const rows = await db
    .select({
      reason: withdrawalHolds.reason,
      at: withdrawalHolds.createdAt,
      issueId: withdrawalHolds.issueId,
    })
    .from(withdrawalHolds)
    .where(and(holdsOf(owner), isNull(withdrawalHolds.releasedAt)))
    .orderBy(asc(withdrawalHolds.createdAt));
  // A bank's name held for staff is said on the bank's own line.
  const hold =
    rows.find((row) => row.reason === 'account_takeover') ??
    rows.find((row) => row.reason in HOLD_WHY);
  return hold
    ? {
        key: 'hold',
        ok: false,
        why: HOLD_WHY[hold.reason as keyof typeof HOLD_WHY],
        at: hold.at.toISOString(),
        issueId: hold.issueId,
      }
    : { key: 'hold', ok: true, why: 'none', at: null, issueId: null };
}

/**
 * What the payment partner has for them now, beside TipMe's own figure. Undefined when there is no such
 * person or business; null when they have no account with the partner yet (then it is never asked).
 * `reading` is null when the partner doesn't answer. Only ever reads: nothing there, or here, is
 * changed.
 */
export async function readOpsMoneyPartner(
  db: Database,
  input: {
    subject: OpsMoneySubject;
    providers: PayoutProviderSet<PayoutReader>;
    now: Date;
    onReadFailure?: ProviderReadFailureLog;
  },
): Promise<OpsMoneyPartner | null | undefined> {
  const { active } = input.providers;
  const own = await guarded(async () => {
    const found = await findSubject(db, input.subject);
    if (!found) return undefined;
    if (!found.money) return null;
    const route = await payoutRoute(db, {
      owner: found.money,
      provider: active,
    });
    const reference = route.accountless
      ? 'businessId' in found.money
        ? found.money.businessId
        : found.money.profileId
      : route.accountReference;
    if (!reference) return null;
    const [bank] = await db
      .select({ reference: payoutDestinations.destinationReference })
      .from(payoutDestinations)
      .where(
        and(
          ownedBy(payoutDestinations, found.money),
          eq(payoutDestinations.provider, recordedProviderName(active.name)),
          isNull(payoutDestinations.replacedAt),
        ),
      );
    return { owner: found.money, reference, bank: bank?.reference ?? null };
  });
  if (!own) return own;
  const checkedAt = input.now.toISOString();
  let reading: Awaited<
    ReturnType<NonNullable<PayoutReader['readPayoutAccount']>>
  >;
  try {
    if (!active.readPayoutAccount) return { checkedAt, reading: null };
    reading = await active.readPayoutAccount(own.reference, own.bank);
  } catch (error) {
    input.onReadFailure?.(safeError(error), active.name);
    return { checkedAt, reading: null };
  }
  return guarded(async () => {
    const balance = await balances(db, own.owner);
    const reach = await ownerProviderSet(db, own.owner, input.providers);
    // 'active', not 'only': what is settling is counted here, so money owed on from it is too.
    const promised = await committedAtProvider(
      db,
      own.owner,
      recordedProviderName(active.name),
      'active',
    );
    const theirs = reading.availableMinor + reading.pendingMinor;
    const gap = balance.availableMinor - (theirs - promised);
    // What a dispute or a refund keeps back is still in their account, so up to that much more there
    // is as it should be.
    const over = gap + balance.onHoldMinor;
    const shown = gap > 0n ? gap : over < 0n ? over : 0n;
    const alone = reach.providers.length < 2 && !reach.heldElsewhere;
    return {
      checkedAt,
      reading: {
        amountMinor: String(theirs),
        settlingMinor: String(reading.pendingMinor),
        promisedMinor: String(promised),
        gapMinor: alone ? String(shown) : null,
        matches: alone
          ? shown <= SPLIT_SHORT_THRESHOLD_MINOR &&
            shown >= -SPLIT_SHORT_THRESHOLD_MINOR
          : null,
        paysOut: reading.paysOut,
        country: reading.country,
        bankCurrency: reading.bank?.currency ?? null,
      },
    };
  });
}
