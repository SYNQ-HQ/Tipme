import type { OpsBusinessDetail } from '@tipme/contracts';
import { formatNaira } from '../demo-amount.ts';
import { parseNaira } from '../money.ts';

/**
 * A daily withdrawal limit as staff type it, in kobo for the server, or why it can't be one. The
 * server decides again; its bounds come with the business, so none is written here.
 */
export function dailyLimitTyped(
  typed: string,
  limit: OpsBusinessDetail['withdrawalLimit'],
): { minor: string } | { problem: string } {
  const amount = parseNaira(typed.trim().replace(/^₦\s*/, ''));
  if (amount === null)
    return { problem: 'Enter an amount in naira, like 5,000,000.' };
  const minor = BigInt(amount);
  if (minor <= BigInt(limit.usualMinor) || minor > BigInt(limit.mostMinor))
    return {
      problem: `Enter more than ${formatNaira(limit.usualMinor)} and up to ${formatNaira(limit.mostMinor)}.`,
    };
  if (limit.own && String(minor) === limit.dailyMinor)
    return { problem: 'That’s already its limit.' };
  return { minor: String(minor) };
}
