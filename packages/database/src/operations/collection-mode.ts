import { and, eq, isNull, sql } from 'drizzle-orm';
import type { Database, Tx } from '../client.js';
import { oauthApps, paymentAccounts, profiles } from '../schema.js';
import { collectSignupsPaused } from './collect-reserve.js';
import { OperationError } from './errors.js';

/*
 * You collect (ADR-0016, PROPOSED; ruling R7): who collects a recipient's tips. `direct` is today's
 * flow, on the recipient's own partner account; `collect` is TipMe's own account. The profile's
 * column is null until decided, and null behaves as `direct`. A quote copies the mode, and every
 * later step reads the quote's, never the profile's (plan, "mode is fixed per tip").
 */

export type CollectionMode = 'direct' | 'collect';

/**
 * Whether a recipient may be put on `collect` now (ruling P11). Every new `collect` assignment, at
 * sign-up and at a first quote (and Task 14's read-only preview, which shares the quote's rules),
 * asks this one helper. Task 11: it refuses while TipMe's reserve rule is broken (an open
 * `collect_invariant_broken` issue, spec §6.3), so new sign-ups pause until staff clear it. A refusal
 * leaves the recipient undecided (null, so `direct`): it never moves anyone already on `collect`.
 * The check is injected so it can be tested at run time; by default it reads the issue.
 */
export async function mayAssignCollect(
  tx: Database | Tx,
  deps: { signupsPaused?: (db: Database | Tx) => Promise<boolean> } = {},
): Promise<boolean> {
  return !(await (deps.signupsPaused ?? collectSignupsPaused)(tx));
}

/**
 * The mode a new sign-up's profile is written with: `collect` while the switch is on and
 * mayAssignCollect allows it, otherwise null (undecided), as today. claimHandle calls it inside the
 * transaction that inserts the page, so the check and the write are one unit (Task 11's read too).
 */
export async function signUpCollectionMode(
  db: Database | Tx,
  youCollectOn: boolean | undefined,
): Promise<'collect' | null> {
  if (!youCollectOn) return null;
  return (await mayAssignCollect(db)) ? 'collect' : null;
}

/**
 * I-3 (owner, 21 Dec 2026, option 1): whether an account is on You collect, judged on its page (one
 * per account), as collectionModeOf reads it: undecided or no page reads as not. Only such an owner
 * can charge an app fee, since App earnings move to the owner's receive-only account as tip shares do.
 */
export async function userOnCollect(
  db: Database | Tx,
  userId: string,
): Promise<boolean> {
  const [row] = await db
    .select({ mode: profiles.collectionMode })
    .from(profiles)
    .where(eq(profiles.userId, userId));
  return row?.mode === 'collect';
}

/** I-3: whether this app's owner is on You collect (userOnCollect); false for an unknown app. */
export async function appOwnerOnCollect(
  db: Database | Tx,
  appId: string,
): Promise<boolean> {
  const [row] = await db
    .select({ mode: profiles.collectionMode })
    .from(oauthApps)
    .innerJoin(profiles, eq(profiles.userId, oauthApps.ownerUserId))
    .where(eq(oauthApps.id, appId));
  return row?.mode === 'collect';
}

/** A recipient's mode as it stands: null (undecided) reads as `direct`. Never writes. */
export async function collectionModeOf(
  db: Database | Tx,
  profileId: string,
): Promise<CollectionMode> {
  const [row] = await db
    .select({ mode: profiles.collectionMode })
    .from(profiles)
    .where(eq(profiles.id, profileId));
  return row?.mode === 'collect' ? 'collect' : 'direct';
}

/**
 * Decides an undecided recipient's mode, once (R7), for a quote made while the switch is on, by
 * their payment account on this provider and environment (rulings P22, P23):
 * - none, CREATING or ONBOARDING: `collect` (they can't take tips today), if mayAssignCollect allows;
 * - ACTIVE: `direct`, as today;
 * - RESTRICTED or FAILED: `direct`, so the partner's refusal still blocks them
 *   (PAYMENT_ACCOUNT_REQUIRED), as today;
 * - UNKNOWN (the account may exist at the partner): left undecided and quoted `direct`; a later
 *   quote decides once the status is known.
 * Once written it is never rewritten here, and a recipient already decided keeps their mode.
 * Concurrent quotes agree: only the first write lands, and every caller reads that one back.
 */
export async function decideCollectionMode(
  tx: Tx,
  i: CollectionModeInputs,
): Promise<CollectionMode> {
  const rule = await nextCollectionMode(tx, i);
  // Fix round 2 (I-A): a page its screens tell "tips start soon" (screenCollectionMode, the same
  // rule) takes no tip: not direct, as its screens never offered that, and not collect, which the
  // pause forbids. The page's own "can't take tips right now" answer, as for a paused page.
  if (rule.heldBySignupsPause) throw new OperationError('PAGE_PAUSED');
  if (!rule.write) return rule.mode;
  const [written] = await tx
    .update(profiles)
    .set({ collectionMode: rule.mode })
    .where(and(eq(profiles.id, i.profileId), isNull(profiles.collectionMode)))
    .returning({ mode: profiles.collectionMode });
  return written ? rule.mode : await collectionModeOf(tx, i.profileId);
}

/**
 * Puts someone on an older account on `collect`, for `acceptCollectMove`, which has retired the account and
 * holds the page's lock. The one way a decided recipient's mode changes, and only this way: nobody leaves
 * `collect`. Our payment partner holds no name for them yet.
 */
export async function moveToCollect(tx: Tx, profileId: string): Promise<void> {
  if (!(await mayAssignCollect(tx)))
    throw new OperationError('COLLECT_MOVE_UNAVAILABLE');
  const [moved] = await tx
    .update(profiles)
    .set({ collectionMode: 'collect', collectPartnerNameDigest: null })
    .where(
      and(
        eq(profiles.id, profileId),
        sql`${profiles.collectionMode} IS DISTINCT FROM 'collect'`,
      ),
    )
    .returning({ id: profiles.id });
  if (!moved) throw new OperationError('COLLECT_MOVE_UNAVAILABLE');
}

/** What decides a recipient's mode: the switch, and the provider and environment a quote uses. */
export interface CollectionModeInputs {
  profileId: string;
  switchOn: boolean;
  provider: string;
  environment: string;
}

/**
 * The mode a recipient is on, or (undecided) the one their next quote would fix now, by
 * decideCollectionMode's own rules, without writing anything (Task 14, re-review 2 R2-I1). An
 * undecided recipient the next quote would put on collect is shown You collect from now, so the
 * screens agree with where a supporter's tip would go. Reads only. What checkout and a public page
 * use: during the sign-ups pause an undecided recipient is not on collect yet (screenCollectionMode
 * is what their own screens show).
 */
export async function previewCollectionMode(
  db: Database | Tx,
  i: CollectionModeInputs,
): Promise<CollectionMode> {
  return (await nextCollectionMode(db, i)).mode;
}

/**
 * What a recipient's own screens show (owner, 18 Dec 2026: "they should start from you collect").
 * As previewCollectionMode, except that an undecided recipient whose next quote would go to collect
 * but for the sign-ups pause is shown You collect too, with `startsSoon`: they can add their bank as
 * usual, and tips start once the pause lifts. Nothing is written, so nothing flips when it lifts:
 * their next quote then assigns collect, as before. Reads only.
 */
export async function screenCollectionMode(
  db: Database | Tx,
  i: CollectionModeInputs,
): Promise<{ mode: CollectionMode; startsSoon: boolean }> {
  const rule = await nextCollectionMode(db, i);
  return rule.heldBySignupsPause
    ? { mode: 'collect', startsSoon: true }
    : { mode: rule.mode, startsSoon: false };
}

/**
 * decideCollectionMode's rules, read-only: the mode, and whether a quote would write it (an
 * undecided recipient it decides). Shared, so the preview and the write can never disagree.
 * `heldBySignupsPause`: undecided and bound for collect, held back only by the sign-ups pause.
 */
async function nextCollectionMode(
  db: Database | Tx,
  i: CollectionModeInputs,
): Promise<{
  mode: CollectionMode;
  write: boolean;
  heldBySignupsPause?: true;
}> {
  const [row] = await db
    .select({
      mode: profiles.collectionMode,
      legalName: profiles.collectLegalName,
    })
    .from(profiles)
    .where(eq(profiles.id, i.profileId));
  if (row?.mode === 'direct' || row?.mode === 'collect')
    return { mode: row.mode, write: false };
  if (!i.switchOn || !row) return { mode: 'direct', write: false };
  // S4 fix round 1: undecided with a You collect bank saved (during the sign-ups pause, when no
  // collect could be written): on You collect's path already, whatever partner account its bank
  // hangs from, so it goes to collect.
  const decided: CollectionMode | null =
    row.legalName !== null ? 'collect' : await byAccount(db, i);
  // P23: never collect while an account may exist at the partner; ask again next quote.
  if (decided === null) return { mode: 'direct', write: false };
  // Refused (Task 11, sign-ups paused): left undecided and quoted direct, as before; the owner's
  // screens show You collect meanwhile (screenCollectionMode), and the next quote after the pause
  // lifts decides collect (owner, 18 Dec 2026: nothing is ever locked on direct).
  if (decided === 'collect' && !(await mayAssignCollect(db)))
    return { mode: 'direct', write: false, heldBySignupsPause: true };
  return { mode: decided, write: true };
}

/**
 * The mode an undecided recipient's payment account on this provider and environment decides
 * (P22, P23): none, CREATING or ONBOARDING is collect; UNKNOWN is null (undecided); else direct.
 */
async function byAccount(
  db: Database | Tx,
  i: CollectionModeInputs,
): Promise<CollectionMode | null> {
  const environment =
    i.environment === 'live' || i.environment === 'sandbox'
      ? i.environment
      : null;
  // One row per profile, provider and environment (the table's unique key).
  const [account] = environment
    ? await db
        .select({ status: paymentAccounts.status })
        .from(paymentAccounts)
        .where(
          and(
            eq(paymentAccounts.profileId, i.profileId),
            eq(paymentAccounts.provider, i.provider),
            eq(paymentAccounts.environment, environment),
          ),
        )
    : [];
  const status = account?.status ?? null;
  if (status === 'UNKNOWN') return null;
  return status === null || status === 'CREATING' || status === 'ONBOARDING'
    ? 'collect'
    : 'direct';
}
