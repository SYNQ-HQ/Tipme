import { OperationError } from './errors.js';

/**
 * Release 1's tip, payout and payment-account paths are about a person. Business release 2 adds
 * rows with no person (a team tip, whose people are in team_tip_splits; a business's own account,
 * destination or withdrawal), which only their own PRs (R2-B, R2-D) handle. Until then, a path
 * that meets one stops here rather than treat it as somebody's. No such row exists while the
 * release 2 flags are off.
 */
export function personOf(profileId: string | null): string {
  if (profileId === null) throw new OperationError('NOT_A_PERSON');
  return profileId;
}

/**
 * Whose money a payout, a payment account or a payout destination is (business release 2, R2-B):
 * a person's page, or a business's own balance (its `business_payable`). Exactly one; the
 * database's `*_owner` checks refuse a row with both or neither.
 */
export type MoneyOwner = { profileId: string } | { businessId: string };

/** The owner of a row with both nullable columns. Neither is a broken row, never a guess. */
export function ownerOf(row: {
  profileId: string | null;
  businessId: string | null;
}): MoneyOwner {
  if (row.profileId !== null && row.businessId === null)
    return { profileId: row.profileId };
  if (row.businessId !== null && row.profileId === null)
    return { businessId: row.businessId };
  throw new OperationError('NOT_A_PERSON');
}

/** The columns to write for an owner: one set, the other null. */
export const ownerColumns = (owner: MoneyOwner) =>
  'businessId' in owner
    ? { profileId: null, businessId: owner.businessId }
    : { profileId: owner.profileId, businessId: null };

/** A payout's owner (Giving phase 2): a person, a business or an organisation. Only the payout path takes it. */
export type PayoutOwner = MoneyOwner | { organisationId: string };

/**
 * The owner of a payout row. Unlike `ownerOf`, an organisation's row is accepted; a row with none
 * or more than one owner is broken, never a guess.
 */
export function payoutOwnerOf(row: {
  profileId: string | null;
  businessId: string | null;
  organisationId: string | null;
}): PayoutOwner {
  const named = [row.profileId, row.businessId, row.organisationId].filter(
    (id) => id !== null,
  );
  if (named.length !== 1) throw new OperationError('NOT_A_PERSON');
  if (row.organisationId !== null)
    return { organisationId: row.organisationId };
  return ownerOf(row);
}

/** The columns to write for a payout's owner: one set, the others null. */
export const payoutOwnerColumns = (
  owner: PayoutOwner,
): {
  profileId: string | null;
  businessId: string | null;
  organisationId: string | null;
} =>
  'organisationId' in owner
    ? {
        profileId: null,
        businessId: null,
        organisationId: owner.organisationId,
      }
    : { ...ownerColumns(owner), organisationId: null };

export function ownerKind(
  owner: PayoutOwner,
): 'person' | 'business' | 'organisation' {
  if ('organisationId' in owner) return 'organisation';
  return 'businessId' in owner ? 'business' : 'person';
}

/** The owner's own id, whichever kind it is: read with `ownerKind` to know which column it names. */
export function ownerId(owner: PayoutOwner): string {
  if ('organisationId' in owner) return owner.organisationId;
  return 'businessId' in owner ? owner.businessId : owner.profileId;
}

/**
 * Public API step 9 (owner, 21 Dec 2026): an App earnings payout's owner is its app. Only the paths
 * that start, settle or fail a payout row take it (`payoutRowOwnerOf`); every other path keeps
 * `PayoutOwner`, so `payoutOwnerOf` meeting an app's row stops at NOT_A_PERSON, never a guess.
 */
export type PayoutRowOwner = PayoutOwner | { oauthAppId: string };

/** The owner of any payout row, an app's included. */
export function payoutRowOwnerOf(row: {
  profileId: string | null;
  businessId: string | null;
  organisationId: string | null;
  oauthAppId?: string | null;
}): PayoutRowOwner {
  const oauthAppId = row.oauthAppId ?? null;
  if (oauthAppId === null) return payoutOwnerOf(row);
  if (
    row.profileId !== null ||
    row.businessId !== null ||
    row.organisationId !== null
  )
    throw new OperationError('NOT_A_PERSON');
  return { oauthAppId };
}
