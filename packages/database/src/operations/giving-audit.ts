import type { GivingAuditAction } from '@tipme/contracts';
import type { Database, Tx } from '../client.js';
import { givingAuditEvents } from '../schema.js';
import { newId } from './ids.js';

/**
 * One row in an organisation's own audit trail (spec §6.5 "Audit log"): who changed what, and when.
 * Ids only, never the values changed. A null actor is TipMe staff or the system. The table is
 * append-only (migration 0129's triggers), so write it in the same transaction as the change.
 */
export async function recordGivingAudit(
  tx: Tx | Database,
  input: {
    organisationId: string;
    actorUserId: string | null;
    action: GivingAuditAction;
    subjectId?: string;
    now: Date;
  },
): Promise<void> {
  await tx.insert(givingAuditEvents).values({
    id: newId(),
    organisationId: input.organisationId,
    actorUserId: input.actorUserId,
    action: input.action,
    subjectId: input.subjectId ?? null,
    createdAt: input.now,
  });
}
