/** The event that records a payout refused as it was sent: one for each payout. */
export const startRefusedEventId = (payoutId: string): string =>
  `start-refused.${payoutId}`;

/**
 * A provider's refusal code and nothing else: its words can repeat a name or an account number, and
 * this is kept and shown to staff.
 */
export const isRefusedCode = (value: unknown): value is string =>
  typeof value === 'string' && /^[A-Z][A-Z0-9_]{2,79}$/.test(value);
