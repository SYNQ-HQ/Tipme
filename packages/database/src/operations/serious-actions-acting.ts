import { OperationError } from './errors.js';
import type { Tx } from '../client.js';
import {
  type SeriousActionCheck,
  type SeriousActionDefinition,
  type SeriousActionServices,
} from './serious-actions.js';

/*
 * The helpers every real serious action is built from, in their own file so the per-slice action
 * files can use them without importing serious-actions-registered.ts (which imports those files).
 */

export function servicesOf(check: {
  services?: SeriousActionServices | undefined;
}) {
  if (!check.services) throw new OperationError('INVALID_INPUT');
  return check.services;
}

export class DryRunDone extends Error {}

/**
 * Whether it would go through, by doing it and undoing it: the same checks as the run, so a request
 * that could never pass isn't left waiting on someone.
 */
export async function dryRun(
  tx: Tx,
  work: (savepoint: Tx) => Promise<unknown>,
): Promise<void> {
  try {
    await tx.transaction(async (savepoint) => {
      await work(savepoint);
      throw new DryRunDone();
    });
  } catch (error) {
    if (!(error instanceof DryRunDone)) throw error;
  }
}

/** An action whose check is a dry run of its work. */
export function acting<Payload>(
  definition: Omit<SeriousActionDefinition<Payload>, 'validate' | 'run'> & {
    act(
      tx: Tx,
      payload: Payload,
      context: SeriousActionCheck & {
        approverId?: string | null;
        /** Set only when running an approved request. */
        requestId?: string | null;
      },
    ): Promise<unknown>;
  },
): SeriousActionDefinition<Payload> {
  const { act, ...rest } = definition;
  return {
    ...rest,
    validate: (tx, payload, check) =>
      dryRun(tx, (savepoint) => act(savepoint, payload, check)),
    run: (tx, payload, context) => act(tx, payload, context),
  };
}
