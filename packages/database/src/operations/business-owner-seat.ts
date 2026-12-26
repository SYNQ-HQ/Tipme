import { sql } from 'drizzle-orm';
import type { Tx } from '../client.js';

/**
 * An owner's seat ends with the owner invitations they sent (25 Dec 2026), or their own link would
 * make them an owner again. Every path that ends one calls this in the same transaction, holding the
 * business's lock: inviting and accepting take that lock first, so either they finish before the seat
 * ends or they see that it has. Other invitations stay, and so do other owners'.
 */
export async function cancelOwnerInvitationsBy(
  tx: Tx,
  input: { businessId: string; userId: string; now: Date },
): Promise<void> {
  await tx.execute(sql`
    UPDATE business_invitations SET revoked_at = ${input.now}
     WHERE business_id = ${input.businessId} AND invited_by = ${input.userId}
       AND manager_role = 'owner' AND accepted_at IS NULL AND declined_at IS NULL
       AND revoked_at IS NULL AND expires_at > ${input.now}`);
}
