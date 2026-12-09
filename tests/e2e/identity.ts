import { mkdirSync } from 'node:fs';
import { join } from 'node:path';

export interface Identity {
  phone: string;
  email: string;
  handle: string;
}

export interface IdentityOf {
  project: { name: string };
  workerIndex: number;
}

/**
 * Claims `digits` for this run, across every worker process: making a folder either succeeds once
 * or fails because it exists. The folder is in the lane's output folder, which Playwright empties
 * when a run starts (and the database is reset then too, so earlier runs' people are gone).
 */
function claim(claims: string, digits: string): boolean {
  mkdirSync(claims, { recursive: true });
  try {
    mkdirSync(join(claims, digits));
    return true;
  } catch (error) {
    if ((error as { code?: string }).code === 'EEXIST') return false;
    throw error;
  }
}

/**
 * A unique Nigerian mobile number and handle per test, so parallel workers and projects never
 * collide. The digits start from the clock's last five, which repeat every 100 s, and workers
 * share a last digit (worker 3 and 13, or a fixed index a test borrows): so each set is claimed for
 * the run, and one already given out moves on by a millisecond until a free one is found.
 */
export function identityMaker({
  now = Date.now,
  claims,
}: {
  now?: () => number;
  /** The run's claims folder (tests/e2e/helpers.ts: in the lane's output folder). */
  claims: string;
}) {
  return (testInfo: IdentityOf): Identity => {
    const project = testInfo.project.name === 'mobile' ? 1 : 0;
    const start = now();
    for (let step = 0; step < 100_000; step += 1) {
      // Worker and project last: the pretend inbox shows only the last four digits, and
      // tests running at the same moment must never share them.
      const digits = `${String(start + step).slice(-5)}${testInfo.workerIndex % 10}${project}`;
      if (!claim(claims, digits)) continue;
      return {
        phone: `+234803${digits}`,
        // The inbox shows only the first letter and the domain, so the domain keeps tests apart.
        email: `kemi@e2e-${digits}.example`,
        handle: `e2e_${digits}`,
      };
    }
    throw new Error(`identity: every number is taken in ${claims}`);
  };
}
