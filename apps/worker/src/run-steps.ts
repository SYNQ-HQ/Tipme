import { isDatabaseAvailabilityFailure } from '@tipme/database';

export interface Step {
  /** Our own name for it: it goes to the log. */
  name: string;
  run: () => Promise<Record<string, unknown>>;
}

/**
 * Runs the steps one after another, and goes on after one that fails, so an early failure can't
 * keep the later ones (such as opening issues for staff) from their turn. Returns what the steps
 * said, numbers of the same name added up, and which failed: the caller must fail the run for those.
 */
export async function runSteps(
  steps: readonly Step[],
  onFailure: (step: string, error: unknown) => void,
): Promise<{ fields: Record<string, unknown>; failed: string[] }> {
  const fields: Record<string, unknown> = {};
  const failed: string[] = [];
  for (const step of steps) {
    try {
      for (const [key, value] of Object.entries(await step.run())) {
        const before = fields[key];
        fields[key] =
          typeof before === 'number' && typeof value === 'number'
            ? before + value
            : value;
      }
    } catch (error) {
      failed.push(step.name);
      onFailure(step.name, error);
    }
  }
  return { fields, failed };
}

/**
 * The error a run ends with when some of its steps failed. It carries the failure that decides what
 * happens next: a database that was unavailable earns the run another try (`jobFailure`), whichever
 * step met it, and the log line and alerts can still say which failure it was.
 */
export function stepsFailure(
  reason: string,
  errors: readonly unknown[],
): Error {
  return new Error(reason, {
    cause: errors.find(isDatabaseAvailabilityFailure) ?? errors[0],
  });
}
