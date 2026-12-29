import type { OpsPermission } from '@tipme/contracts';
import type { Database, Tx } from '../client.js';
import { OperationError } from './errors.js';
import { qualifiedApprovers } from './serious-actions.js';
import { readMailboxes, sharesMailbox } from './staff.js';

/** Whether this person is one of these, by id or by a shared mailbox. */
async function isOneOf(
  db: Database | Tx,
  userId: string,
  people: readonly (string | null)[],
): Promise<boolean> {
  if (people.includes(userId)) return true;
  const mine = await readMailboxes(db, userId);
  for (const person of people)
    if (person && sharesMailbox(mine, await readMailboxes(db, person)))
      return true;
  return false;
}

/**
 * Staff don't decide in favour of their own page, business or app while someone else on the team
 * could (audit fix, 28 Dec 2026). APPROVAL_SUBJECT, as the serious actions refuse a subject. With
 * nobody else able to, they may: the action is in the audit log either way, and a small team is
 * never left with nobody who can act.
 */
export async function refuseOwnRecord(
  db: Database | Tx,
  input: {
    staffUserId: string;
    /** The user ids it belongs to; a page with no account has none. */
    owners: readonly (string | null)[];
    permission: OpsPermission;
  },
): Promise<void> {
  const { staffUserId, owners, permission } = input;
  if (!(await isOneOf(db, staffUserId, owners))) return;
  const others = await qualifiedApprovers(db, {
    permission,
    requesterId: staffUserId,
  });
  for (const other of others)
    if (!(await isOneOf(db, other, owners)))
      throw new OperationError('APPROVAL_SUBJECT');
}
