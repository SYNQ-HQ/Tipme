import { Fragment } from 'react';
import { formatDemoAmount, formatNaira } from '@/lib/demo-amount';
import { formatDollars, type TipCurrency } from '@/lib/dollars';

/**
 * An amount of naira as people see it: ₦2,000 (or NGN 2,000.00 with `code`, for the staff console
 * and the mock checkout), in the `.money` face: Inter with tabular figures. Every amount a page
 * shows goes through this or carries the `money` class (test/money-font.test.mjs checks).
 */
export function Money({
  minor,
  currency = 'NGN',
  code = false,
  className,
  breakAtGroups = false,
}: {
  minor: string | number | bigint;
  /** Dollars (then `minor` is cents) only on a tip from abroad's own pages: ADR-0018. */
  currency?: TipCurrency;
  code?: boolean;
  className?: string;
  /**
   * Where the amount must wrap (a Studio Tip at 200% zoom), it may break only after a thousands
   * separator, never inside a digit group: a `<wbr>` follows each comma. The text, and so the
   * accessible name, is unchanged.
   */
  breakAtGroups?: boolean;
}) {
  const text =
    currency === 'USD'
      ? formatDollars(minor)
      : code
        ? formatDemoAmount(Number(minor))
        : formatNaira(minor);
  return (
    <span className={className ? `money ${className}` : 'money'}>
      {breakAtGroups
        ? text.split(',').map((part, i, all) => (
            <Fragment key={i}>
              {part}
              {i < all.length - 1 && (
                <>
                  ,<wbr />
                </>
              )}
            </Fragment>
          ))
        : text}
    </span>
  );
}
