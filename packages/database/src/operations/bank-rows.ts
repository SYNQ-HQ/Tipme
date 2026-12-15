// Shared by every write that replaces a bank row. No imports, so any operation can use it
// without an import cycle.

/**
 * The columns every write that replaces a bank row sets (review M5). A replaced row keeps no holder
 * name: CHECK payout_destinations_account_name_current refuses one, so a replace path that forgot
 * it would fail, not leak. Every `replaced_at` writer spreads this.
 */
export const replacedBankRow = (now: Date) =>
  ({ replacedAt: now, accountNameSealed: null }) as const;
