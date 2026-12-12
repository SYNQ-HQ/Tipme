'use client';
import type { WithdrawModel } from '@/app/dashboard/withdraw/use-withdraw';
import { Money } from '@/components/money';

/**
 * Below the amount: the cards row (Task 6 builds the reference's withdrawals card, journey card,
 * why-held card and tape). Task 1 stub: today's list, plainly.
 */
export function WithdrawLower({ model }: { model: WithdrawModel }) {
  const { rows, failed } = model.history;
  return (
    <div className="dpw-side">
      <section aria-labelledby="dpw-history">
        <h2 id="dpw-history">Your withdrawals</h2>
        {rows === null ? (
          <p>{failed ? 'We couldn’t load your withdrawals.' : 'Loading…'}</p>
        ) : rows.length === 0 ? (
          <p>Withdrawals you make will be listed here.</p>
        ) : (
          <ol>
            {rows.map((row) => (
              <li key={row.payoutId}>
                <Money minor={row.amountMinor} />
              </li>
            ))}
          </ol>
        )}
      </section>
    </div>
  );
}
