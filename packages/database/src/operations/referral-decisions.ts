import { sql } from 'drizzle-orm';
import type { Tx } from '../client.js';
import { recordAudit } from './audit.js';
import { OperationError } from './errors.js';
import {
  isoOrNull,
  KIND_SQL,
  NAME_SQL,
  PERMISSION,
  type Executor,
} from './referral-admin-shared.js';
import { findLiveCode } from './referrals.js';
import { canonicalId, checkedReason } from './staff.js';

/*
 * Referral links, staff side: the two serious actions' work, registered in
 * serious-actions-registered.ts. `excludeReferral` and `reassignReferral` below. No reward or
 * commission is computed anywhere. Audit reasons are plain words and ids: no names, emails or
 * amounts of anyone but staff's own.
 */

interface AttributionFacts {
  id: string;
  userId: string;
  referrerUserId: string;
  codeId: string;
  excludedAt: string | null;
}

/** The referral's row, locked when `lock` is set. Anything but a real id is "not found". */
export async function referralFacts(
  tx: Executor,
  attributionId: unknown,
  lock = false,
): Promise<AttributionFacts> {
  const id =
    typeof attributionId === 'string' ? canonicalId(attributionId) : null;
  if (!id) throw new OperationError('REFERRAL_NOT_FOUND');
  const result = await tx.execute<{
    id: string;
    user_id: string;
    referrer_user_id: string;
    code_id: string;
    excluded_at: Date | null;
  }>(
    lock
      ? sql`SELECT id, user_id, referrer_user_id, code_id, excluded_at
              FROM referral_attributions WHERE id = ${id}::uuid FOR UPDATE`
      : sql`SELECT id, user_id, referrer_user_id, code_id, excluded_at
              FROM referral_attributions WHERE id = ${id}::uuid`,
  );
  const row = result.rows[0];
  if (!row) throw new OperationError('REFERRAL_NOT_FOUND');
  return {
    id: row.id,
    userId: row.user_id,
    referrerUserId: row.referrer_user_id,
    codeId: row.code_id,
    excludedAt: isoOrNull(row.excluded_at),
  };
}

/**
 * What a referral is called in words for staff: @handle for a person, the name as it is for a
 * business, or neither.
 */
export async function referralLabel(
  tx: Executor,
  attributionId: string,
): Promise<string> {
  const result = await tx.execute<{
    name: string | null;
    kind: 'person' | 'business';
    code: string;
  }>(sql`
    SELECT ${NAME_SQL} AS name, ${KIND_SQL} AS kind, c.code
      FROM referral_attributions a JOIN referral_codes c ON c.id = a.code_id
     WHERE a.id = ${attributionId}::uuid`);
  const row = result.rows[0];
  if (!row) throw new OperationError('REFERRAL_NOT_FOUND');
  const name = row.name
    ? row.kind === 'person'
      ? `@${row.name}`
      : row.name
    : 'an account with no page yet';
  return `${name} (referred with code ${row.code})`;
}

/** Takes a referral out of every count, whatever stage it reached, and resolves its open flags. */
export async function excludeReferral(
  tx: Tx,
  input: {
    attributionId: string;
    reason: string;
    actorId: string;
    approverId?: string | null;
    now: Date;
  },
): Promise<{ attributionId: string }> {
  const reason = checkedReason(input.reason);
  const facts = await referralFacts(tx, input.attributionId, true);
  if (facts.excludedAt)
    throw new OperationError('INVALID_INPUT', 'already excluded');
  const now = input.now.toISOString();
  await tx.execute(sql`
    UPDATE referral_attributions
       SET excluded_at = ${now}::timestamptz, excluded_reason = ${reason}
     WHERE id = ${facts.id}::uuid`);
  await tx.execute(sql`
    UPDATE referral_flags
       SET resolved_at = ${now}::timestamptz, resolution = 'excluded',
           resolved_by = ${input.actorId}::uuid
     WHERE attribution_id = ${facts.id}::uuid AND resolved_at IS NULL`);
  await recordAudit(tx, {
    staffUserId: input.actorId,
    action: 'referral.excluded',
    permission: PERMISSION,
    subjectType: 'referral',
    subjectId: facts.id,
    reason: `${reason}${input.approverId ? ` (Approved by staff ${input.approverId})` : ''}`,
    now: input.now,
  });
  return { attributionId: facts.id };
}

/** Credits the referral to the live code `toCode` instead. The basis stays as it was. */
export async function reassignReferral(
  tx: Tx,
  input: {
    attributionId: string;
    toCode: string;
    reason: string;
    actorId: string;
    approverId?: string | null;
    now: Date;
  },
): Promise<{
  attributionId: string;
  fromReferrerId: string;
  toReferrerId: string;
}> {
  const reason = checkedReason(input.reason);
  const facts = await referralFacts(tx, input.attributionId, true);
  if (facts.excludedAt) throw new OperationError('INVALID_INPUT', 'excluded');
  const target = await findLiveCode(tx, input.toCode);
  if (!target) throw new OperationError('REFERRAL_NOT_FOUND', 'code');
  // Nobody is credited for bringing themselves, and the same referrer again is no change.
  if (target.userId === facts.userId || target.userId === facts.referrerUserId)
    throw new OperationError('INVALID_INPUT', 'same referrer');
  await tx.execute(sql`
    UPDATE referral_attributions
       SET code_id = ${target.id}::uuid, referrer_user_id = ${target.userId}::uuid
     WHERE id = ${facts.id}::uuid`);
  await recordAudit(tx, {
    staffUserId: input.actorId,
    action: 'referral.reassigned',
    permission: PERMISSION,
    subjectType: 'referral',
    subjectId: facts.id,
    reason: `${reason} (Moved from referrer ${facts.referrerUserId} to referrer ${target.userId}${input.approverId ? `; approved by staff ${input.approverId}` : ''})`,
    now: input.now,
  });
  return {
    attributionId: facts.id,
    fromReferrerId: facts.referrerUserId,
    toReferrerId: target.userId,
  };
}
