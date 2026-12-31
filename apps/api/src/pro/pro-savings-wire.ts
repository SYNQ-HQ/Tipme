import type { ProSavings, ProWorth } from '@tipme/contracts';
import type { ProSavingsResult } from '@tipme/database';

/**
 * GET /v1/me/pro's savings (owner, 13 Dec 2026): the server's number in the contract's shape. Null
 * when no tip counts (nothing to say), and null when the read fails: it is logged, and the plan
 * read around it still answers (Settings and /pro read the same route).
 */
export async function savingsOrNull(
  read: Promise<ProSavingsResult>,
  logger: { warn: (entry: Record<string, unknown>) => void },
): Promise<ProSavings | null> {
  let savings: ProSavingsResult;
  try {
    savings = await read;
  } catch (error) {
    logger.warn({
      event: 'pro.savings_failed',
      error: error instanceof Error ? error.name : 'unknown',
    });
    return null;
  }
  if (savings.counted === 0) return null;
  return {
    amountMinor: String(savings.savedMinor),
    currency: 'NGN',
    from: savings.from,
    to: savings.to,
    counted: savings.counted,
    leftOut: savings.leftOut,
  };
}

/** The same for GET /v1/me/pro's worth: a failed read says nothing, and the plan still answers. */
export async function worthOrNull(
  read: Promise<ProWorth>,
  logger: { warn: (entry: Record<string, unknown>) => void },
): Promise<ProWorth | null> {
  try {
    return await read;
  } catch (error) {
    logger.warn({
      event: 'pro.worth_failed',
      error: error instanceof Error ? error.name : 'unknown',
    });
    return null;
  }
}
