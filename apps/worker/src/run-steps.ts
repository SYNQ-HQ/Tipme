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
