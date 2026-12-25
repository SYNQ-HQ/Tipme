import { and, desc, eq } from 'drizzle-orm';
import type { Database, Tx } from '../client.js';
import { emailCodes } from '../schema.js';
import { verifiedEmail, liveKeysHeldUntil } from './developer-key-codes.js';
import {
  checkEmailCode,
  issueEmailCode,
  type IssuedEmailCode,
} from './email-sign-in.js';
import { OperationError } from './errors.js';
import type { MailSealing } from './mail-queue.js';

// Inviting an owner needs a code emailed to the owner who invites (owner, 25 Dec 2026: "it's a serious
// decision"). An owner can change the bank and withdraw, so a stolen session could otherwise invite its
// own account. The code is for this one purpose, and for one business and one person: it approves
// nothing else. As with bank changes, none is sent or taken for 72 hours after the sign-in email moves.

const PURPOSE = 'business_owner_invite';

/** What a code approves: one business, and one address, page or link. */
export const ownerCodeFor = (
  businessId: string,
  who:
    | { kind: 'email'; email: string }
    | { kind: 'user'; profileId: string }
    | { kind: 'link' },
) =>
  `${businessId}:${who.kind}:${
    who.kind === 'email' ? who.email : who.kind === 'user' ? who.profileId : ''
  }`;

/** The inviting owner's own proven address; refused with none, or too soon after it changed. */
async function approver(
  tx: Tx,
  userId: string,
  now: Date,
): Promise<{ email: string }> {
  const email = await verifiedEmail(tx, userId);
  if (!email) throw new OperationError('EMAIL_VERIFICATION_REQUIRED');
  const until = await liveKeysHeldUntil(tx, userId, now);
  if (until) throw new OperationError('OWNER_INVITE_HELD', until.toISOString());
  return { email };
}

/** Sends the code. The caller has checked that this person owns the business and may invite this one. */
export async function sendOwnerInviteCode(
  tx: Tx,
  sealing: MailSealing,
  input: { userId: string; approves: string; secret: string; now: Date },
): Promise<{ email: string; issued: IssuedEmailCode }> {
  const { email } = await approver(tx, input.userId, input.now);
  return {
    email,
    issued: await issueEmailCode(tx, sealing, {
      email,
      purpose: PURPOSE,
      approves: input.approves,
      mailType: 'business_owner_invite_code',
      secret: input.secret,
      userId: input.userId,
      now: input.now,
    }),
  };
}

/**
 * Checks and spends the code in the transaction that makes the invitation. A refusal is returned, not
 * thrown, so the caller can commit the wrong try towards the lock first. `again`: this code already made
 * an invitation (the answer was lost), and `codeId` says which. Holds the code's lock until the caller's
 * transaction ends, so requests with one code are taken in turn.
 */
export async function spendOwnerInviteCodeIn(
  tx: Tx,
  input: {
    userId: string;
    approves: string;
    code: string;
    secret: string;
    now: Date;
  },
): Promise<{ codeId: string; again: boolean } | { refused: OperationError }> {
  const { email } = await approver(tx, input.userId, input.now);
  const checked = await checkEmailCode(tx, {
    email,
    purpose: PURPOSE,
    approves: input.approves,
    code: input.code,
    secret: input.secret,
    now: input.now,
    again: true,
  });
  if (typeof checked !== 'string')
    return {
      refused: new OperationError('CODE_LOCKED', checked.retryAt.toISOString()),
    };
  if (checked === 'expired')
    return { refused: new OperationError('CODE_EXPIRED') };
  if (checked === 'invalid')
    return { refused: new OperationError('CODE_INVALID') };
  // The one just judged: the latest for this address and purpose, still locked above.
  const [latest] = await tx
    .select({ id: emailCodes.id })
    .from(emailCodes)
    .where(and(eq(emailCodes.email, email), eq(emailCodes.purpose, PURPOSE)))
    .orderBy(desc(emailCodes.createdAt))
    .limit(1);
  return { codeId: latest!.id, again: checked === 'spent' };
}
