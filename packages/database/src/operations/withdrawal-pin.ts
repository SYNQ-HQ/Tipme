import {
  createHmac,
  hkdfSync,
  randomBytes,
  scrypt,
  timingSafeEqual,
} from 'node:crypto';
import {
  isEasyWithdrawalPin,
  withdrawalPinSchema,
  WITHDRAWAL_PIN_RESET_WAIT_MS,
  WITHDRAWAL_PIN_TRIES,
  type FeatureSwitch,
  type WithdrawalPinState,
} from '@tipme/contracts';
import { eq } from 'drizzle-orm';
import type { Database, Tx } from '../client.js';
import { featureSwitches, profiles, users, withdrawalPins } from '../schema.js';
import { mailOwner } from './account-mail.js';
import {
  checkEmailCode,
  issueEmailCode,
  type EmailCodeLocked,
  type IssuedEmailCode,
} from './email-sign-in.js';
import { guarded, OperationError } from './errors.js';
import { newId } from './ids.js';
import type { MailSealing } from './mail-queue.js';
import { BANK_CHANGE_HOLD_MS } from './payout-destinations.js';

/*
 * The withdrawal PIN (owner, 24 Dec 2026; ADR-0017): a person enters 4 digits each time they withdraw
 * their own balance, a business's they own, or their app's earnings. It is always the acting person's
 * own PIN, whether or not they have a page. Organisations never ask for one.
 *
 * The switch `withdrawal_pin` is read from the database here every time, never through `featureOn`:
 * that keeps a last value for 15 seconds, and falls back to off when it can't read, which would let a
 * withdrawal through without the PIN. A read that fails throws, so the withdrawal is refused (503)
 * and nothing is paid. A switch with no row at all counts as on for a person who has a PIN.
 */

type PinRow = typeof withdrawalPins.$inferSelect;
type Reader = Pick<Database, 'select'>;

const SWITCH: FeatureSwitch = 'withdrawal_pin';

/**
 * Whether a person with this PIN row is asked for it. Every switch has a row from the first start on,
 * and a PIN can only be set while this one is on: a PIN with no switch row means the row was lost, so
 * the PIN still counts. Someone with no PIN is then as before the switch existed.
 */
async function pinAsked(db: Reader, hasPin: boolean): Promise<boolean> {
  const [row] = await db
    .select({ enabled: featureSwitches.enabled })
    .from(featureSwitches)
    .where(eq(featureSwitches.key, SWITCH));
  return row?.enabled ?? hasPin;
}

/** The PIN a withdrawal was sent with, and what checking it needs. */
export interface WithdrawalPinEntry {
  /** What the person typed; undefined when the request had none. */
  entered: string | undefined;
  /** AUTH_CODE_SECRET: the hash's key is derived from it. */
  secret: string;
  sealing: MailSealing;
}

// scrypt at 32 MB and tens of milliseconds a try. A 4-digit PIN has 10,000 values, so no cost makes
// the hash alone safe to lose: the server's key does that, and this slows whoever has both.
const LOG_N = 15;
const BLOCK = 8;
const PARALLEL = 1;
const KEY_BYTES = 32;
const SALT_BYTES = 16;

function stretch(input: Buffer, salt: Buffer): Promise<Buffer> {
  const N = 2 ** LOG_N;
  return new Promise((resolve, reject) =>
    scrypt(
      input,
      salt,
      KEY_BYTES,
      { N, r: BLOCK, p: PARALLEL, maxmem: 256 * N * BLOCK },
      (error, key) => (error ? reject(error) : resolve(key)),
    ),
  );
}

/**
 * The PIN under the server's key and bound to its person, so a row copied to someone else's account
 * matches nothing. Derived from AUTH_CODE_SECRET (as the referral and preview keys are), so no new
 * secret exists. Changing that secret makes every PIN wrong: see the runbook first.
 */
function keyed(secret: string, userId: string, pin: string): Buffer {
  const key = Buffer.from(
    hkdfSync('sha256', secret, '', 'tipme:withdrawal-pin:v1', 32),
  );
  return createHmac('sha256', key).update(`${userId}:${pin}`).digest();
}

async function hashPin(
  secret: string,
  userId: string,
  pin: string,
): Promise<string> {
  const salt = randomBytes(SALT_BYTES);
  const hash = await stretch(keyed(secret, userId, pin), salt);
  return [
    'scrypt',
    LOG_N,
    BLOCK,
    PARALLEL,
    salt.toString('base64url'),
    hash.toString('base64url'),
  ].join('$');
}

const HASH = new RegExp(
  `^scrypt\\$${LOG_N}\\$${BLOCK}\\$${PARALLEL}\\$([\\w-]+)\\$([\\w-]+)$`,
);

async function matchesPin(
  stored: string,
  input: { secret: string; userId: string; pin: string },
): Promise<boolean> {
  const parts = HASH.exec(stored);
  // Not a hash this code wrote: a fault, never a wrong try and never a match.
  if (!parts?.[1] || !parts[2])
    throw new Error('A stored PIN hash is unreadable');
  const hash = Buffer.from(parts[2], 'base64url');
  const made = await stretch(
    keyed(input.secret, input.userId, input.pin),
    Buffer.from(parts[1], 'base64url'),
  );
  return hash.length === made.length && timingSafeEqual(hash, made);
}

/** Why no PIN is judged at all, or null: none set, or locked. */
function closedOf(row: PinRow | undefined): OperationError | null {
  if (!row) return new OperationError('WITHDRAWAL_PIN_NOT_SET');
  return row.lockedAt ? new OperationError('WITHDRAWAL_PIN_LOCKED') : null;
}

/** Why nothing can be withdrawn whatever PIN is typed, or null. */
function refusalOf(row: PinRow | undefined, now: Date): OperationError | null {
  const closed = closedOf(row);
  if (closed) return closed;
  if (row?.waitUntil && row.waitUntil > now)
    return new OperationError(
      'WITHDRAWAL_PIN_WAIT',
      row.waitUntil.toISOString(),
    );
  return null;
}

/**
 * Whose PIN: the owner of a page, or the signed-in person themselves (a business's owner may have no
 * page at all).
 */
export type PinHolder = { profileId: string } | { userId: string };

/** That person's PIN row, if they have set one. */
async function pinOf(
  db: Reader,
  holder: PinHolder,
): Promise<PinRow | undefined> {
  if ('userId' in holder) {
    const [row] = await db
      .select()
      .from(withdrawalPins)
      .where(eq(withdrawalPins.userId, holder.userId));
    return row;
  }
  const [found] = await db
    .select({ row: withdrawalPins })
    .from(profiles)
    .innerJoin(withdrawalPins, eq(withdrawalPins.userId, profiles.userId))
    .where(eq(profiles.id, holder.profileId));
  return found?.row;
}

/**
 * Checks the PIN of a withdrawal that is not a retry of an accepted one, before anything is written.
 * Answers the version of the PIN that was right, for `assertWithdrawalPin` to hold it to, or null
 * while the switch is off. Throws the refusal.
 *
 * The try is judged and counted in a transaction of its own, under the PIN's row lock, and committed
 * before the refusal is thrown: nothing later undoes the count, and tries that arrive together are
 * judged in turn. The slow hash runs outside it, so no connection waits on it, but its answer is used
 * only while the PIN is still open: after the fifth wrong try even the right PIN learns nothing.
 */
export async function checkWithdrawalPin(
  db: Database,
  input: PinHolder & { pin: WithdrawalPinEntry | undefined; now: Date },
): Promise<string | null> {
  const { now } = input;
  const { asked, row } = await guarded(async () => {
    const pin = await pinOf(db, input);
    return { asked: await pinAsked(db, pin !== undefined), row: pin };
  });
  if (!asked) return null;
  const refusal = refusalOf(row, now);
  if (refusal) throw refusal;
  const entered = input.pin?.entered;
  if (!row || !input.pin || entered === undefined)
    throw new OperationError('WITHDRAWAL_PIN_REQUIRED');
  await judgePin(db, {
    row,
    entered,
    pin: input.pin,
    now,
    refusal: (current) => refusalOf(current, now),
  });
  return row.version;
}

/**
 * Whether the PIN is right, for opening a locked browser (ADR-0026). The same tries as withdrawing:
 * five wrong ones, in either place, lock both. The 24 hours after a new PIN hold money, not the
 * screen, so they don't matter here. Throws the refusal; with the PIN's switch off no PIN opens it.
 */
export async function assertPinIsRight(
  db: Database,
  input: { userId: string; pin: WithdrawalPinEntry; now: Date },
): Promise<void> {
  const { asked, row } = await guarded(async () => {
    const pin = await pinOf(db, input);
    return { asked: await pinAsked(db, pin !== undefined), row: pin };
  });
  if (!asked || !row) throw new OperationError('WITHDRAWAL_PIN_NOT_SET');
  const closed = closedOf(row);
  if (closed) throw closed;
  await judgePin(db, {
    row,
    entered: input.pin.entered ?? '',
    pin: input.pin,
    now: input.now,
    refusal: closedOf,
  });
}

/** Whether a PIN could open this person's locked browser. */
export async function pinOpens(
  db: Reader,
  userId: string,
): Promise<'ready' | 'locked' | 'none'> {
  const row = await pinOf(db, { userId });
  if (!row || !(await pinAsked(db, true))) return 'none';
  return row.lockedAt ? 'locked' : 'ready';
}

/** Judges what was typed against `row` and counts it. Throws the refusal; see checkWithdrawalPin. */
async function judgePin(
  db: Database,
  input: {
    row: PinRow;
    entered: string;
    pin: WithdrawalPinEntry;
    now: Date;
    /** Why the PIN as it is now, under its lock, is not to be judged. */
    refusal: (row: PinRow | undefined) => OperationError | null;
  },
): Promise<void> {
  const { row, entered, now } = input;
  const { secret, sealing } = input.pin;
  const { userId } = row;
  const right =
    withdrawalPinSchema.safeParse(entered).success &&
    (await matchesPin(row.pinHash, { secret, userId, pin: entered }));

  const failure = await guarded(() =>
    db.transaction(async (tx): Promise<OperationError | null> => {
      // The account before its PIN, as deleting it and setting a PIN take them.
      await tx
        .select({ id: users.id })
        .from(users)
        .where(eq(users.id, userId))
        .for('key share');
      const [current] = await tx
        .select()
        .from(withdrawalPins)
        .where(eq(withdrawalPins.userId, userId))
        .for('update');
      const closed = input.refusal(current);
      if (closed || !current) return closed;
      // Replaced since it was read: what was typed was never compared with the new one.
      if (current.version !== row.version)
        return new OperationError('WITHDRAWAL_PIN_REQUIRED');
      if (right) {
        if (current.failures > 0)
          await tx
            .update(withdrawalPins)
            .set({ failures: 0 })
            .where(eq(withdrawalPins.userId, userId));
        return null;
      }
      const failures = current.failures + 1;
      const locks = failures >= WITHDRAWAL_PIN_TRIES;
      await tx
        .update(withdrawalPins)
        .set({ failures, ...(locks ? { lockedAt: now } : {}) })
        .where(eq(withdrawalPins.userId, userId));
      if (!locks)
        return new OperationError(
          'WITHDRAWAL_PIN_WRONG',
          String(WITHDRAWAL_PIN_TRIES - failures),
        );
      await mailOwner(tx, sealing, {
        userId,
        type: 'withdrawal_pin_locked',
        data: {},
        // A PIN locks once: opening it again takes a new one.
        dedupeKey: `withdrawal_pin_locked.${current.version}`,
        now,
      });
      return new OperationError('WITHDRAWAL_PIN_LOCKED');
    }),
  );
  if (failure) throw failure;
}

/**
 * In the transaction that writes the payout, under the owner's lock: the PIN checked before
 * (`version`, from `checkWithdrawalPin`) is still the one set, and neither locked nor waiting. The
 * switch is read again, so one turned on meanwhile asks for the PIN, and one that can't be read
 * refuses. The row is held until commit: a new PIN or a lock comes before this payout or after it.
 */
export async function assertWithdrawalPin(
  tx: Tx,
  input: PinHolder & { version: string | null; now: Date },
): Promise<void> {
  const found = await pinOf(tx, input);
  // Read again under its lock: a new PIN or a fifth wrong try committing now is waited for and seen.
  const [row] = found
    ? await tx
        .select()
        .from(withdrawalPins)
        .where(eq(withdrawalPins.userId, found.userId))
        .for('share')
    : [];
  if (!(await pinAsked(tx, row !== undefined))) return;
  const refusal = refusalOf(row, input.now);
  if (refusal) throw refusal;
  if (row?.version !== input.version)
    throw new OperationError('WITHDRAWAL_PIN_REQUIRED');
}

/**
 * Until when a set PIN can't be replaced, or null: the 72 hours after the sign-in email moved, as for
 * a bank change (BANK_CHANGE_HOLD_MS). Someone with a stolen session could otherwise move the email
 * and have the code sent to themselves. A first PIN isn't held: withdrawals still go only to the bank
 * already saved, which the same 72 hours keep from changing.
 */
function heldUntil(
  user: { emailChangedAt: Date | null },
  row: PinRow | undefined,
  now: Date,
): Date | null {
  if (!row || !user.emailChangedAt) return null;
  const until = new Date(user.emailChangedAt.getTime() + BANK_CHANGE_HOLD_MS);
  return until > now ? until : null;
}

type Closed = { status: 'off' | 'no_email' } | { status: 'held'; until: Date };

/**
 * Whether this person can get a code or set a PIN now, with their address and the PIN they have.
 * Takes their row, so two sets go one after the other and the email can't move, nor the account
 * close, in between.
 */
async function openFor(
  tx: Tx,
  userId: string,
  now: Date,
): Promise<Closed | { status: 'open'; email: string; row?: PinRow }> {
  const [user] = await tx
    .select({
      email: users.email,
      verifiedAt: users.emailVerifiedAt,
      deletedAt: users.deletedAt,
      emailChangedAt: users.emailChangedAt,
    })
    .from(users)
    .where(eq(users.id, userId))
    .for('no key update');
  const [row] = await tx
    .select()
    .from(withdrawalPins)
    .where(eq(withdrawalPins.userId, userId))
    .for('update');
  if (!(await pinAsked(tx, row !== undefined))) return { status: 'off' };
  if (!user?.email || !user.verifiedAt || user.deletedAt)
    return { status: 'no_email' };
  const until = heldUntil(user, row, now);
  if (until) return { status: 'held', until };
  return {
    status: 'open',
    email: user.email.toLowerCase(),
    ...(row ? { row } : {}),
  };
}

/**
 * Emails the code that setting a PIN needs, to the account's own verified address; the caller never
 * names one. The code is for this alone (`withdrawal_pin`), with its own hourly limit and lockout.
 */
export function requestWithdrawalPinCode(
  db: Database,
  sealing: MailSealing,
  input: { userId: string; secret: string; now?: Date },
): Promise<IssuedEmailCode | Closed> {
  const now = input.now ?? new Date();
  return guarded(() =>
    db.transaction(async (tx) => {
      const open = await openFor(tx, input.userId, now);
      if (open.status !== 'open') return open;
      return issueEmailCode(tx, sealing, {
        email: open.email,
        purpose: 'withdrawal_pin',
        mailType: 'withdrawal_pin_code',
        secret: input.secret,
        userId: input.userId,
        now,
      });
    }),
  );
}

export type SetWithdrawalPinResult =
  | { status: 'set' }
  | { status: 'reset'; withdrawalsFrom: Date }
  | { status: 'invalid' | 'expired' }
  | EmailCodeLocked
  | Closed;

/**
 * Sets the PIN, spending the emailed code in the same transaction. The first one works at once;
 * replacing one, locked or not, makes withdrawals wait 24 hours, so a stolen session and inbox still
 * leave the owner a day to act on the email this queues. A refused code is answered, not thrown, so
 * its wrong try is kept. Throws WITHDRAWAL_PIN_TOO_EASY before the code is looked at.
 */
export async function setWithdrawalPin(
  db: Database,
  sealing: MailSealing,
  input: {
    userId: string;
    pin: string;
    code: string;
    secret: string;
    now?: Date;
  },
): Promise<SetWithdrawalPinResult> {
  if (!withdrawalPinSchema.safeParse(input.pin).success)
    throw new OperationError('INVALID_INPUT');
  if (isEasyWithdrawalPin(input.pin))
    throw new OperationError('WITHDRAWAL_PIN_TOO_EASY');
  const now = input.now ?? new Date();
  const pinHash = await hashPin(input.secret, input.userId, input.pin);
  return guarded(() =>
    db.transaction(async (tx): Promise<SetWithdrawalPinResult> => {
      const open = await openFor(tx, input.userId, now);
      if (open.status !== 'open') return open;
      const checked = await checkEmailCode(tx, {
        email: open.email,
        purpose: 'withdrawal_pin',
        code: input.code,
        secret: input.secret,
        now,
      });
      if (checked !== 'ok')
        return typeof checked === 'string' ? { status: checked } : checked;
      const version = newId();
      const waitUntil = open.row
        ? new Date(now.getTime() + WITHDRAWAL_PIN_RESET_WAIT_MS)
        : null;
      const values = {
        pinHash,
        version,
        failures: 0,
        lockedAt: null,
        waitUntil,
        setAt: now,
      };
      await tx
        .insert(withdrawalPins)
        .values({ userId: input.userId, ...values })
        .onConflictDoUpdate({ target: withdrawalPins.userId, set: values });
      await mailOwner(tx, sealing, {
        userId: input.userId,
        type: 'withdrawal_pin_changed',
        data: waitUntil
          ? { how: 'reset', withdrawalsFrom: waitUntil.toISOString() }
          : { how: 'set' },
        dedupeKey: `withdrawal_pin_changed.${version}`,
        now,
      });
      return waitUntil
        ? { status: 'reset', withdrawalsFrom: waitUntil }
        : { status: 'set' };
    }),
  );
}

/** What the person's screens need. Throws when the switch can't be read, as a withdrawal would. */
export function withdrawalPinState(
  db: Database,
  input: { userId: string; now?: Date },
): Promise<WithdrawalPinState> {
  const now = input.now ?? new Date();
  return guarded(async () => {
    const [found] = await db
      .select({ emailChangedAt: users.emailChangedAt, row: withdrawalPins })
      .from(users)
      .leftJoin(withdrawalPins, eq(withdrawalPins.userId, users.id))
      .where(eq(users.id, input.userId));
    const row = found?.row ?? undefined;
    const required = await pinAsked(db, row !== undefined);
    const waiting = row?.waitUntil && row.waitUntil > now;
    return {
      required,
      set: row !== undefined,
      locked: Boolean(row?.lockedAt),
      triesLeft: WITHDRAWAL_PIN_TRIES - (row?.failures ?? 0),
      withdrawalsFrom: waiting ? (row.waitUntil?.toISOString() ?? null) : null,
      resetFrom: found
        ? (heldUntil(found, row, now)?.toISOString() ?? null)
        : null,
    };
  });
}
